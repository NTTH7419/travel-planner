// The body of POST /v2/plans/{planId}/save, read into the shared schedule
// shape the validator takes. Structure only: whether a place exists or is
// open is for validatePlan. See docs/contract/save-plan-v2.md, section 2.
//
// Prices and totals in the body are never read. Recipients are numeric user
// ids, and only participants of the plan's run.

import type { PlanStop } from "../planning/plan.schema.js";
import { invalid } from "../shared/problem-error.js";
import type { FieldError } from "../shared/problems.js";
import { aliasOf, type ParticipantBinding } from "../trips/trip.context.js";
import type { PlanV2, PlanV2Stop } from "./planning.model.js";

// A stop as Save keeps it, before prices are attached.
export type SaveStop = Omit<PlanV2Stop, "items"> & {
  readonly items: readonly Omit<PlanV2Stop["items"][number], "priceVnd">[];
};

export interface SaveRequest {
  readonly stops: readonly SaveStop[]; // input order, defaults filled in
  readonly planStops: readonly PlanStop[]; // the same, for the validator
}

const UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const OFFSET_MS = 7 * 60 * 60 * 1000; // Vietnam, no daylight saving
const DAY_MS = 24 * 60 * 60 * 1000;

export function readSaveRequest(
  body: unknown,
  participants: readonly ParticipantBinding[],
): SaveRequest {
  const list = isRecord(body) ? body.stops : undefined;
  if (!Array.isArray(list)) {
    throw invalid([{ pointer: "/stops", detail: "must be an array" }]);
  }
  const userIds = participants.map(({ userId }) => userId);
  const errors: FieldError[] = [];
  const stops = list.map((entry: unknown, index) =>
    readStop(entry, `/stops/${index}`, userIds, errors),
  );
  if (errors.length > 0) throw invalid(errors);

  const saved = stops as SaveStop[];
  return {
    stops: saved,
    planStops: saved.map((stop) => planStop(stop, participants)),
  };
}

// The revision the edit started from. A draft has one author, so it may be
// left out there; on a saved plan the server could not tell whose work the
// Save would replace.
export function readRevision(
  body: unknown,
  plan: Pick<PlanV2, "status" | "revision">,
): number {
  const revision = isRecord(body) ? body.revision : undefined;
  if (revision === undefined && plan.status === "draft") return plan.revision;
  if (Number.isSafeInteger(revision) && (revision as number) >= 0) {
    return revision as number;
  }
  const detail = "must be the revision this edit started from";
  throw invalid([{ pointer: "/revision", detail }]);
}

function readStop(
  entry: unknown,
  at: string,
  userIds: readonly number[],
  errors: FieldError[],
): SaveStop | undefined {
  if (!isRecord(entry)) {
    errors.push({ pointer: at, detail: "must be an object" });
    return undefined;
  }
  const { placeId, startsAt, endsAt, items } = entry;
  if (typeof placeId !== "string" || placeId === "") {
    errors.push({ pointer: `${at}/placeId`, detail: "must be a place ID" });
  }
  const start = instant(startsAt, `${at}/startsAt`, errors);
  const end = instant(endsAt, `${at}/endsAt`, errors);
  if (start !== undefined && end !== undefined) {
    const day = Math.floor((start + OFFSET_MS) / DAY_MS);
    const endDay = Math.floor((end + OFFSET_MS) / DAY_MS);
    const nextMidnight = (day + 1) * DAY_MS - OFFSET_MS;
    if (end <= start) {
      errors.push({
        pointer: `${at}/endsAt`,
        detail: "must be after startsAt",
      });
    } else if (endDay !== day && end !== nextMidnight) {
      errors.push({
        pointer: `${at}/endsAt`,
        detail: "must be on the local date of startsAt",
      });
    }
  }
  if (!Array.isArray(items)) {
    errors.push({ pointer: `${at}/items`, detail: "must be an array" });
    return undefined;
  }
  const lines = items.map((item: unknown, index) =>
    readLine(item, `${at}/items/${index}`, userIds, errors),
  );
  return {
    placeId: placeId as string,
    startsAt: startsAt as string,
    endsAt: endsAt as string,
    items: lines as SaveStop["items"],
  };
}

function readLine(
  item: unknown,
  at: string,
  userIds: readonly number[],
  errors: FieldError[],
) {
  if (!isRecord(item)) {
    errors.push({ pointer: at, detail: "must be an object" });
    return undefined;
  }
  const { itemId, qty = 1, forUserIds = userIds } = item;
  if (typeof itemId !== "string" || itemId === "") {
    errors.push({ pointer: `${at}/itemId`, detail: "must be an item ID" });
  }
  if (!Number.isSafeInteger(qty) || (qty as number) < 1) {
    errors.push({
      pointer: `${at}/qty`,
      detail: "must be a whole number, 1 or more",
    });
  }
  const recipients = Array.isArray(forUserIds) ? forUserIds : [];
  const known = recipients.every(
    (userId) => typeof userId === "number" && userIds.includes(userId),
  );
  if (
    !Array.isArray(forUserIds) ||
    recipients.length === 0 ||
    !known ||
    new Set(recipients).size !== recipients.length
  ) {
    errors.push({
      pointer: `${at}/forUserIds`,
      detail: "must name different participants of this trip",
    });
  }
  return {
    itemId: itemId as string,
    qty: qty as number,
    forUserIds: recipients as number[],
  };
}

// A real UTC instant with milliseconds, on a whole minute.
function instant(
  value: unknown,
  pointer: string,
  errors: FieldError[],
): number | undefined {
  const time =
    typeof value === "string" && UTC.test(value) ? Date.parse(value) : NaN;
  if (Number.isNaN(time) || new Date(time).toISOString() !== value) {
    errors.push({
      pointer,
      detail: "must be a UTC time such as 2026-12-15T02:30:00.000Z",
    });
    return undefined;
  }
  if (time % 60_000 !== 0) {
    errors.push({ pointer, detail: "must be a whole minute" });
    return undefined;
  }
  return time;
}

function planStop(
  stop: SaveStop,
  participants: readonly ParticipantBinding[],
): PlanStop {
  const start = Date.parse(stop.startsAt) + OFFSET_MS;
  const end = Date.parse(stop.endsAt) + OFFSET_MS;
  const date = new Date(start).toISOString().slice(0, 10);
  const endDate = new Date(end).toISOString().slice(0, 10);
  return {
    date,
    place: stop.placeId,
    start: new Date(start).toISOString().slice(11, 16),
    end: endDate === date ? new Date(end).toISOString().slice(11, 16) : "24:00",
    items: stop.items.map((line) => ({
      item: line.itemId,
      qty: line.qty,
      for: line.forUserIds.map((userId) => aliasOf(participants, userId)),
    })),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
