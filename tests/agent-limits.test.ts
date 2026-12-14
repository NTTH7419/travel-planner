import { describe, expect, it } from "vitest";
import {
  MAX_ACTIVE_MS,
  NO_COUNTERS,
  RunLimits,
  type Clock,
} from "../src/agent/limits.js";

// A clock that only moves when the test moves it.
function fakeClock() {
  let now = 0;
  const clock: Clock = { now: () => now };
  const advance = (ms: number) => {
    now += ms;
  };
  return { clock, advance };
}

const codeOf = (warning: { code: string } | null) => warning?.code ?? null;

describe("RunLimits", () => {
  it("allows 12 tool calls and refuses the 13th", () => {
    const limits = new RunLimits(NO_COUNTERS, fakeClock().clock);
    for (let call = 1; call <= 12; call += 1)
      expect(limits.startToolCall(), `call ${call}`).toBeNull();
    expect(codeOf(limits.startToolCall())).toBe("tool-limit");
    expect(limits.counters().toolCalls).toBe(12);
  });

  it("allows 2 repair rounds and refuses the 3rd", () => {
    const limits = new RunLimits(NO_COUNTERS, fakeClock().clock);
    expect(limits.startRepair()).toBeNull();
    expect(limits.startRepair()).toBeNull();
    expect(codeOf(limits.startRepair())).toBe("repair-limit");
    expect(limits.counters().repairRounds).toBe(2);
  });

  it("stops new work once 90 seconds of active work are used", () => {
    const { clock, advance } = fakeClock();
    const limits = new RunLimits(NO_COUNTERS, clock);
    advance(MAX_ACTIVE_MS - 1);
    expect(limits.startToolCall()).toBeNull();
    advance(1);
    expect(codeOf(limits.startToolCall())).toBe("time-limit");
    expect(codeOf(limits.startRepair())).toBe("time-limit");
  });

  it("carries the counters from propose into build", () => {
    const proposed = { toolCalls: 10, repairRounds: 1, activeMs: 60_000 };
    const { clock, advance } = fakeClock();
    const limits = new RunLimits(proposed, clock);
    expect(limits.startToolCall()).toBeNull();
    expect(limits.startToolCall()).toBeNull();
    expect(codeOf(limits.startToolCall())).toBe("tool-limit");
    expect(limits.startRepair()).toBeNull();
    expect(codeOf(limits.startRepair())).toBe("repair-limit");
    advance(30_000);
    expect(codeOf(limits.startRepair())).toBe("time-limit");
  });

  it("does not count the time the user spends confirming", () => {
    const { clock, advance } = fakeClock();
    const propose = new RunLimits(NO_COUNTERS, clock);
    advance(20_000);
    const proposed = propose.counters();
    advance(60 * 60 * 1000); // an hour on the confirmation screen
    const build = new RunLimits(proposed, clock);
    expect(build.counters().activeMs).toBe(20_000);
    expect(build.startToolCall()).toBeNull();
  });

  it("returns the result of work that ends in time", async () => {
    const limits = new RunLimits(NO_COUNTERS, fakeClock().clock);
    const result = await limits.withinDeadline(() => Promise.resolve(42));
    expect(result).toEqual({ ok: true, value: 42 });
  });

  it("runs work on a real clock, which reads fractions of a millisecond", async () => {
    const limits = new RunLimits(NO_COUNTERS, { now: () => 0.25 });
    const result = await limits.withinDeadline(() => Promise.resolve(42));
    expect(result).toEqual({ ok: true, value: 42 });
    const real = new RunLimits(NO_COUNTERS);
    expect(await real.withinDeadline(() => Promise.resolve(7))).toEqual({
      ok: true,
      value: 7,
    });
  });

  it("cuts off work still running at the deadline, and aborts it", async () => {
    // 20 ms of the 90 seconds are left.
    const nearlyDone = { ...NO_COUNTERS, activeMs: MAX_ACTIVE_MS - 20 };
    const limits = new RunLimits(nearlyDone, fakeClock().clock);
    let aborted = false;
    const hangs = (signal: AbortSignal) =>
      new Promise<never>(() => {
        signal.addEventListener("abort", () => {
          aborted = true;
        });
      });
    const result = await limits.withinDeadline(hangs);
    expect(result).toMatchObject({
      ok: false,
      warning: { code: "time-limit" },
    });
    expect(aborted).toBe(true);
  });

  it("does not start work after the deadline", async () => {
    const spent = { ...NO_COUNTERS, activeMs: MAX_ACTIVE_MS };
    const limits = new RunLimits(spent, fakeClock().clock);
    let started = false;
    const result = await limits.withinDeadline(() => {
      started = true;
      return Promise.resolve(1);
    });
    expect(result.ok).toBe(false);
    expect(started).toBe(false);
  });
});
