import { describe, expect, it } from "vitest";
import {
  LimitedToolBox,
  type ToolCall,
  type ToolResult,
  type ToolBox,
} from "../src/agent/limited-toolbox.js";
import {
  MAX_ACTIVE_MS,
  NO_COUNTERS,
  RunLimits,
  type Clock,
} from "../src/agent/limits.js";
import type { RunCounters } from "../src/plans/planning.model.js";

const stoppedClock: Clock = { now: () => 0 };

// Fake tools: they answer at once and remember every call they ran.
function fakeToolBox() {
  const ran: ToolCall[] = [];
  const toolBox: ToolBox = (call) => {
    ran.push(call);
    const result: ToolResult = { ok: true, value: "done" };
    return Promise.resolve(result);
  };
  return { toolBox, ran };
}

// A fake model that never stops: it asks for a tool on every turn until the
// limits refuse, which is the only thing that can end its run.
async function modelThatNeverStops(tools: LimitedToolBox) {
  for (let turn = 1; turn <= 100; turn += 1) {
    const called = await tools.call({ tool: "get_menu", args: { turn } });
    if (!called.ok) return called.warning;
  }
  throw new Error("The limits did not stop the model");
}

const limitsFrom = (counters: RunCounters = NO_COUNTERS) =>
  new RunLimits(counters, stoppedClock);

describe("LimitedToolBox", () => {
  it("runs 12 calls and never starts the 13th", async () => {
    const { toolBox, ran } = fakeToolBox();
    const limits = limitsFrom();
    const tools = new LimitedToolBox(toolBox, limits);
    const warning = await modelThatNeverStops(tools);
    expect(warning.code).toBe("tool-limit");
    expect(ran).toHaveLength(12);
    expect(limits.counters().toolCalls).toBe(12);
  });

  it("logs one line per call, in order, matching the counter", async () => {
    const { toolBox } = fakeToolBox();
    const limits = limitsFrom();
    const tools = new LimitedToolBox(toolBox, limits);
    await modelThatNeverStops(tools);
    expect(tools.log.map(({ seq }) => seq)).toEqual(
      Array.from({ length: 12 }, (_, n) => n + 1),
    );
    expect(tools.log[0]).toEqual({
      seq: 1,
      tool: "get_menu",
      args: { turn: 1 },
    });
    expect(tools.log).toHaveLength(limits.counters().toolCalls);
  });

  it("keeps the refused call out of the log but on record", async () => {
    const { toolBox } = fakeToolBox();
    const tools = new LimitedToolBox(toolBox, limitsFrom());
    await modelThatNeverStops(tools);
    expect(tools.refused).toEqual([{ tool: "get_menu", args: { turn: 13 } }]);
  });

  it("counts and logs a call with malformed arguments as sent", async () => {
    const bad: ToolBox = () =>
      Promise.resolve({ ok: false, error: "arguments are not JSON" });
    const limits = limitsFrom();
    const tools = new LimitedToolBox(bad, limits);
    const called = await tools.call({ tool: "get_menu", args: '{"place": p0' });
    expect(called).toEqual({
      ok: true,
      result: { ok: false, error: "arguments are not JSON" },
    });
    expect(tools.log).toEqual([
      { seq: 1, tool: "get_menu", args: '{"place": p0' },
    ]);
    expect(limits.counters().toolCalls).toBe(1);
  });

  it("continues the count and the log from propose into build", async () => {
    const { toolBox, ran } = fakeToolBox();
    const propose = limitsFrom();
    const proposing = new LimitedToolBox(toolBox, propose);
    for (let n = 0; n < 5; n += 1)
      await proposing.call({ tool: "search_places", args: {} });

    const build = limitsFrom(propose.counters());
    const building = new LimitedToolBox(toolBox, build, proposing.log);
    const warning = await modelThatNeverStops(building);
    expect(warning.code).toBe("tool-limit");
    expect(ran).toHaveLength(12);
    expect(building.log.at(-1)?.seq).toBe(12);
  });

  it("cuts off a tool still running at the deadline", async () => {
    const hangs: ToolBox = () => new Promise(() => undefined);
    const nearlyDone = { ...NO_COUNTERS, activeMs: MAX_ACTIVE_MS - 20 };
    const tools = new LimitedToolBox(hangs, limitsFrom(nearlyDone));
    const called = await tools.call({ tool: "get_weather", args: {} });
    expect(called).toMatchObject({
      ok: false,
      warning: { code: "time-limit" },
    });
    expect(tools.log).toHaveLength(1); // it started, so it counts
  });
});
