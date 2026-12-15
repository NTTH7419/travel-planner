// One line of a requests file, checked and turned into the TripContext the
// agent runs on. See section 2 of docs/contract/eval.md. Member ids are kept
// exactly as written: they are this run's aliases, never accounts.

import { z } from "zod";
import {
  localDateSchema,
  localTimeSchema,
} from "../../planning/plan.schema.js";
import type { TripContext } from "../../trips/trip.context.js";

const vnd = z.int().min(0).max(Number.MAX_SAFE_INTEGER);
const memberId = z.string().min(1, "must not be empty");

const individualBudget = z.object({
  kind: z.literal("individual"),
  amount: vnd,
});

const groupBudget = z.object({
  kind: z.literal("group"),
  total: vnd,
  members: z
    .array(z.object({ id: memberId, cap: vnd.nullable().optional() }))
    .min(1)
    .refine(hasDistinctIds, "must not name a member twice"),
});

// Extra fields are dropped: they never override the trusted context.
const requestLineSchema = z
  .object({
    id: z.string().min(1, "must not be empty"),
    asOf: localDateSchema,
    dates: z
      .array(localDateSchema)
      .min(1)
      .refine(isDistinct, "must not repeat a date"),
    hours: z
      .object({ from: localTimeSchema, to: localTimeSchema })
      .refine(({ from, to }) => from < to, "from must be before to")
      .refine(({ from }) => from !== "24:00", "from must be before 24:00"),
    startingPoint: z.string().min(1, "must not be empty"),
    budget: z.discriminatedUnion("kind", [individualBudget, groupBudget]),
    interests: z.record(z.string(), z.array(z.string())),
  })
  .refine(
    ({ asOf, dates }) => dates.every((date) => date >= asOf),
    "every date must be on or after asOf",
  )
  .refine(hasInterestsForEveryMember, "interests must name every member");

export type RequestLine = z.output<typeof requestLineSchema>;

export type ParsedRequest =
  | { readonly ok: true; readonly request: RequestLine }
  | { readonly ok: false; readonly error: string };

export function parseRequestLine(text: string): ParsedRequest {
  let json: unknown;
  try {
    json = JSON.parse(text) as unknown;
  } catch {
    return { ok: false, error: "the line is not valid JSON" };
  }
  const parsed = requestLineSchema.safeParse(json);
  if (!parsed.success) {
    return { ok: false, error: z.prettifyError(parsed.error) };
  }
  return { ok: true, request: parsed.data };
}

// The common window and departure become one TripDay for each date.
export function contextOf(request: RequestLine): TripContext {
  const days = request.dates.map((date) => ({
    date,
    startTime: request.hours.from,
    endTime: request.hours.to,
    startPlaceId: request.startingPoint,
  }));
  const participants = membersOf(request).map(({ id, cap }) => ({
    alias: id,
    capVnd: cap,
    interests: request.interests[id] ?? [],
    visitedPlaceIds: [],
  }));
  const budget = budgetOf(request);
  return { asOf: request.asOf, days, participants, budget };
}

// Individual mode has exactly the participant "me". The amount binds them
// through the budget, so they have no cap of their own.
function membersOf(request: RequestLine) {
  const { budget } = request;
  if (budget.kind === "individual") {
    return [{ id: "me", cap: null }];
  }
  return budget.members.map(({ id, cap }) => ({ id, cap: cap ?? null }));
}

function budgetOf(request: RequestLine): TripContext["budget"] {
  const { budget } = request;
  if (budget.kind === "individual") {
    return { mode: "individual", amountVnd: budget.amount };
  }
  return { mode: "group", totalBudgetVnd: budget.total };
}

function isDistinct(values: readonly string[]): boolean {
  return new Set(values).size === values.length;
}

function hasDistinctIds(members: readonly { id: string }[]): boolean {
  const ids = members.map(({ id }) => id);
  return isDistinct(ids);
}

function hasInterestsForEveryMember(request: {
  budget: { kind: string; members?: readonly { id: string }[] };
  interests: Record<string, unknown>;
}): boolean {
  const members = request.budget.members ?? [{ id: "me" }];
  return members.every(({ id }) => Object.hasOwn(request.interests, id));
}
