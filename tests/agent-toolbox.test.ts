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
