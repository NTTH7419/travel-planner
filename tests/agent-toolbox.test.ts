import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";
import { LimitedToolBox } from "../src/agent/limited-toolbox.js";
import { RunLimits, NO_COUNTERS } from "../src/agent/limits.js";
import { TOOL_NAMES, toolBox } from "../src/agent/tools/toolbox.js";
import { root } from "./eval-runner.js";
import { session } from "./tool-session.js";

const box = toolBox(session);
const signal = new AbortController().signal;

describe("toolBox", () => {
  it("holds the seven published tools", () => {
    expect([...TOOL_NAMES].sort()).toEqual([
      "compute_cost",
      "get_menu",
      "get_profile",
      "get_travel_time",
      "get_weather",
      "search_places",
      "validate_plan",
    ]);
  });

  it("finds a tool by the name the model used", async () => {
    const answer = await box(
      { tool: "get_profile", args: { member: "m2" } },
      signal,
    );
    expect(answer).toEqual({
      ok: true,
      value: { interests: [], visitedPlaces: [] },
    });
  });

  it("answers an unknown tool with the real ones", async () => {
    for (const tool of [
      "book_hotel",
      "toString",
      "__proto__",
      "x".repeat(5000),
    ]) {
      const answer = await box({ tool, args: {} }, signal);
      expect(answer).toEqual({
        ok: false,
        error: expect.stringContaining("get_profile, search_places"),
      });
      expect(JSON.stringify(answer)).not.toContain(tool);
    }
  });

  it("answers a missing argument by name, counts it, and goes on", async () => {
    // Every tool with a required argument, called without it. The answer
    // names each missing argument, which only the argument check can do:
    // a later lookup would say the place or member is unknown instead.
    const required: Record<string, string[]> = {
      get_profile: ["member"],
      get_menu: ["place"],
      get_travel_time: ["from", "to"],
      get_weather: ["date"],
      compute_cost: ["stops"],
      validate_plan: ["stops"],
    };
    const limits = new RunLimits(NO_COUNTERS);
    const tools = new LimitedToolBox(box, limits);
    for (const [tool, names] of Object.entries(required)) {
      const called = await tools.call({ tool, args: {} });
      if (!called.ok) throw new Error(`${tool} was refused by a limit`);
      expect(called.result.ok).toBe(false);
      if (called.result.ok) continue;
      for (const name of names) {
        expect(called.result.error).toContain(`"${name}"`);
        expect(called.result.error).toContain("received undefined");
      }
    }
    expect(limits.counters().toolCalls).toBe(6);
    const next = await tools.call({
      tool: "get_menu",
      args: { place: "p001" },
    });
    expect(next.ok && next.result.ok).toBe(true);
  });

  it("is counted and logged when wrapped, even for a bad call", async () => {
    const tools = new LimitedToolBox(box, new RunLimits(NO_COUNTERS));
    await tools.call({ tool: "get_menu", args: { place: 1 } });
    await tools.call({ tool: "get_menu", args: { place: "p001" } });
    expect(tools.log.map(({ seq, args }) => ({ seq, args }))).toEqual([
      { seq: 1, args: { place: 1 } },
      { seq: 2, args: { place: "p001" } },
    ]);
  });
});

describe("the agent's way to the tools", () => {
  const eslint = new ESLint({ cwd: root });
  const lint = async (code: string, file: string) => {
    const [result] = await eslint.lintText(code, {
      filePath: `${root}${file}`,
    });
    return result!.messages.map(({ ruleId }) => ruleId);
  };

  it("refuses a raw tool outside tools/", async () => {
    const raw =
      'import { getMenu } from "./tools/get-menu.js";\nvoid getMenu;\n';
    expect(await lint(raw, "src/agent/agent.ts")).toContain(
      "no-restricted-imports",
    );
  });

  it("allows the toolbox", async () => {
    const boxed =
      'import { toolBox } from "./tools/toolbox.js";\nvoid toolBox;\n';
    expect(await lint(boxed, "src/agent/agent.ts")).toEqual([]);
  });
});
