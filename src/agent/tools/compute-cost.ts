// compute_cost: what each member pays and the group total, computed only
// here from catalog prices. A plan with an unknown place or item gets errors,
// never a partial total. See sections 4 and 6 of docs/contract/eval.md.

import { computeCost } from "../../planning/cost.js";
import type { ToolResult } from "../limited-toolbox.js";
import {
  checkArgs,
  describeProblems,
  stopsArgs,
  type ToolSession,
} from "./tool.js";

export function computeCostTool(
  raw: unknown,
  session: ToolSession,
): ToolResult {
  const { context, catalog } = session;
  const args = checkArgs(stopsArgs(context), raw);
  if (!args.ok) return args;
  const result = computeCost(args.value.stops, context, catalog);
  if (!result.ok) {
    const lines = result.errors.map(
      ({ pointer, detail }) => `${pointer}: ${detail}`,
    );
    return { ok: false, error: describeProblems(lines) };
  }
  return { ok: true, value: result.cost };
}
