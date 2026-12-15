// get_travel_time: minutes by motorbike from one place to another, read from
// the matrix in that direction; the way back may differ. See section 6 of
// docs/contract/eval.md.

import { z } from "zod";
import type { ToolResult } from "../limited-toolbox.js";
import { checkArgs, nonEmptyText, type ToolSession } from "./tool.js";

const travelArgs = z.strictObject({ from: nonEmptyText, to: nonEmptyText });

export function getTravelTime(raw: unknown, session: ToolSession): ToolResult {
  const args = checkArgs(travelArgs, raw);
  if (!args.ok) return args;
  const { from, to } = args.value;
  const travel = session.catalog.travelTime(from, to);
  if (!travel) {
    return { ok: false, error: unknownPlaceError(args.value, session) };
  }
  return { ok: true, value: { from, to, ...travel } };
}

// Names each argument that is not a place, so the model fixes the right one.
// The loader makes the matrix hold every place, so that is the only way to
// miss.
function unknownPlaceError(
  args: { from: string; to: string },
  session: ToolSession,
): string {
  const { catalog } = session;
  const fromKnown = catalog.hasPlace(args.from);
  const toKnown = catalog.hasPlace(args.to);
  if (!fromKnown && !toKnown) return '"from" and "to" are not known places';
  if (!fromKnown) return '"from" is not a known place';
  return '"to" is not a known place';
}
