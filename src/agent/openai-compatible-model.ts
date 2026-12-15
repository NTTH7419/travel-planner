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

import type { ModelClient, ModelRequest } from "./model.js";

export interface ModelSettings {
  readonly baseUrl: string;
  readonly name: string;
  readonly apiKey: string;
}

// A fetch that tests can replace, so no test touches the network.
export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

// A free tier answers 429 when it is busy. One wait and one retry, no
// longer than this, all inside the run's 90 seconds.
const MAX_RATE_LIMIT_WAIT_MS = 10_000;
const MAX_ERROR_TEXT = 200;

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
  ) {
    this.name = settings.name;
  }

  async complete(request: ModelRequest, signal: AbortSignal): Promise<string> {
    const first = await this.send(request, signal);
    if (first.status !== 429) return answerOf(first);
    const wait = rateLimitWaitMs(first);
    await sleep(wait, signal);
    const second = await this.send(request, signal);
    return answerOf(second);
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

// The text of the first choice, or an error saying what went wrong.
async function answerOf(response: Response): Promise<string> {
  if (response.status === 429) {
    throw new Error("rate limited by the model provider (429)");
  }
  if (!response.ok) {
    const reason = await shortReason(response);
    throw new Error(
      `the model provider answered ${response.status}: ${reason}`,
    );
  }
  const json = (await response.json()) as unknown;
  const text = firstChoiceText(json);
  if (text === null) throw new Error("the model provider sent no answer text");
  return text;
}

function firstChoiceText(json: unknown): string | null {
  if (!isRecord(json) || !Array.isArray(json.choices)) return null;
  const [choice] = json.choices as unknown[];
  if (!isRecord(choice) || !isRecord(choice.message)) return null;
  const content = choice.message.content;
  if (typeof content !== "string") return null;
  return content;
}

// The provider's own message, cut short. A key never appears in it, but a
// long body would fill the run log.
async function shortReason(response: Response): Promise<string> {
  const text = await response.text().catch(() => "");
  const oneLine = text.replace(/\s+/g, " ").trim();
  if (oneLine === "") return "no reason given";
  return oneLine.slice(0, MAX_ERROR_TEXT);
}

// Retry-After in seconds, when the provider sends it; one second otherwise.
function rateLimitWaitMs(response: Response): number {
  const header = response.headers.get("retry-after");
  const seconds = Number(header);
  let wait = 1_000;
  if (header !== null && Number.isFinite(seconds) && seconds > 0) {
    wait = seconds * 1_000;
  }
  return Math.min(wait, MAX_RATE_LIMIT_WAIT_MS);
}

// A wait that ends early, with an error, when the deadline aborts the run.
function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error("aborted"));
      return;
    }
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(new Error("aborted"));
      },
      { once: true },
    );
  });
}

function withoutTrailingSlash(url: string): string {
  return url.replace(/\/+$/, "");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
