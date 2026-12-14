// validate_plan: every rule the plan breaks, with the same codes and
// pointers as Save. It only reads the plan; it never saves or shares it. See
// sections 5 and 6 of docs/contract/eval.md.
//
// At most MAX_VIOLATIONS are listed, each with a short detail, so a huge
// plan cannot flood the model's context; the rest are counted.

import { validatePlan } from "../../planning/validator.js";
import type { Violation } from "../../planning/violations.js";
import type { ToolResult } from "../limited-toolbox.js";
import { checkArgs, shortLine, stopsArgs, type ToolSession } from "./tool.js";

const MAX_VIOLATIONS = 20;

export function validatePlanTool(
  raw: unknown,
  session: ToolSession,
): ToolResult {
  const { context, catalog, forecast } = session;
  const args = checkArgs(stopsArgs(context), raw);
  if (!args.ok) return args;
  const found = validatePlan(args.value.stops, context, catalog, forecast);
  const violations = found.slice(0, MAX_VIOLATIONS).map(withShortDetail);
  const valid = found.length === 0;
  const hidden = found.length - violations.length;
  if (hidden === 0) return { ok: true, value: { valid, violations } };
  return { ok: true, value: { valid, violations, more: hidden } };
}

function withShortDetail(violation: Violation): Violation {
  return { ...violation, detail: shortLine(violation.detail) };
}
