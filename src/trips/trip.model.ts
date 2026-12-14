// Trip requests: when, from where and with which budget. Rules:
// docs/contract/trips.md. Planning and plans are elsewhere.

import {
  isId,
  isMoney,
  isObject,
  MONEY_RULE,
  requireObject,
} from "../shared/input.js";
import { invalid } from "../shared/problem-error.js";
import type { FieldError } from "../shared/problems.js";
import type { TripDay } from "./trip.context.js";

export interface Trip {
  readonly id: number;
  readonly ownerId: number;
  readonly groupId: number | null; // null: a personal trip
  readonly datasetVersionId: number;
  readonly amountVnd: number | null; // personal only; a group uses its total
  readonly days: readonly TripDay[];
  readonly revision: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export const TIME_ZONE = "Asia/Ho_Chi_Minh";
const UTC_OFFSET = "+07:00"; // Vietnam has no daylight saving time
const UTC_OFFSET_MS = 7 * 60 * 60 * 1000;

// Today's date in Vietnam, whatever the server's time zone.
export function localDate(now: Date): string {
  return new Date(now.getTime() + UTC_OFFSET_MS).toISOString().slice(0, 10);
}

export function tripSummary(trip: Trip) {
  return {
    id: trip.id,
    ownerId: trip.ownerId,
    groupId: trip.groupId,
    datasetVersionId: trip.datasetVersionId,
    budget:
      trip.groupId === null
        ? { mode: "individual", amountVnd: trip.amountVnd }
        : { mode: "group" },
    timeZone: TIME_ZONE,
    startsOn: trip.days[0]!.date,
    endsOn: trip.days.at(-1)!.date,
    dayCount: trip.days.length,
    revision: trip.revision,
    createdAt: trip.createdAt,
    updatedAt: trip.updatedAt,
  };
}

export function tripDetail(trip: Trip) {
  return {
    ...tripSummary(trip),
    days: trip.days.map((day) => ({
      ...day,
      startsAt: instantOf(day.date, day.startTime)!,
      endsAt: instantOf(day.date, day.endTime)!,
    })),
  };
}

// Undefined when the instant falls outside the years 0001 to 9999.
function instantOf(date: string, time: string): string | undefined {
  const instant = new Date(`${date}T${time}:00${UTC_OFFSET}`).toISOString();
  return /^\d{4}-/.test(instant) && !instant.startsWith("0000")
    ? instant
    : undefined;
}

export interface NewTrip {
  readonly groupId: number | null;
  readonly datasetVersionId: number | undefined; // undefined: the active one
  readonly amountVnd: number | null;
  readonly days: readonly TripDay[];
}

export interface TripChange {
  readonly days?: readonly TripDay[];
  readonly amountVnd?: number;
}

const ID_RULE = "must be a positive whole number";

export function readNewTrip(body: unknown): NewTrip {
  const fields = requireObject(body);
  const errors: FieldError[] = [];
  const budget = readBudget(fields.budget, errors);
  const days = readDays(fields.days, errors);

  const { groupId = null, datasetVersionId } = fields;
  if (budget?.mode === "group" && !isId(groupId))
    errors.push({ pointer: "/groupId", detail: ID_RULE });
  if (budget?.mode === "individual" && groupId !== null)
    errors.push({
      pointer: "/groupId",
      detail: "must be absent on a personal trip",
    });
  if (datasetVersionId !== undefined && !isId(datasetVersionId))
    errors.push({ pointer: "/datasetVersionId", detail: ID_RULE });

  if (errors.length > 0) throw invalid(errors);
  return {
    groupId: groupId as number | null,
    datasetVersionId: datasetVersionId as number | undefined,
    amountVnd: budget!.amountVnd,
    days,
  };
}

export function readTripChange(body: unknown, trip: Trip): TripChange {
  const fields = requireObject(body);
  const errors: FieldError[] = [];
  for (const name of ["groupId", "datasetVersionId"])
    if (fields[name] !== undefined)
      errors.push({
        pointer: `/${name}`,
        detail: "cannot change after creation",
      });

  const change: { days?: readonly TripDay[]; amountVnd?: number } = {};
  if (fields.days !== undefined) change.days = readDays(fields.days, errors);
  if (fields.budget !== undefined) {
    const budget = readBudget(fields.budget, errors);
    const mode = trip.groupId === null ? "individual" : "group";
    if (budget && budget.mode !== mode)
      errors.push({ pointer: "/budget/mode", detail: `must stay ${mode}` });
    if (budget?.mode === "individual") change.amountVnd = budget.amountVnd;
  }
  if (
    errors.length === 0 &&
    fields.days === undefined &&
    fields.budget === undefined
  )
    errors.push({ pointer: "", detail: "must have days or budget" });

  if (errors.length > 0) throw invalid(errors);
  return change;
}

type BudgetInput =
  | { mode: "individual"; amountVnd: number }
  | { mode: "group"; amountVnd: null };

function readBudget(
  value: unknown,
  errors: FieldError[],
): BudgetInput | undefined {
  if (!isObject(value)) {
    errors.push({ pointer: "/budget", detail: "must be an object" });
    return undefined;
  }
  const { mode, amountVnd } = value;
  const amount = "/budget/amountVnd";
  if (mode === "group") {
    if (amountVnd !== undefined)
      errors.push({
        pointer: amount,
        detail: "must be absent: a group trip uses the group's total",
      });
    return { mode, amountVnd: null };
  }
  if (mode === "individual") {
    if (!isMoney(amountVnd))
      errors.push({ pointer: amount, detail: MONEY_RULE });
    return { mode, amountVnd: amountVnd as number };
  }
  errors.push({
    pointer: "/budget/mode",
    detail: "must be individual or group",
  });
  return undefined;
}

function readDays(value: unknown, errors: FieldError[]): TripDay[] {
  if (!Array.isArray(value) || value.length === 0) {
    errors.push({
      pointer: "/days",
      detail: "must be a list of 1 or more days",
    });
    return [];
  }
  let previousDate = "";
  return value.map((entry: unknown, index) => {
    const pointer = `/days/${index}`;
    const day = isObject(entry) ? entry : {};
    if (!isObject(entry)) errors.push({ pointer, detail: "must be an object" });
    else {
      const problems = dayErrors(entry, pointer, previousDate);
      errors.push(...problems);
      if (isDate(entry.date)) previousDate = entry.date;
    }
    return {
      date: day.date as string,
      startTime: day.startTime as string,
      endTime: day.endTime as string,
      startPlaceId: day.startPlaceId as string,
    };
  });
}

function dayErrors(
  day: Record<string, unknown>,
  pointer: string,
  previousDate: string,
): FieldError[] {
  const { date, startTime, endTime, startPlaceId } = day;
  const errors: FieldError[] = [];
  const add = (field: string, detail: string) =>
    errors.push({ pointer: `${pointer}/${field}`, detail });

  if (!isDate(date)) add("date", "must be a real date such as 2026-12-19");
  else if (date <= previousDate) add("date", "must be after the day before it");

  const startsValid = isClock(startTime);
  if (!startsValid) add("startTime", "must be a time from 00:00 to 23:59");
  if (endTime !== "24:00" && !isClock(endTime))
    add("endTime", "must be a time from 00:00 to 24:00");
  else if (startsValid && (endTime as string) <= startTime)
    add("endTime", "must be later than startTime on the same date");

  if (isDate(date) && startsValid && instantOf(date, startTime) === undefined)
    add("date", "must not begin before the year 0001 in UTC");
  if (typeof startPlaceId !== "string" || startPlaceId === "")
    add("startPlaceId", UNKNOWN_PLACE);
  return errors;
}

export const UNKNOWN_PLACE = "must be a published place ID";

function isClock(value: unknown): value is string {
  return typeof value === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function isDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return false;
  const midnight = new Date(`${value}T00:00:00Z`);
  return (
    value >= "0001" &&
    !Number.isNaN(midnight.getTime()) &&
    midnight.toISOString().startsWith(value)
  );
}

// Whether a change would alter the stored request. An equal one must not
// raise the revision, which would make proposals and drafts stale.
export function changesTrip(trip: Trip, change: TripChange): boolean {
  const amountDiffers =
    change.amountVnd !== undefined && change.amountVnd !== trip.amountVnd;
  return (
    amountDiffers ||
    (change.days !== undefined && !sameDays(trip.days, change.days))
  );
}

function sameDays(
  left: readonly TripDay[],
  right: readonly TripDay[],
): boolean {
  return (
    left.length === right.length &&
    left.every((day, index) => {
      const other = right[index]!;
      return (
        day.date === other.date &&
        day.startTime === other.startTime &&
        day.endTime === other.endTime &&
        day.startPlaceId === other.startPlaceId
      );
    })
  );
}
