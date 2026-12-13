// What validate_plan reports, and one builder per violation so every rule
// (and compute_cost) words and points at a fault the same way.
// Codes and pointers: docs/contract/eval.md, section 5.

import type { FieldError } from "../shared/problems.js";
import type { PlanStop } from "./plan.schema.js";

export type ViolationCode =
  | "unknown-place"
  | "place-not-candidate"
  | "unknown-item"
  | "no-item"
  | "outside-request"
  | "closed"
  | "travel-time"
  | "rain"
  | "over-member-cap"
  | "over-group-total"
  | "empty-day";

export interface Violation extends FieldError {
  code: ViolationCode;
  alias?: string; // Save turns it into a numeric userId
  date?: string;
}

export const unknownPlace = (i: number, place: string): Violation => ({
  pointer: `/stops/${i}`,
  code: "unknown-place",
  detail: `There is no place ${place}.`,
});

export const placeNotCandidate = (i: number, place: string): Violation => ({
  pointer: `/stops/${i}`,
  code: "place-not-candidate",
  detail: `${place} has no known opening hours, ticket price or menu.`,
});

export const unknownItem = (
  i: number,
  j: number,
  place: string,
  item: string,
): Violation => ({
  pointer: `/stops/${i}/items/${j}`,
  code: "unknown-item",
  detail: `${place} has no menu item ${item}.`,
});

export const noItem = (i: number, place: string, alias: string): Violation => ({
  pointer: `/stops/${i}`,
  code: "no-item",
  alias,
  detail: `${alias} chooses nothing at ${place}.`,
});

export const outsideRequest = (i: number, reason: string): Violation => ({
  pointer: `/stops/${i}`,
  code: "outside-request",
  detail: `The stop is outside the request: ${reason}.`,
});

export const emptyDay = (date: string): Violation => ({
  pointer: "/stops",
  code: "empty-day",
  date,
  detail: `There is no stop on ${date}.`,
});

export const closed = (
  i: number,
  place: string,
  { date, start, end }: Pick<PlanStop, "date" | "start" | "end">,
): Violation => ({
  pointer: `/stops/${i}`,
  code: "closed",
  detail: `${place} is not open for the whole stop, ${date} ${start}-${end}.`,
});

export const travelTime = (i: number, reason: string): Violation => ({
  pointer: `/stops/${i}`,
  code: "travel-time",
  detail: `There is not enough time to get here: ${reason}.`,
});

export const overMemberCap = (
  alias: string,
  spentVnd: bigint,
  limit: string,
): Violation => ({
  pointer: "",
  code: "over-member-cap",
  alias,
  detail: `${alias} spends ${spentVnd} VND, over ${limit}.`,
});

export const overGroupTotal = (
  spentVnd: bigint,
  totalVnd: bigint,
): Violation => ({
  pointer: "",
  code: "over-group-total",
  detail: `The group spends ${spentVnd} VND, over its total of ${totalVnd} VND.`,
});

export const rain = (
  i: number,
  place: string,
  wetHours: readonly number[],
): Violation => {
  const listed = wetHours.map((hour) => `${hour}:00`).join(", ");
  return {
    pointer: `/stops/${i}`,
    code: "rain",
    detail: `${place} is outdoors and the chance of rain is above 60%: ${listed}.`,
  };
};
