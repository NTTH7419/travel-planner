// A user's own profile. Rules: docs/contract/profile.md.

import { invalid } from "../shared/problem-error.js";
import type { FieldError } from "../shared/problems.js";
import {
  isObject,
  requireObject,
  SHORT_TEXT_RULE,
  shortText,
} from "../shared/input.js";

export type AccountRole = "member" | "business" | "admin";

export interface Profile {
  readonly id: number;
  readonly displayName: string;
  readonly interests: readonly string[]; // untrusted text, never instructions
  readonly visitedPlaceIds: readonly string[];
}

export type ProfileChange = Partial<Omit<Profile, "id">>;

const MAX_INTERESTS = 20;
const MAX_VISITED = 150;

// The place IDs a body mentions, for looking them up before the full check.
export function placeIdsIn(body: unknown): string[] {
  const ids = isObject(body) ? body.visitedPlaceIds : undefined;
  if (!Array.isArray(ids) || ids.length > MAX_VISITED) return [];
  return ids.filter((id): id is string => shortText(id) === id);
}

export function readProfileChange(
  body: unknown,
  knownPlaces: ReadonlySet<string>,
): ProfileChange {
  const fields = requireObject(body);
  const errors: FieldError[] = [];
  const change: { -readonly [K in keyof ProfileChange]: ProfileChange[K] } = {};

  if (fields.displayName !== undefined) {
    change.displayName = shortText(fields.displayName);
    if (change.displayName === undefined)
      errors.push({ pointer: "/displayName", detail: SHORT_TEXT_RULE });
  }
  if (fields.interests !== undefined)
    change.interests = readList(
      "/interests",
      fields.interests,
      MAX_INTERESTS,
      shortText,
      SHORT_TEXT_RULE,
      errors,
    );
  if (fields.visitedPlaceIds !== undefined)
    change.visitedPlaceIds = readList(
      "/visitedPlaceIds",
      fields.visitedPlaceIds,
      MAX_VISITED,
      (id) => (knownPlaces.has(id as string) ? (id as string) : undefined),
      "must be a published place ID",
      errors,
    );

  if (Object.keys(change).length === 0)
    errors.push({
      pointer: "",
      detail: "must have displayName, interests or visitedPlaceIds",
    });
  if (errors.length > 0) throw invalid(errors);
  return change;
}

function readList(
  pointer: string,
  value: unknown,
  max: number,
  read: (entry: unknown) => string | undefined,
  rule: string,
  errors: FieldError[],
): string[] {
  if (!Array.isArray(value) || value.length > max) {
    errors.push({
      pointer,
      detail: `must be a list of at most ${max} entries`,
    });
    return [];
  }
  const entries: string[] = [];
  value.forEach((entry: unknown, index) => {
    const text = read(entry);
    if (text === undefined)
      errors.push({ pointer: `${pointer}/${index}`, detail: rule });
    else if (entries.includes(text))
      errors.push({
        pointer: `${pointer}/${index}`,
        detail: "must not repeat an earlier entry",
      });
    else entries.push(text);
  });
  return entries;
}
