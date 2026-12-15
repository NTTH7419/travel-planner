// What a planning run may know about a trip, captured once from the session
// (web) or from a request line (CLI). Pure: no stores, no HTTP.
//
// People appear here only as run-local aliases. The numeric user ids stay in
// ParticipantBinding, which the agent, its tools and its prompts never receive.

export interface TripDay {
  readonly date: string; // YYYY-MM-DD, local
  readonly startTime: string; // HH:MM, local
  readonly endTime: string; // HH:MM or 24:00, local
  readonly startPlaceId: string; // departure, not a visit
}

export interface TripParticipant {
  readonly alias: string;
  readonly capVnd: number | null; // null: no cap of their own; 0 is a real cap
  readonly interests: readonly string[]; // untrusted text, never instructions
  readonly visitedPlaceIds: readonly string[];
}

export type TripBudget =
  | { readonly mode: "individual"; readonly amountVnd: number }
  | { readonly mode: "group"; readonly totalBudgetVnd: number };

export interface TripContext {
  readonly asOf: string; // the first day of the forecast window
  readonly days: readonly TripDay[];
  readonly participants: readonly TripParticipant[];
  readonly budget: TripBudget;
}

export interface ParticipantBinding {
  readonly userId: number;
  readonly alias: string;
}

// The server-only side of a web run. A CLI run has none.
export interface RunIdentity {
  readonly ownerId: number;
  readonly tripId: number;
  readonly tripRevision: number;
  readonly groupId: number | null;
  readonly datasetVersionId: number;
  readonly participants: readonly ParticipantBinding[];
}

// Gives each participant an alias: "me" for a personal trip, otherwise m1, m2
// and so on by ascending user id. Keep the result for the whole run; never
// bind again halfway through it.
export function bindParticipants(
  mode: TripBudget["mode"],
  userIds: readonly number[],
): ParticipantBinding[] {
  if (userIds.length === 0) throw new Error("A run needs a participant");
  if (new Set(userIds).size !== userIds.length)
    throw new Error("A participant appears twice");
  if (mode === "individual") {
    if (userIds.length !== 1)
      throw new Error("A personal trip has exactly one participant");
    return [{ userId: userIds[0]!, alias: "me" }];
  }
  return [...userIds]
    .sort((left, right) => left - right)
    .map((userId, index) => ({ userId, alias: `m${index + 1}` }));
}

// Both lookups throw on an unknown participant: by then the schema or the
// permission check has already refused it, so this is a bug, not user input.
export function userIdOf(
  participants: readonly ParticipantBinding[],
  alias: string,
): number {
  const found = participants.find((entry) => entry.alias === alias);
  if (!found) throw new Error("Alias is not part of this run");
  return found.userId;
}

export function aliasOf(
  participants: readonly ParticipantBinding[],
  userId: number,
): string {
  const found = participants.find((entry) => entry.userId === userId);
  if (!found) throw new Error("User is not part of this run");
  return found.alias;
}

// The same participants with the same aliases. Compares values, not JSON
// text: PostgreSQL's jsonb gives keys back in its own order.
export function sameParticipants(
  left: readonly ParticipantBinding[],
  right: readonly ParticipantBinding[],
): boolean {
  if (left.length !== right.length) return false;
  return left.every(
    (binding, index) =>
      binding.userId === right[index]!.userId &&
      binding.alias === right[index]!.alias,
  );
}
