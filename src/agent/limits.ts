// The three limits of a run: at most 12 tool calls, 2 repair rounds and 90
// seconds of active work, for propose and build together. See
// docs/contract/eval.md, section 7. Each check runs before the work starts,
// so a 13th call or a 3rd repair never begins.
//
// One RunLimits covers one phase of active work. Build starts a new one from
// the counters propose ended with, so the time the user spends confirming is
// never counted.

import type { PlanWarning, RunCounters } from "../plans/planning.model.js";

export const MAX_TOOL_CALLS = 12;
export const MAX_REPAIR_ROUNDS = 2;
export const MAX_ACTIVE_MS = 90_000;

// A monotonic clock in milliseconds, such as performance.now. Tests use a
// fake one.
export interface Clock {
  now(): number;
}

export const monotonicClock: Clock = { now: () => performance.now() };

export const NO_COUNTERS: RunCounters = {
  toolCalls: 0,
  repairRounds: 0,
  activeMs: 0,
};

// The result of work run against the deadline.
export type Timed<T> =
  { ok: true; value: T } | { ok: false; warning: PlanWarning };

export class RunLimits {
  private toolCalls: number;
  private repairRounds: number;
  private readonly activeBefore: number;
  private readonly startedAt: number;

  constructor(
    start: RunCounters,
    private readonly clock: Clock = monotonicClock,
  ) {
    this.toolCalls = start.toolCalls;
    this.repairRounds = start.repairRounds;
    this.activeBefore = start.activeMs;
    this.startedAt = clock.now();
  }

  // What to store when this phase ends, and to start the next one from.
  counters(): RunCounters {
    const activeMs = this.activeMs();
    return {
      toolCalls: this.toolCalls,
      repairRounds: this.repairRounds,
      activeMs,
    };
  }

  // Counts a tool call that is about to start, or returns the limit that
  // stops it. A call with bad arguments counts like any other.
  startToolCall(): PlanWarning | null {
    const late = this.timeLimit();
    if (late) return late;
    if (this.toolCalls >= MAX_TOOL_CALLS) return toolLimit();
    this.toolCalls += 1;
    return null;
  }

  // Counts a repair round that is about to start, or returns the limit that
  // stops it. Building the first draft is not a repair.
  startRepair(): PlanWarning | null {
    const late = this.timeLimit();
    if (late) return late;
    if (this.repairRounds >= MAX_REPAIR_ROUNDS) return repairLimit();
    this.repairRounds += 1;
    return null;
  }

  // Runs work, such as a model call, that must stop at the deadline. The
  // work gets a signal that aborts then; if it ignores the signal, its
  // result is dropped all the same.
  async withinDeadline<T>(
    work: (signal: AbortSignal) => Promise<T>,
  ): Promise<Timed<T>> {
    const late = this.timeLimit();
    if (late) return { ok: false, warning: late };
    // A real clock gives fractions of a millisecond, which a timer refuses.
    // Rounding down aborts a moment early, never after the 90 seconds.
    const signal = AbortSignal.timeout(Math.floor(this.remainingMs()));
    const deadline = deadlineOf(signal);
    const value = await Promise.race([work(signal), deadline]);
    if (signal.aborted) return { ok: false, warning: timeLimit() };
    return { ok: true, value: value as T };
  }

  private activeMs(): number {
    const elapsed = this.clock.now() - this.startedAt;
    return this.activeBefore + elapsed;
  }

  private remainingMs(): number {
    return MAX_ACTIVE_MS - this.activeMs();
  }

  private timeLimit(): PlanWarning | null {
    return this.remainingMs() <= 0 ? timeLimit() : null;
  }
}

// Settles when the signal aborts, so a race against it ends at the deadline.
function deadlineOf(signal: AbortSignal): Promise<undefined> {
  return new Promise((resolve) => {
    signal.addEventListener("abort", () => resolve(undefined), { once: true });
  });
}

const toolLimit = (): PlanWarning => ({
  code: "tool-limit",
  detail: `The agent reached its limit of ${MAX_TOOL_CALLS} tool calls.`,
});

const repairLimit = (): PlanWarning => ({
  code: "repair-limit",
  detail: `The agent reached its limit of ${MAX_REPAIR_ROUNDS} repair rounds.`,
});

const timeLimit = (): PlanWarning => ({
  code: "time-limit",
  detail: `The agent reached its limit of ${MAX_ACTIVE_MS / 1000} seconds.`,
});
