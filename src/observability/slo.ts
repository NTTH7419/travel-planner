// The service level objective: 90% of plans come back within 60 seconds of
// agent time, over 7 days. The scheduled check and the dashboard share it.

import { QUOTA_REACHED, type RunOutcome } from "../plans/planning.model.js";

export const SLO_TARGET = 0.9;
export const SLO_SECONDS = 60;
export const WINDOW_DAYS = 7;
// Below this, one slow run would be a breach by itself.
const MIN_RUNS = 3;

export function sloOf(
  runs: readonly RunOutcome[],
  checkedAt: Date,
  withinSeconds = SLO_SECONDS,
) {
  const ended = runs.filter(hasEnded);
  const misses = ended.filter((run) => !isGood(run, withinSeconds));
  const good = ended.length - misses.length;
  const ratio = ended.length === 0 ? null : good / ended.length;
  return {
    target: SLO_TARGET,
    withinSeconds,
    windowDays: WINDOW_DAYS,
    ended: ended.length,
    good,
    ratio,
    status: statusOf(ended.length, ratio),
    lastMissAt: misses.at(-1)?.createdAt ?? null,
    checkedAt: checkedAt.toISOString(),
  };
}

// A run the daily quota refused never started work, so no number counts it.
export function hasWorked(run: RunOutcome): boolean {
  return run.warning?.detail !== QUOTA_REACHED.detail;
}

// A run waiting for the user, or still working, has no result yet.
function hasEnded(run: RunOutcome): boolean {
  if (!hasWorked(run)) return false;
  return run.status === "finished" || run.status === "interrupted";
}

function isGood(run: RunOutcome, withinSeconds: number): boolean {
  const inTime = run.counters.activeMs <= withinSeconds * 1000;
  return run.status === "finished" && inTime;
}

function statusOf(ended: number, ratio: number | null) {
  if (ratio === null || ended < MIN_RUNS) return "no-data";
  return ratio >= SLO_TARGET ? "ok" : "breached";
}
