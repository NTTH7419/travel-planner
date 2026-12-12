// The one shape of a schedule: what the model returns, what compute_cost and
// validate_plan receive, and what plans.jsonl holds. See section 3 of
// docs/contract/eval.md. It checks shape only; whether a place exists or is
// open is for the validator.

import { z } from "zod";
import type { FieldError } from "../shared/problems.js";

const TIME = /^(?:(?:[01]\d|2[0-3]):[0-5]\d|24:00)$/;

const isRealDate = (value: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
};

export const localDateSchema = z
  .string()
  .refine(isRealDate, "must be a real date, YYYY-MM-DD");
export const localTimeSchema = z
  .string()
  .regex(TIME, "must be a time from 00:00 to 24:00, HH:MM");
const idSchema = z.string().min(1, "must not be empty");

// z.object drops fields it does not know. That is how a price or a total
// written by the model is discarded before any code can read it.
//
// The recipients a line may name are the aliases of this run.
export function stopsSchema(aliases: readonly string[]) {
  const item = z.object({
    item: idSchema,
    qty: z.int().min(1).default(1), // for each recipient
    for: z
      .array(
        z
          .string()
          .refine((alias) => aliases.includes(alias), "is not in this run"),
      )
      .min(1, "must name at least one member")
      .refine(
        (names) => new Set(names).size === names.length,
        "must not name a member twice",
      )
      .default(() => [...aliases]),
  });
  return z.array(
    z
      .object({
        date: localDateSchema,
        place: idSchema,
        start: localTimeSchema,
        end: localTimeSchema,
        items: z.array(item),
      })
      // Zero-padded times compare correctly as text. A malformed time already
      // has its own error.
      .refine(
        ({ start, end }) => !TIME.test(start) || !TIME.test(end) || start < end,
        { path: ["end"], message: "must be later than start" },
      ),
  );
}

// A stop with its defaults filled in: every item has a quantity and names its
// recipients.
export type PlanStop = z.output<ReturnType<typeof stopsSchema>>[number];

export type PlanCheck =
  { ok: true; stops: PlanStop[] } | { ok: false; errors: FieldError[] };

// Reads a schedule from an untrusted value, and reports every broken field.
// Stops keep the order they came in, so a pointer still matches the input.
export function parsePlan(
  value: unknown,
  aliases: readonly string[],
): PlanCheck {
  const result = z.object({ stops: stopsSchema(aliases) }).safeParse(value);
  if (result.success) return { ok: true, stops: result.data.stops };
  return {
    ok: false,
    errors: result.error.issues.map((issue) => ({
      pointer: issue.path.map((part) => `/${String(part)}`).join(""),
      detail: issue.message,
    })),
  };
}

// One line of plans.jsonl. perPersonCost is the result of compute_cost for
// every member, zero included. toolCalls must equal the number of lines this
// request has in tool-log.jsonl.
export function planLineSchema(aliases: readonly string[]) {
  return z.object({
    requestId: idSchema,
    stops: stopsSchema(aliases),
    perPersonCost: z
      .record(z.string(), z.int().min(0))
      .refine(
        (costs) =>
          Object.keys(costs).length === aliases.length &&
          aliases.every((alias) => Object.hasOwn(costs, alias)),
        "must give a cost for every member and nobody else",
      ),
    toolCalls: z.int().min(0),
    seconds: z.number().min(0),
  });
}
export type PlanLine = z.output<ReturnType<typeof planLineSchema>>;
