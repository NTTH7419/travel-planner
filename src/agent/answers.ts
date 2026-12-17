// The two answers the agent asks the model for, and how they are checked.
// The model only judges: which places suit the members, and in what order to
// visit them. Times, dishes and money are worked out by code.
//
// Each schema is built for one run, so a place, a member or a date that is
// not part of the run is refused. z.object drops fields it does not know, so
// a price or a total the model adds never reaches the code.

import { z } from "zod";
import { localTimeSchema } from "../planning/plan.schema.js";
import { type DayHours, fitBlocks, type FrameBlock } from "./day-frame.js";

export const MIN_PROPOSED = 8;
export const MAX_PROPOSED = 12;
// Free text the model writes for people to read: a score's reason and a
// day block's activity. It never picks a place, moves money or reaches the
// validator, so text past its limit is cut, not refused: one long label
// once cost a whole answer of scores (dev request d04 in CI). The prompt
// states both limits.
export const MAX_REASON = 200;
export const MAX_ACTIVITY = 80;

// What a schema needs to know about the run.
export interface ScoringScope {
  readonly placeIds: readonly string[]; // the places search_places returned
  readonly aliases: readonly string[];
  readonly days: readonly DayHours[];
}

export interface OrderingScope {
  readonly keptPlaceIds: readonly string[]; // kept or pinned
  readonly pinnedPlaceIds: readonly string[];
  readonly dates: readonly string[];
}

// Answer 1: a score for each member on 8 to 12 places, best first, and a
// rough frame of each day, fitted to its hours. The frame is a suggestion,
// not a schedule.
export function scoringAnswerSchema(scope: ScoringScope) {
  const dates = scope.days.map(({ date }) => date);
  const score = z.object({
    alias: oneOf(scope.aliases, "is not a member of this run"),
    score: z.int().min(0).max(10),
    reason: freeText(MAX_REASON),
  });
  const place = z.object({
    placeId: oneOf(scope.placeIds, "is not one of the places found"),
    scores: z
      .array(score)
      .refine(
        (scores) => scoresEachMember(scores, scope.aliases),
        "must score every member exactly once",
      ),
  });
  const block = z
    .object({
      start: localTimeSchema,
      end: localTimeSchema,
      activity: freeText(MAX_ACTIVITY),
    })
    .refine(({ start, end }) => start < end, "must start before it ends");
  const day = z
    .object({
      date: oneOf(dates, "is not a date of this trip"),
      blocks: z.array(block).min(1),
    })
    .transform((frame) => fittedToHours(frame, scope.days))
    .refine(
      ({ blocks }) => blocks.length > 0,
      "must have a block inside the day's hours",
    );
  return z.object({
    places: z
      .array(place)
      .min(MIN_PROPOSED)
      .max(MAX_PROPOSED)
      .refine(namesEachPlaceOnce, "must not name a place twice"),
    dayFrame: z
      .array(day)
      .refine(
        (frames) => hasEachDate(frames, dates),
        "must have each date of the trip exactly once",
      ),
  });
}

export type ScoringAnswer = z.output<ReturnType<typeof scoringAnswerSchema>>;

// Answer 2: the kept places in visiting order, for each day. Every pinned
// place appears; a removed one cannot, because it is not in the scope. A
// kept place may be left out when the day is full.
export function orderingAnswerSchema(scope: OrderingScope) {
  const day = z.object({
    date: oneOf(scope.dates, "is not a date of this trip"),
    placeIds: z.array(oneOf(scope.keptPlaceIds, "is not a confirmed place")),
  });
  return z
    .object({
      days: z
        .array(day)
        .refine(
          (days) => hasEachDate(days, scope.dates),
          "must have each date of the trip exactly once",
        ),
    })
    .refine(
      ({ days }) => visitsEachPlaceOnce(days),
      "must not visit a place twice",
    )
    .refine(
      ({ days }) => visitsAll(days, scope.pinnedPlaceIds),
      "must visit every pinned place",
    );
}

export type OrderingAnswer = z.output<ReturnType<typeof orderingAnswerSchema>>;

export type ParsedAnswer<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: string };

// The model's raw text, checked. The error is short enough to send back to
// the model when it is asked again.
export function parseAnswer<Schema extends z.ZodType>(
  schema: Schema,
  text: string,
): ParsedAnswer<z.output<Schema>> {
  const json = jsonOf(text);
  if (json === undefined) {
    return { ok: false, error: "the answer is not valid JSON" };
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    return { ok: false, error: z.prettifyError(parsed.error) };
  }
  return { ok: true, value: parsed.data };
}

// Models often wrap JSON in a ```json fence; the fence is not part of it.
function jsonOf(text: string): unknown {
  const unfenced = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  try {
    return JSON.parse(unfenced) as unknown;
  } catch {
    return undefined;
  }
}

function oneOf(values: readonly string[], message: string) {
  return z.string().refine((value) => values.includes(value), message);
}

function scoresEachMember(
  scores: readonly { alias: string }[],
  aliases: readonly string[],
): boolean {
  const scored = scores.map(({ alias }) => alias);
  return sameValues(scored, aliases);
}

function namesEachPlaceOnce(places: readonly { placeId: string }[]): boolean {
  const named = places.map(({ placeId }) => placeId);
  return isDistinct(named);
}

function hasEachDate(
  days: readonly { date: string }[],
  dates: readonly string[],
): boolean {
  const given = days.map(({ date }) => date);
  return sameValues(given, dates);
}

// Blocks that stick out of the day's hours are cut or dropped; see
// day-frame.ts.
function fittedToHours(
  frame: { date: string; blocks: readonly FrameBlock[] },
  days: readonly DayHours[],
) {
  const hours = days.find(({ date }) => date === frame.date);
  if (!hours) return frame; // the date check reports it
  const blocks = fitBlocks(frame.blocks, hours);
  return { ...frame, blocks };
}

function visitsEachPlaceOnce(
  days: readonly { placeIds: readonly string[] }[],
): boolean {
  const visited = days.flatMap(({ placeIds }) => placeIds);
  return isDistinct(visited);
}

function visitsAll(
  days: readonly { placeIds: readonly string[] }[],
  required: readonly string[],
): boolean {
  const visited = days.flatMap(({ placeIds }) => placeIds);
  return required.every((placeId) => visited.includes(placeId));
}

function isDistinct(values: readonly string[]): boolean {
  return new Set(values).size === values.length;
}

function sameValues(
  values: readonly string[],
  expected: readonly string[],
): boolean {
  const covered = expected.every((value) => values.includes(value));
  return covered && values.length === expected.length && isDistinct(values);
}

// Text for people to read: never empty, and cut at the limit.
function freeText(max: number) {
  return z
    .string()
    .trim()
    .min(1)
    .transform((text) => cutTo(text, max));
}

function cutTo(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  return cut.trimEnd();
}
