// A ToolSession for tool tests: the published catalog and weather, and the
// group of m1 and m2 that eval-runner's tool request describes.

import { expect } from "vitest";
import type { ToolCall } from "../src/agent/limited-toolbox.js";
import type { Tool, ToolSession } from "../src/agent/tools/tool.js";
import { loadCatalogFiles } from "../src/places/catalog.loader.js";
import { CatalogStore } from "../src/places/catalog.store.js";
import type { TripContext } from "../src/trips/trip.context.js";
import { fileWeather } from "../src/weather/weather.file.js";
import { publishedData, toolProblemsWithEval } from "./eval-runner.js";

export const context: TripContext = {
  asOf: "2026-12-14",
  days: [
    {
      date: "2026-12-15",
      startTime: "08:00",
      endTime: "20:00",
      startPlaceId: "p014",
    },
  ],
  participants: [
    {
      alias: "m1",
      capVnd: null,
      interests: ["history", "culture"],
      visitedPlaceIds: ["p001"],
    },
    { alias: "m2", capVnd: 200_000, interests: [], visitedPlaceIds: [] },
  ],
  budget: { mode: "group", totalBudgetVnd: 500_000 },
};

const catalog = new CatalogStore(loadCatalogFiles(publishedData));
const forecast = await fileWeather(publishedData).load(
  context.asOf,
  context.days.map(({ date }) => date),
);

export const session: ToolSession = { context, catalog, forecast };

// The tool answers every good call and refuses every bad one, and eval.mjs
// counts exactly the bad ones as having the wrong structure.
export function expectArgsLikeEval(
  name: string,
  tool: Tool,
  cases: { good: readonly unknown[]; bad: readonly unknown[] },
): void {
  expect(cases.good.filter((args) => !tool(args, session).ok)).toEqual([]);
  expect(cases.bad.filter((args) => tool(args, session).ok)).toEqual([]);
  const calls: ToolCall[] = [...cases.good, ...cases.bad].map((args) => ({
    tool: name,
    args,
  }));
  const flagged = toolProblemsWithEval(calls).map(({ call }) => call);
  const badSeqs = cases.bad.map((_, index) => cases.good.length + index + 1);
  expect(flagged).toEqual(badSeqs);
}
