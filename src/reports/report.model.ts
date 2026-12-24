// A member's report of a problem with one stop of a saved plan. See
// docs/contract/schedules.md, section 4.

import { requireObject, shortText } from "../shared/input.js";
import { invalid } from "../shared/problem-error.js";
import type { FieldError } from "../shared/problems.js";

const REASONS = ["closed", "wrong-price", "too-far", "not-a-fit"] as const;
const MAX_NOTE = 500;

export type ReportReason = (typeof REASONS)[number];

export interface Report {
  readonly id: number;
  readonly planId: number;
  readonly planRevision: number;
  readonly stop: number; // index in the stops of that revision
  readonly placeId: string;
  readonly startsAt: string;
  readonly reason: ReportReason;
  readonly note: string | null; // free text: never in a log or an event
  readonly reporterId: number;
  readonly createdAt: string;
  readonly runId: number | null; // null for a plan made by hand
}

export type NewReport = Omit<Report, "id">;

export interface ReportRequest {
  readonly revision: number;
  readonly stop: number;
  readonly reason: ReportReason;
  readonly note: string | null;
}

export function readReport(body: unknown): ReportRequest {
  const { revision, stop, reason, note } = requireObject(body);
  const errors: FieldError[] = [];
  if (!isCount(revision)) {
    errors.push({
      pointer: "/revision",
      detail: "must be the revision of the plan you are looking at",
    });
  }
  if (!isCount(stop)) errors.push(unknownStop());
  if (!REASONS.includes(reason as ReportReason)) {
    errors.push({
      pointer: "/reason",
      detail: `must be one of ${REASONS.join(", ")}`,
    });
  }
  const text = note === undefined || note === null ? null : noteText(note);
  if (text === undefined) {
    errors.push({
      pointer: "/note",
      detail: `must be text of 1 to ${MAX_NOTE} characters`,
    });
  }
  if (errors.length > 0) throw invalid(errors);
  return {
    revision: revision as number,
    stop: stop as number,
    reason: reason as ReportReason,
    note: text ?? null,
  };
}

export function unknownStop(): FieldError {
  return { pointer: "/stop", detail: "must be the index of a stop, from 0" };
}

const noteText = (note: unknown) => shortText(note, MAX_NOTE);

function isCount(value: unknown): boolean {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}
