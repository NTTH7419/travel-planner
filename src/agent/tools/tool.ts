// What every tool shares. See section 6 of docs/contract/eval.md.
//
// A tool sees the run through a ToolSession, built from the session before
// the run starts. It holds no user, group or trip id, so no argument the
// model writes can reach one.

import { z } from "zod";
import type { CatalogStore } from "../../places/catalog.store.js";
import { stopsSchema } from "../../planning/plan.schema.js";
import type { TripContext } from "../../trips/trip.context.js";
import type { WeatherForecast } from "../../weather/weather.model.js";
import type { ToolResult } from "../limited-toolbox.js";

export interface ToolSession {
  readonly context: TripContext;
  readonly catalog: CatalogStore;
  readonly forecast: WeatherForecast;
}

// A tool takes the arguments raw, exactly as the model sent them, and checks
// them first, with checkArgs.
export type Tool = (raw: unknown, session: ToolSession) => ToolResult;

// Tools declare their arguments with z.strictObject, so an argument the
// contract does not list, such as a userId, is refused instead of ignored.
// A string argument must not be empty, as the eval checks.
export const nonEmptyText = z.string().min(1, "must not be empty");

// The stops of compute_cost and validate_plan. Recipients must be members of
// this run, which only the session knows.
export function stopsArgs(context: TripContext) {
  const aliases = context.participants.map(({ alias }) => alias);
  return z.strictObject({ stops: stopsSchema(aliases) });
}

export type CheckedArgs<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: string };

// The failure is already a ToolResult, so a tool returns it as it is.
export function checkArgs<Schema extends z.ZodType>(
  schema: Schema,
  raw: unknown,
): CheckedArgs<z.output<Schema>> {
  // A string is what the model sent when its arguments were not JSON.
  if (typeof raw === "string") {
    return { ok: false, error: "the arguments are not valid JSON" };
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: describeIssues(parsed.error.issues) };
  }
  return { ok: true, value: parsed.data };
}

// An error goes back into the model's context, so it stays small however
// much the model sent: a few problems, each on one short line.
const MAX_PROBLEMS = 5;
const MAX_LINE = 120;

export function describeProblems(lines: readonly string[]): string {
  const shown = lines.slice(0, MAX_PROBLEMS).map(shortLine);
  const hidden = lines.length - shown.length;
  if (hidden > 0) shown.push(`and ${hidden} more`);
  return shown.join("\n");
}

export function shortLine(line: string): string {
  if (line.length <= MAX_LINE) return line;
  return `${line.slice(0, MAX_LINE)}…`;
}

// One line per problem, each naming the argument it is about.
function describeIssues(issues: readonly z.core.$ZodIssue[]): string {
  const lines = issues.map((issue) => {
    const path = issue.path.map(String).join(".");
    if (path === "") return issue.message;
    return `"${path}": ${issue.message}`;
  });
  return describeProblems(lines);
}
