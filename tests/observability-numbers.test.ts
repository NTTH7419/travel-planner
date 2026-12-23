// The SLO and the dashboard's numbers, against runs and events written by
// hand, and the reading of events from before PA#5.

import { describe, expect, it } from "vitest";
import { listPriceUsd } from "../src/observability/cost.js";
import { dashboardOf } from "../src/observability/dashboard.js";
import { viewerIdsFrom } from "../src/observability/observability.service.js";
import { readEvent, safeText } from "../src/observability/run-events.js";
import { sloOf } from "../src/observability/slo.js";
import {
  QUOTA_REACHED,
  type RunOutcome,
  type PlanWarning,
} from "../src/plans/planning.model.js";
import type { StoredEvent } from "../src/plans/planning.store.js";

const NOW = new Date("2026-12-23T12:00:00.000Z");
const WEEK_AGO = new Date("2026-12-16T12:00:00.000Z");
const AT = "2026-12-23T10:15:00.000Z";

const warning = (
  code: PlanWarning["code"],
  detail = "stopped",
): PlanWarning => ({ code, detail });

function run(
  id: number,
  seconds: number,
  change: Partial<RunOutcome> = {},
): RunOutcome {
  return {
    id,
    status: "finished",
    counters: { toolCalls: 5, repairRounds: 0, activeMs: seconds * 1000 },
    proposalId: id,
    planId: id,
    warning: null,
    createdAt: AT,
    ...change,
  };
}

function event(type: string, payload: unknown, at = AT): StoredEvent {
  return { runId: 1, at, type, activeMs: 0, payload };
}

const dashboard = (
  runs: readonly RunOutcome[],
  events: readonly StoredEvent[] = [],
) => dashboardOf(runs, events.map(readEvent), WEEK_AGO, NOW);

describe("sloOf", () => {
  const fast = (count: number) =>
    Array.from({ length: count }, (_, index) => run(index + 1, 10));

  it("stays quiet at exactly 90%, and breaches below", () => {
    expect(sloOf([...fast(9), run(10, 61)], NOW)).toMatchObject({
      ended: 10,
      good: 9,
      ratio: 0.9,
      status: "ok",
    });
    const slow = [...fast(8), run(9, 61), run(10, 61)];
    expect(sloOf(slow, NOW).status).toBe("breached");
  });

  it("counts 60 seconds as in time and an interrupted run as a miss", () => {
    const broken = run(3, 5, {
      status: "interrupted",
      createdAt: "2026-12-23T11:00:00.000Z",
    });
    expect(sloOf([run(1, 60), run(2, 60), broken], NOW)).toMatchObject({
      good: 2,
      status: "breached",
      lastMissAt: "2026-12-23T11:00:00.000Z",
    });
  });

  it("leaves out runs refused by the quota, working or waiting", () => {
    const quota = { status: "interrupted", warning: QUOTA_REACHED } as const;
    const runs = [
      ...fast(3),
      run(4, 0, quota),
      run(5, 80, { status: "proposed" }),
      run(6, 80, { status: "building" }),
    ];
    expect(sloOf(runs, NOW)).toMatchObject({ ended: 3, status: "ok" });
  });

  it("does not judge fewer than 3 runs", () => {
    expect(sloOf([run(1, 80), run(2, 80)], NOW).status).toBe("no-data");
  });

  it("breaches on the same runs with a rehearsal's tighter limit", () => {
    expect(sloOf(fast(3), NOW).status).toBe("ok");
    expect(sloOf(fast(3), NOW, 1).status).toBe("breached");
  });
});

describe("dashboardOf", () => {
  it("takes p50 and p90 by nearest rank, over finished runs only", () => {
    const seconds = [10, 20, 30, 40, 50, 60, 70, 80, 85, 90];
    const runs = seconds.map((value, index) => run(index + 1, value));
    const stopped = run(11, 5, { status: "interrupted" });
    expect(dashboard([...runs, stopped]).planSeconds).toEqual({
      count: 10,
      p50: 50,
      p90: 85,
    });
    expect(dashboard([]).planSeconds).toEqual({
      count: 0,
      p50: null,
      p90: null,
    });
  });

  it("counts runs stopped by each limit, without the quota", () => {
    const runs = [
      run(1, 90, { warning: warning("time-limit") }),
      run(2, 20, { warning: warning("tool-limit") }),
      run(3, 20, { warning: warning("repair-limit") }),
      run(4, 20, { status: "interrupted", warning: warning("interrupted") }),
      run(5, 0, { status: "interrupted", warning: QUOTA_REACHED }),
    ];
    const { stopped, runs: counts } = dashboard(runs);
    expect(stopped).toEqual({
      toolLimit: 1,
      timeLimit: 1,
      repairLimit: 1,
      other: 1,
    });
    expect(counts).toMatchObject({ started: 4, interrupted: 1 });
  });

  it("separates model errors from timeouts, and adds up tokens and cost", () => {
    const usage = { promptTokens: 3_000, completionTokens: 1_400 };
    const failed = (reason: string) =>
      event("model-call", { model: "m", answer: `call failed: ${reason}` });
    const events = [
      event("model-call", { model: "m", answer: "{}", usage }),
      event(
        "model-call",
        { model: "m", answer: "{}", usage },
        "2026-12-20T00:00:00.000Z",
      ),
      failed("the model provider answered 503: busy"),
      failed("the model provider did not answer in time"),
      failed("The agent reached its limit of 90 seconds."),
    ];
    expect(dashboard([run(1, 10)], events).model).toMatchObject({
      calls: 5,
      errors: 1,
      timeouts: 2,
      promptTokens: 6_000,
      completionTokens: 2_800,
      costUsd: 0.0088,
      requestsLastDay: 4,
    });
  });

  it("counts every request a call sent against the free quota", () => {
    const call = (sends?: number) =>
      event("model-call", { model: "m", answer: "{}", sends });
    const events = [call(1), call(3), call()];
    expect(dashboard([run(1, 10)], events).model).toMatchObject({
      calls: 3,
      requestsLastDay: 5,
    });
  });

  it("measures the structure share over calls that recorded it", () => {
    const tool = (accepted?: boolean) =>
      event("tool-call", { tool: "get_menu", args: {}, accepted });
    const events = [tool(true), tool(true), tool(true), tool(false), tool()];
    expect(dashboard([run(1, 10)], events).toolCalls).toEqual({
      total: 5,
      judged: 4,
      correct: 3,
      share: 0.75,
    });
  });
});

describe("readEvent", () => {
  it("reads an event from before PA#5 with unknowns, not zeros", () => {
    const old = event("tool-call", { seq: 1, tool: "get_menu", args: {} });
    expect(readEvent(old)).toMatchObject({
      name: "get_menu",
      durationMs: null,
      ok: null,
    });
  });
});

describe("safeText", () => {
  it("removes emails, keys and place ids, and cuts long text", () => {
    const text = "me@example.com used AIzaSyFakeFakeFake and sk-abcdefgh1234";
    expect(safeText(text)).toBe("[removed] used [removed] and [removed]");
    expect(safeText("The pinned places p001, p007-m2 do not fit")).toBe(
      "The pinned places [place], [place] do not fit",
    );
    expect(safeText("x".repeat(500))).toHaveLength(301);
  });
});

describe("settings and prices", () => {
  it("reads only whole ids from OPS_VIEWER_IDS", () => {
    expect(viewerIdsFrom("6, 7,x,-1,,08")).toEqual(new Set([6, 7]));
    expect(viewerIdsFrom(undefined)).toEqual(new Set());
  });

  it("prices tokens as the README does", () => {
    // 3,070 x $0.30/1M + 1,490 x $2.50/1M
    expect(listPriceUsd(3_070, 1_490)).toBeCloseTo(0.004646, 6);
  });
});
