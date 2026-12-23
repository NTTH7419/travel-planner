// One phase of a run, propose or build, with everything it shares: the
// limits, the tools, the model and the run log. Every tool call and every
// model answer goes through here, so each one is counted, timed and written
// to the run log as it happens. See docs/contract/eval.md, section 7.

import type { z } from "zod";
import type { CatalogStore } from "../places/catalog.store.js";
import type { PlanWarning, RunCounters } from "../plans/planning.model.js";
import type { TripContext } from "../trips/trip.context.js";
import type { WeatherForecast } from "../weather/weather.model.js";
import type { AgentStopped, RecordEvent } from "./agent.js";
import { parseAnswer } from "./answers.js";
import {
  LimitedToolBox,
  type ToolCall,
  type ToolResult,
} from "./limited-toolbox.js";
import { RunLimits, type Clock } from "./limits.js";
import type {
  ModelAnswer,
  ModelClient,
  ModelRequest,
  TokenUsage,
} from "./model.js";
import { toolBox } from "./tools/toolbox.js";

// A model that gives a bad answer is asked again, with what was wrong, up to
// 3 attempts in all. In a CI run the model gave an activity label over the
// limit, then broken JSON (dev request d04): a third attempt costs one call,
// and only when the first two failed. These are not repair rounds: the
// validator's repairs stay at 2.
export const MODEL_ATTEMPTS = 3;

export interface PhaseDependencies {
  readonly catalog: CatalogStore;
  readonly forecast: WeatherForecast;
  readonly model: ModelClient;
  readonly clock: Clock;
}

// What a step gets back: its value, or the warning that ends the run.
export type Step<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly warning: PlanWarning };

export const TAKEN_OVER: PlanWarning = {
  code: "interrupted",
  detail: "The run was taken over or cancelled.",
};

export const NO_USABLE_ANSWER: PlanWarning = {
  code: "interrupted",
  detail: `The model gave no usable answer in ${MODEL_ATTEMPTS} attempts.`,
};

export class AgentRun {
  private readonly limits: RunLimits;
  private readonly tools: LimitedToolBox;
  // Calls made in earlier phases: build's first call follows propose's last.
  private readonly earlierCalls: number;

  constructor(
    context: TripContext,
    start: RunCounters,
    private readonly dependencies: PhaseDependencies,
    private readonly record: RecordEvent,
  ) {
    const { catalog, forecast, clock } = dependencies;
    this.limits = new RunLimits(start, clock);
    const session = { context, catalog, forecast };
    const tools = toolBox(session);
    this.tools = new LimitedToolBox(tools, this.limits);
    this.earlierCalls = start.toolCalls;
  }

  counters(): RunCounters {
    return this.limits.counters();
  }

  // Counts a repair round about to start, or returns the limit that stops it.
  startRepair(): PlanWarning | null {
    return this.limits.startRepair();
  }

  stopped(warning: PlanWarning): AgentStopped {
    const counters = this.counters();
    return { ok: false, counters, warning };
  }

  // A tool call, made by code in the fallback order. It is counted and
  // logged exactly like a call the model would make.
  async callTool(call: ToolCall): Promise<Step<ToolResult>> {
    const { clock } = this.dependencies;
    const startedAt = clock.now();
    const called = await this.tools.call(call);
    if (!called.ok) return called;
    const line = this.tools.log.at(-1)!;
    const seq = this.earlierCalls + line.seq;
    const { result } = called;
    const durationMs = clock.now() - startedAt;
    const payload = { ...line, seq, durationMs, accepted: result.ok, result };
    const kept = await this.note("tool-call", payload);
    if (!kept) return { ok: false, warning: TAKEN_OVER };
    return { ok: true, value: called.result };
  }

  // Asks the model for a JSON answer and checks it with the schema. A bad
  // answer is asked again with everything that was wrong so far; a failed
  // call, such as a rate limit, is asked again as it was.
  async askModel<Schema extends z.ZodType>(
    request: ModelRequest,
    schema: Schema,
  ): Promise<Step<z.output<Schema>>> {
    const problems: string[] = [];
    for (let attempt = 1; attempt <= MODEL_ATTEMPTS; attempt += 1) {
      const asked = withProblems(request, problems);
      const answered = await this.answerOf(asked, attempt);
      if (!answered.ok) return answered;
      const text = answered.value;
      if (text === null) continue; // the same request again
      const parsed = parseAnswer(schema, text);
      if (parsed.ok) return { ok: true, value: parsed.value };
      const problem = parsed.error;
      problems.push(problem);
      const kept = await this.note("answer-refused", { attempt, problem });
      if (!kept) return { ok: false, warning: TAKEN_OVER };
    }
    return { ok: false, warning: NO_USABLE_ANSWER };
  }

  // The model's raw text, or null when the call itself failed. Each prompt
  // and answer is logged; they hold places, aliases and interests only.
  private async answerOf(
    request: ModelRequest,
    attempt: number,
  ): Promise<Step<string | null>> {
    const { model, clock } = this.dependencies;
    const startedAt = clock.now();
    let sends = 0;
    const onSend = () => {
      sends += 1;
    };
    const timed = await this.limits.withinDeadline((signal) =>
      model.complete(request, signal, onSend).catch(failedCall),
    );
    const durationMs = clock.now() - startedAt;
    if (!timed.ok) {
      // Cut off by the 90 seconds: without this line the trace would end
      // before the call that used them up.
      const answer = `call failed: ${timed.warning.detail}`;
      const name = model.name;
      const cutOff = { model: name, attempt, durationMs, answer, sends };
      await this.note("model-call", cutOff);
      return timed;
    }
    const answer = timed.value;
    const payload = {
      model: model.name,
      attempt,
      durationMs,
      userPrompt: request.userPrompt,
      answer: answerText(answer),
      finishReason: finishReasonOf(answer),
      usage: usageOf(answer),
      sends,
    };
    const kept = await this.note("model-call", payload);
    if (!kept) return { ok: false, warning: TAKEN_OVER };
    if ("failed" in answer) return { ok: true, value: null };
    return { ok: true, value: answer.text };
  }

  // Writes an event to the run log, such as a fallback the code took. False
  // means the run was taken over and must stop.
  note(type: string, payload: unknown): Promise<boolean> {
    const counters = this.counters();
    const event = { type, activeMs: counters.activeMs, payload };
    return this.record(counters, event);
  }
}

// A failed call, such as a rate limit, is kept as its message only: an
// error object can carry request headers, and so the key.
interface FailedCall {
  readonly failed: string;
}

function failedCall(error: unknown): FailedCall {
  if (error instanceof Error) return { failed: error.message };
  return { failed: "unknown error" };
}

function answerText(answer: ModelAnswer | FailedCall): string {
  if ("failed" in answer) return `call failed: ${answer.failed}`;
  return answer.text;
}

// Why the answer stopped and what it cost, when the provider said: null in
// the log otherwise, so a missing value is visible rather than left out.
function finishReasonOf(answer: ModelAnswer | FailedCall): string | null {
  if ("failed" in answer) return null;
  return answer.finishReason ?? null;
}

function usageOf(answer: ModelAnswer | FailedCall): TokenUsage | null {
  if ("failed" in answer) return null;
  return answer.usage ?? null;
}

// A later attempt tells the model what was wrong with every earlier one, so
// fixing one mistake does not bring back another, and points it back at the
// example. In the PA#4 own-request run the model
// nested dayFrame inside each place, or proposed too few places, twice in a
// row; the schema stays as strict, the model is told how to meet it.
const ANSWER_AGAIN =
  "Answer again with the whole JSON object, shaped exactly like the example in the instructions: every field at the same level as in the example, and as many items as the rules ask for.";

function withProblems(
  request: ModelRequest,
  problems: readonly string[],
): ModelRequest {
  if (problems.length === 0) return request;
  const refused = refusalsOf(problems);
  const note = `${refused}\n${ANSWER_AGAIN}`;
  const userPrompt = `${request.userPrompt}\n\n${note}`;
  return { ...request, userPrompt };
}

function refusalsOf(problems: readonly string[]): string {
  if (problems.length === 1) {
    return `Your previous answer was refused: ${problems[0]}`;
  }
  const listed = problems.map((problem) => `- ${problem}`).join("\n");
  return `Your previous answers were refused:\n${listed}`;
}
