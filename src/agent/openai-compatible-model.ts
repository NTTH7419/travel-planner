// A real model behind ModelClient, through the OpenAI-compatible chat API
// that Gemini, OpenRouter and Groq all offer. Which one is set by three
// server-side variables, never by the model or the browser:
//
//   MODEL_BASE_URL  for example https://generativelanguage.googleapis.com/v1beta/openai
//   MODEL_NAME      for example gemini-flash-lite-latest
//   MODEL_API_KEY   the key; it never leaves this file except in the
//                   Authorization header
//
// Errors carry the status and a short reason only: never the key, the
// headers or the whole response body.

import type {
  ModelAnswer,
  ModelClient,
  ModelRequest,
  TokenUsage,
} from "./model.js";
import { sleep } from "./sleep.js";

export interface ModelSettings {
  readonly baseUrl: string;
  readonly name: string;
  readonly apiKey: string;
}

// A fetch that tests can replace, so no test touches the network.
export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

// A free tier answers 429 when it is busy, and Google answers 503 when the
// model is overloaded, sometimes after hanging for a minute. Such a call is
// cut off and sent again, up to `sends` times in all, all inside the run's
// 90 seconds: the deadline still stops every wait and every call.
//
// A send again waits at least minWaitMs, the same gap PacedModel keeps
// between calls, so retries cannot break the per-minute limit either.
export interface RetryOptions {
  readonly sends: number;
  readonly callTimeoutMs: number;
  readonly minWaitMs: number;
}

const DEFAULT_RETRIES: RetryOptions = {
  sends: 3,
  callTimeoutMs: 25_000,
  minWaitMs: 4_500,
};
const RETRIED_STATUSES = new Set([429, 502, 503, 504]);
const MAX_RETRY_WAIT_MS = 10_000;
const MAX_ERROR_TEXT = 200;

// What one send gave: the whole response, read within the call's time, or
// nothing before that time ran out.
type Sent =
  | {
      readonly kind: "response";
      readonly status: number;
      readonly retryAfter: string | null;
      readonly body: string;
    }
  | { readonly kind: "timed-out" };

export type SettingsResult =
  | { readonly ok: true; readonly settings: ModelSettings }
  | { readonly ok: false; readonly missing: readonly string[] };

// Reads the three variables. The names of missing ones are reported, never
// a value.
export function modelSettingsFrom(
  env: Readonly<Record<string, string | undefined>>,
): SettingsResult {
  const baseUrl = env.MODEL_BASE_URL?.trim() ?? "";
  const name = env.MODEL_NAME?.trim() ?? "";
  const apiKey = env.MODEL_API_KEY?.trim() ?? "";
  const missing: string[] = [];
  if (baseUrl === "") missing.push("MODEL_BASE_URL");
  if (name === "") missing.push("MODEL_NAME");
  if (apiKey === "") missing.push("MODEL_API_KEY");
  if (missing.length > 0) return { ok: false, missing };
  const settings = { baseUrl: withoutTrailingSlash(baseUrl), name, apiKey };
  return { ok: true, settings };
}

export class OpenAiCompatibleModel implements ModelClient {
  readonly name: string;

  constructor(
    private readonly settings: ModelSettings,
    private readonly fetchFn: Fetch = fetch,
    private readonly retries: RetryOptions = DEFAULT_RETRIES,
  ) {
    this.name = settings.name;
  }

  async complete(
    request: ModelRequest,
    signal: AbortSignal,
    onSend?: () => void,
  ): Promise<ModelAnswer> {
    onSend?.();
    let sent = await this.sendTimed(request, signal);
    for (let send = 2; send <= this.retries.sends; send += 1) {
      if (!worthRetrying(sent)) break;
      const wait = retryWaitMs(sent, this.retries.minWaitMs);
      await sleep(wait, signal);
      onSend?.();
      sent = await this.sendTimed(request, signal);
    }
    return answerOf(sent);
  }

  // One send, cut off after callTimeoutMs, body included: a provider can
  // send its headers and then stall. The run's deadline is not a timeout: it
  // ends the call with an error, and nothing is retried.
  private async sendTimed(
    request: ModelRequest,
    deadline: AbortSignal,
  ): Promise<Sent> {
    const callTimeout = AbortSignal.timeout(this.retries.callTimeoutMs);
    const signal = AbortSignal.any([deadline, callTimeout]);
    try {
      const response = await this.send(request, signal);
      const body = await response.text();
      const status = response.status;
      const retryAfter = response.headers.get("retry-after");
      return { kind: "response", status, retryAfter, body };
    } catch (error) {
      if (deadline.aborted || !callTimeout.aborted) throw error;
      return { kind: "timed-out" };
    }
  }

  private send(request: ModelRequest, signal: AbortSignal): Promise<Response> {
    const url = `${this.settings.baseUrl}/chat/completions`;
    const body = {
      model: this.settings.name,
      messages: [
        { role: "system", content: request.systemPrompt },
        { role: "user", content: request.userPrompt },
      ],
      response_format: { type: "json_object" },
      temperature: 0.2,
    };
    const headers = {
      "content-type": "application/json",
      authorization: `Bearer ${this.settings.apiKey}`,
    };
    const init = {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal,
    };
    return this.fetchFn(url, init);
  }
}

function worthRetrying(sent: Sent): boolean {
  if (sent.kind === "timed-out") return true;
  return RETRIED_STATUSES.has(sent.status);
}

// The first choice's text, why it stopped and the tokens counted, or an
// error saying what went wrong.
function answerOf(sent: Sent): ModelAnswer {
  if (sent.kind === "timed-out") {
    throw new Error("the model provider did not answer in time");
  }
  if (sent.status === 429) {
    throw new Error("rate limited by the model provider (429)");
  }
  if (sent.status < 200 || sent.status > 299) {
    const reason = shortReason(sent.body);
    throw new Error(`the model provider answered ${sent.status}: ${reason}`);
  }
  const json = jsonOf(sent.body);
  const choice = firstChoiceOf(json);
  const text = choiceText(choice);
  if (text === null) throw new Error("the model provider sent no answer text");
  const finishReason = finishReasonOf(choice);
  const usage = usageOf(json);
  return { text, finishReason, usage };
}

function firstChoiceOf(json: unknown): Record<string, unknown> | null {
  if (!isRecord(json) || !Array.isArray(json.choices)) return null;
  const [choice] = json.choices as unknown[];
  if (!isRecord(choice)) return null;
  return choice;
}

function choiceText(choice: Record<string, unknown> | null): string | null {
  if (choice === null || !isRecord(choice.message)) return null;
  const content = choice.message.content;
  if (typeof content !== "string") return null;
  return content;
}

function finishReasonOf(
  choice: Record<string, unknown> | null,
): string | undefined {
  const reason = choice?.finish_reason;
  if (typeof reason !== "string") return undefined;
  return reason;
}

function usageOf(json: unknown): TokenUsage | undefined {
  if (!isRecord(json) || !isRecord(json.usage)) return undefined;
  const promptTokens = json.usage.prompt_tokens;
  const completionTokens = json.usage.completion_tokens;
  if (typeof promptTokens !== "number") return undefined;
  if (typeof completionTokens !== "number") return undefined;
  return { promptTokens, completionTokens };
}

function jsonOf(body: string): unknown {
  try {
    return JSON.parse(body) as unknown;
  } catch {
    return undefined;
  }
}

// The provider's own message, cut short. A key never appears in it, but a
// long body would fill the run log.
function shortReason(body: string): string {
  const oneLine = body.replace(/\s+/g, " ").trim();
  if (oneLine === "") return "no reason given";
  return oneLine.slice(0, MAX_ERROR_TEXT);
}

// Retry-After in seconds when the provider sends it, but never less than
// the pacing gap, and never more than MAX_RETRY_WAIT_MS.
function retryWaitMs(sent: Sent, minWaitMs: number): number {
  if (sent.kind === "timed-out") return minWaitMs;
  const header = sent.retryAfter;
  const seconds = Number(header);
  let wait = minWaitMs;
  if (header !== null && Number.isFinite(seconds) && seconds > 0) {
    wait = Math.max(seconds * 1_000, minWaitMs);
  }
  return Math.min(wait, MAX_RETRY_WAIT_MS);
}

function withoutTrailingSlash(url: string): string {
  return url.replace(/\/+$/, "");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
