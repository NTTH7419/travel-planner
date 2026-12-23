// The dashboard's numbers, computed from the runs and events of the last 7
// days. Pure, so every metric is tested against runs written by hand.

import type { RunOutcome } from "../plans/planning.model.js";
import { BILLED_VND, FREE_REQUESTS_PER_DAY, SPENDING_CAP_VND } from "./cost.js";
import type { RunLogEvent } from "./run-events.js";
import { hasWorked, sloOf } from "./slo.js";
import { modelTotals, secondsOf, sum } from "./trace.js";

const DAY_MS = 86_400_000;
const RECENT_RUNS = 20;
const TIMED_OUT = /did not answer in time|limit of \d+ seconds/;

export function dashboardOf(
  startedRuns: readonly RunOutcome[],
  events: readonly RunLogEvent[],
  from: Date,
  to: Date,
) {
  const runs = startedRuns.filter(hasWorked);
  const finished = runs.filter(({ status }) => status === "finished");
  return {
    from: from.toISOString(),
    to: to.toISOString(),
    runs: runCounts(runs),
    plansPerHour: plansPerHour(finished),
    planSeconds: planSeconds(finished),
    toolCalls: toolCalls(events),
    repairRounds: repairRounds(runs),
    validator: refusedSaves(events),
    stopped: stopped(runs),
    model: modelUse(events, to),
    slo: sloOf(runs, to),
    recentRuns: recentRuns(runs, events),
  };
}

function runCounts(runs: readonly RunOutcome[]) {
  const count = (status: string) =>
    runs.filter((run) => run.status === status).length;
  return {
    started: runs.length,
    finished: count("finished"),
    interrupted: count("interrupted"),
    waitingForUser: count("proposed"),
  };
}

function plansPerHour(finished: readonly RunOutcome[]) {
  const hours = finished.map((run) => `${run.createdAt.slice(0, 13)}:00:00Z`);
  const counts = countEach(hours);
  return Object.entries(counts)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([hour, plans]) => ({ hour, plans }));
}

function planSeconds(finished: readonly RunOutcome[]) {
  const sorted = finished
    .map((run) => run.counters.activeMs)
    .sort((left, right) => left - right);
  const p50 = nearestRank(sorted, 0.5);
  const p90 = nearestRank(sorted, 0.9);
  return { count: sorted.length, p50, p90 };
}

// The same nearest-rank percentile eval.mjs uses.
function nearestRank(sorted: readonly number[], share: number): number | null {
  const activeMs = sorted[Math.ceil(share * sorted.length) - 1];
  return activeMs === undefined ? null : secondsOf(activeMs);
}

// Only calls whose structure was recorded count in the share.
function toolCalls(events: readonly RunLogEvent[]) {
  const calls = events.filter(({ type }) => type === "tool-call");
  const judged = calls.filter(({ ok }) => ok !== null);
  const correct = judged.filter(({ ok }) => ok).length;
  const share = judged.length === 0 ? null : correct / judged.length;
  return { total: calls.length, judged: judged.length, correct, share };
}

function repairRounds(runs: readonly RunOutcome[]) {
  const rounds = runs.map((run) => run.counters.repairRounds);
  const total = sum(rounds);
  const runsRepaired = rounds.filter((count) => count > 0).length;
  return { total, runsRepaired };
}

function refusedSaves(events: readonly RunLogEvent[]) {
  const saves = events.filter(({ type }) => type === "save-validated");
  const refused = saves.filter(({ ok }) => ok === false);
  const byCode = countEach(refused.flatMap(({ codes }) => codes));
  return { saves: saves.length, refusedSaves: refused.length, byCode };
}

function stopped(runs: readonly RunOutcome[]) {
  const count = (code: string) =>
    runs.filter(({ warning }) => warning?.code === code).length;
  return {
    toolLimit: count("tool-limit"),
    timeLimit: count("time-limit"),
    repairLimit: count("repair-limit"),
    other: count("interrupted"),
  };
}

function modelUse(events: readonly RunLogEvent[], to: Date) {
  const calls = events.filter(({ type }) => type === "model-call");
  const failed = calls.filter(({ ok }) => ok === false);
  const timeouts = failed.filter(({ detail }) => TIMED_OUT.test(detail));
  const refused = events.filter(({ type }) => type === "answer-refused");
  const dayAgo = to.getTime() - DAY_MS;
  const lastDay = calls.filter(({ at }) => Date.parse(at) >= dayAgo);
  return {
    ...modelTotals(calls),
    errors: failed.length - timeouts.length,
    timeouts: timeouts.length,
    refusedAnswers: refused.length,
    billedVnd: BILLED_VND,
    capVnd: SPENDING_CAP_VND,
    requestsLastDay: sum(lastDay.map(({ model }) => model?.requests ?? 1)),
    freeRequestsPerDay: FREE_REQUESTS_PER_DAY,
  };
}

function recentRuns(
  runs: readonly RunOutcome[],
  events: readonly RunLogEvent[],
) {
  const latest = [...runs].reverse().slice(0, RECENT_RUNS);
  return latest.map((run) => {
    const own = events.filter(({ runId }) => runId === run.id);
    return {
      runId: run.id,
      startedAt: run.createdAt,
      status: run.status,
      seconds: secondsOf(run.counters.activeMs),
      toolCalls: run.counters.toolCalls,
      repairRounds: run.counters.repairRounds,
      warning: run.warning?.code ?? null,
      costUsd: modelTotals(own).costUsd,
    };
  });
}

function countEach(names: readonly string[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const name of names) counts[name] = (counts[name] ?? 0) + 1;
  return counts;
}
