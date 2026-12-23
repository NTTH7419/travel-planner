// Keeps model calls at least a gap apart, so a free tier's per-minute limit
// holds. One request makes 2 or 3 calls back to back, so a pause between
// requests was not enough: the PA#3 dev run peaked at 17 calls a minute
// against a limit of 15.
//
// The wait happens inside the run, before the call it delays, so it counts
// in `seconds` and against the 90-second limit. The seconds in plans.jsonl
// then add up to the time the whole command takes.

import type { ModelAnswer, ModelClient, ModelRequest } from "./model.js";
import { sleep } from "./sleep.js";

export interface Timer {
  now(): number; // milliseconds, monotonic
  sleep(ms: number, signal: AbortSignal): Promise<void>;
}

const realTimer: Timer = { now: () => performance.now(), sleep };

export class PacedModel implements ModelClient {
  readonly name: string;
  private nextStart = Number.NEGATIVE_INFINITY;

  constructor(
    private readonly inner: ModelClient,
    private readonly gapMs: number,
    private readonly timer: Timer = realTimer,
  ) {
    this.name = inner.name;
  }

  async complete(
    request: ModelRequest,
    signal: AbortSignal,
    onSend?: () => void,
  ): Promise<ModelAnswer> {
    const now = this.timer.now();
    const start = Math.max(now, this.nextStart);
    // The slot is taken before waiting, so calls made together line up one
    // gap apart instead of all leaving at once.
    this.nextStart = start + this.gapMs;
    const wait = start - now;
    if (wait > 0) await this.timer.sleep(wait, signal);
    return this.inner.complete(request, signal, onSend);
  }
}
