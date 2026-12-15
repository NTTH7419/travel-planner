// The seven tools by the names the model calls them. This is the only file
// outside tools/ may import: the agent wraps it in a LimitedToolBox, so every
// call is counted, logged and timed. A lint rule refuses any other import.
// See section 6 of docs/contract/eval.md.

import type { ToolBox } from "../limited-toolbox.js";
import { computeCostTool } from "./compute-cost.js";
import { getMenu } from "./get-menu.js";
import { getProfile } from "./get-profile.js";
import { getTravelTime } from "./get-travel-time.js";
import { getWeather } from "./get-weather.js";
import { searchPlaces } from "./search-places.js";
import type { Tool, ToolSession } from "./tool.js";
import { validatePlanTool } from "./validate-plan.js";

export type { ToolSession } from "./tool.js";

const TOOLS: Readonly<Record<string, Tool>> = {
  get_profile: getProfile,
  search_places: searchPlaces,
  get_menu: getMenu,
  get_travel_time: getTravelTime,
  get_weather: getWeather,
  compute_cost: computeCostTool,
  validate_plan: validatePlanTool,
};

export const TOOL_NAMES = Object.keys(TOOLS);

// The model's tool name is never echoed back; the real ones are listed.
const NO_SUCH_TOOL = `there is no such tool; the tools are ${TOOL_NAMES.join(", ")}`;

// Tools answer at once from memory, so they never need the deadline's signal.
export function toolBox(session: ToolSession): ToolBox {
  return (call) => {
    const tool = Object.hasOwn(TOOLS, call.tool) ? TOOLS[call.tool] : undefined;
    if (!tool) {
      return Promise.resolve({ ok: false, error: NO_SUCH_TOOL });
    }
    return Promise.resolve(tool(call.args, session));
  };
}
