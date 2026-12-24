// Travel companions. Rules: docs/contract/companions.md.

import { requireObject, shortText } from "../shared/input.js";
import { invalid } from "../shared/problem-error.js";

export interface PersonName {
  readonly id: number;
  readonly displayName: string;
}

export interface Person extends PersonName {
  readonly interests: readonly string[]; // untrusted text, never instructions
}

export interface MatchScore {
  readonly score: number;
  readonly reason: string;
}

export interface KeptScore extends MatchScore {
  readonly interestsKey: string; // the interests it was made from
  readonly scoredAt: string;
}

export type Match =
  | ({ readonly status: "scored"; readonly scoredAt: string } & MatchScore)
  | { readonly status: "unscored" }
  | { readonly status: "no-interests" };

export interface Companion extends Person {
  readonly sharedInterests: readonly string[];
  readonly match: Match;
}

export interface CompanionReport {
  readonly id: number;
  readonly reporter: PersonName;
  readonly reported: PersonName;
  readonly reason: string;
  readonly createdAt: string;
}

const MAX_REPORT = 500;

export function readReport(body: unknown): string {
  const fields = requireObject(body);
  const reason = shortText(fields.reason, MAX_REPORT);
  if (reason !== undefined) return reason;
  const detail = `must be text of 1 to ${MAX_REPORT} characters`;
  throw invalid([{ pointer: "/reason", detail }]);
}

// A score serves both people, so the pair has one order whoever asks.
export function pairOf(oneId: number, otherId: number) {
  return { lowId: Math.min(oneId, otherId), highId: Math.max(oneId, otherId) };
}

// Changes when either list changes, so an old score is never shown for new
// interests.
export function interestsKeyOf(one: Person, other: Person): string {
  const [low, high] = one.id < other.id ? [one, other] : [other, one];
  return JSON.stringify([low.interests, high.interests]);
}

export function companionOf(
  me: Person,
  other: Person,
  kept: KeptScore | undefined,
): Companion {
  const sharedInterests = sharedBetween(me.interests, other.interests);
  const match = matchOf(me, other, kept);
  return { ...other, sharedInterests, match };
}

function sharedBetween(mine: readonly string[], theirs: readonly string[]) {
  const theirNames = theirs.map((interest) => interest.toLowerCase());
  return mine.filter((interest) => theirNames.includes(interest.toLowerCase()));
}

function matchOf(
  me: Person,
  other: Person,
  kept: KeptScore | undefined,
): Match {
  if (me.interests.length === 0 || other.interests.length === 0)
    return { status: "no-interests" };
  if (kept === undefined || kept.interestsKey !== interestsKeyOf(me, other))
    return { status: "unscored" };
  const { score, reason, scoredAt } = kept;
  return { status: "scored", score, reason, scoredAt };
}
