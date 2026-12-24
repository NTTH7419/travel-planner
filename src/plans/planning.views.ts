// How runs, proposals and drafts are shown over HTTP, and how an agent's
// draft becomes a PlanV2. Pure. Responses carry numeric user ids, never run
// aliases; see docs/contract/planning.md, section 2.

import type { AgentDraft } from "../agent/agent.js";
import type { CatalogStore } from "../places/catalog.store.js";
import { invalid } from "../shared/problem-error.js";
import type { FieldError } from "../shared/problems.js";
import {
  aliasOf,
  userIdOf,
  type ParticipantBinding,
} from "../trips/trip.context.js";
import type {
  PlanningRun,
  PlanV2Content,
  Proposal,
  Selection,
} from "./planning.model.js";

export function runView(run: PlanningRun) {
  return {
    id: run.id,
    tripId: run.identity.tripId,
    status: run.status,
    toolCalls: run.counters.toolCalls,
    repairRounds: run.counters.repairRounds,
    seconds: Math.round(run.counters.activeMs / 100) / 10,
    proposalId: run.proposalId,
    planId: run.planId,
    warning: run.warning,
    createdAt: run.createdAt,
  };
}

export function proposalView(
  proposal: Proposal,
  participants: readonly ParticipantBinding[],
) {
  return {
    id: proposal.id,
    runId: proposal.runId,
    tripId: proposal.tripId,
    status: proposal.status,
    places: proposal.places.map((place) => ({
      placeId: place.placeId,
      selection: place.selection,
      scores: place.scores.map(({ alias, score, reason }) => ({
        userId: userIdOf(participants, alias),
        score,
        reason,
      })),
    })),
    dayFrame: proposal.dayFrame,
    warning: proposal.warning,
    createdAt: proposal.createdAt,
    confirmedAt: proposal.confirmedAt,
  };
}

// The agent's draft, in user ids and UTC, with each line's price read from
// the catalog. Money comes only from the agent's compute_cost result.
export function draftContent(
  draft: Pick<AgentDraft, "stops" | "cost" | "warning">,
  participants: readonly ParticipantBinding[],
  catalog: CatalogStore,
): PlanV2Content {
  const stops = draft.stops.map((stop) => ({
    placeId: stop.place,
    startsAt: utcOf(stop.date, stop.start),
    endsAt: utcOf(stop.date, stop.end),
    items: stop.items.map((line) => ({
      itemId: line.item,
      qty: line.qty,
      forUserIds: line.for.map((alias) => userIdOf(participants, alias)),
      priceVnd: catalog.priceOf(stop.place, line.item) ?? 0,
    })),
  }));
  const memberCosts = [...participants]
    .sort((left, right) => left.userId - right.userId)
    .map(({ userId }) => ({
      userId,
      costVnd: draft.cost.perPersonCost[aliasOf(participants, userId)] ?? 0,
    }));
  return {
    stops,
    memberCosts,
    totalVnd: draft.cost.totalVnd,
    warning: draft.warning,
  };
}

const UTC_OFFSET_MS = 7 * 60 * 60 * 1000; // Vietnam, no daylight saving

// A local date and HH:MM, where 24:00 is the next midnight, as UTC.
export function utcOf(date: string, time: string): string {
  const [hours, minutes] = time.split(":").map(Number) as [number, number];
  const midnight = Date.parse(`${date}T00:00:00.000Z`);
  const local = midnight + (hours * 60 + minutes) * 60_000;
  return new Date(local - UTC_OFFSET_MS).toISOString();
}

// The UTC instant a local date starts.
export function localMidnight(date: string): string {
  return utcOf(date, "00:00");
}

const SELECTIONS: readonly Selection[] = ["keep", "pin", "remove"];

// Confirmation 1: every proposed place exactly once, with a known selection,
// and at least one place kept for each day of the trip.
export function readChoices(
  body: unknown,
  proposal: Proposal,
  dayCount: number,
): Map<string, Selection> {
  const list =
    typeof body === "object" && body !== null && !Array.isArray(body)
      ? (body as Record<string, unknown>).choices
      : undefined;
  if (!Array.isArray(list)) {
    throw invalid([{ pointer: "/choices", detail: "must be an array" }]);
  }

  const proposed = new Set(proposal.places.map(({ placeId }) => placeId));
  const choices = new Map<string, Selection>();
  const errors: FieldError[] = [];
  list.forEach((entry: unknown, index) => {
    const at = `/choices/${index}`;
    const { placeId, selection } = (
      typeof entry === "object" && entry !== null ? entry : {}
    ) as Record<string, unknown>;
    if (typeof placeId !== "string" || !proposed.has(placeId)) {
      errors.push({ pointer: `${at}/placeId`, detail: "is not proposed" });
    } else if (choices.has(placeId)) {
      errors.push({ pointer: `${at}/placeId`, detail: "appears twice" });
    }
    if (!SELECTIONS.includes(selection as Selection)) {
      errors.push({
        pointer: `${at}/selection`,
        detail: "must be keep, pin or remove",
      });
    }
    if (
      typeof placeId === "string" &&
      SELECTIONS.includes(selection as Selection)
    ) {
      choices.set(placeId, selection as Selection);
    }
  });
  if (errors.length > 0) throw invalid(errors);

  if (choices.size !== proposed.size) {
    throw invalid([
      { pointer: "/choices", detail: "must list every proposed place" },
    ]);
  }
  const staying = [...choices.values()].filter((choice) => choice !== "remove");
  if (staying.length < dayCount) {
    throw invalid([
      {
        pointer: "/choices",
        detail: "must keep at least one place for each day",
      },
    ]);
  }
  return choices;
}

export function sameChoices(
  proposal: Proposal,
  choices: ReadonlyMap<string, Selection>,
): boolean {
  return proposal.places.every(
    ({ placeId, selection }) => choices.get(placeId) === selection,
  );
}
