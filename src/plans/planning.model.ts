// The private side of planning: runs, proposals and PA#3 plans. See
// docs/contract/planning.md and docs/contract/save-plan-v2.md. Pure types.
// The PA#2 Plan in plan.model.ts stays as it is for Save v1.

import type { RunIdentity, TripContext } from "../trips/trip.context.js";

export type WarningCode =
  "repair-limit" | "tool-limit" | "time-limit" | "interrupted";

export interface PlanWarning {
  readonly code: WarningCode;
  readonly detail: string;
}

// How a run ends when the caller has used up the day's runs. It did no work,
// so the SLO and the dashboard leave it out.
export const QUOTA_REACHED: PlanWarning = {
  code: "interrupted",
  detail: "The daily limit of runs was reached.",
};

// Carried over from proposing to building, and never reset by a retry.
export interface RunCounters {
  readonly toolCalls: number;
  readonly repairRounds: number;
  readonly activeMs: number; // without the time spent waiting for the user
}

export type RunStatus =
  "proposing" | "proposed" | "building" | "finished" | "interrupted";

export interface PlanningRun {
  readonly id: number;
  readonly identity: RunIdentity; // server only, never sent to the model
  readonly context: TripContext;
  readonly status: RunStatus;
  readonly counters: RunCounters;
  readonly proposalId: number | null;
  readonly planId: number | null;
  readonly warning: PlanWarning | null;
  readonly createdAt: string;
}

// How a run went, without the request behind it: enough to count and time it.
export type RunOutcome = Omit<PlanningRun, "identity" | "context">;

export type Selection = "keep" | "pin" | "remove";

export interface ProposedPlace {
  readonly placeId: string;
  readonly selection: Selection;
  readonly scores: readonly {
    readonly alias: string;
    readonly score: number; // 0 to 10
    readonly reason: string;
  }[];
}

export interface DayFrame {
  readonly date: string;
  readonly blocks: readonly {
    readonly start: string;
    readonly end: string;
    readonly activity: string;
  }[];
}

// What the agent produces, before it is stored.
export interface ProposalContent {
  readonly places: readonly ProposedPlace[];
  readonly dayFrame: readonly DayFrame[];
  readonly warning: PlanWarning | null;
}

export interface Proposal extends ProposalContent {
  readonly id: number;
  readonly runId: number;
  readonly tripId: number;
  readonly tripRevision: number;
  readonly ownerId: number;
  readonly status: "proposed" | "confirmed";
  readonly createdAt: string;
  readonly confirmedAt: string | null;
}

export interface PlanV2Stop {
  readonly placeId: string;
  readonly startsAt: string; // UTC
  readonly endsAt: string; // UTC
  readonly items: readonly {
    readonly itemId: string;
    readonly qty: number; // per recipient
    readonly forUserIds: readonly number[];
    readonly priceVnd: number; // per unit, from the catalog
  }[];
}

export interface PlanV2Content {
  readonly stops: readonly PlanV2Stop[];
  // Both come from compute_cost, never from the model or the client.
  readonly memberCosts: readonly {
    readonly userId: number;
    readonly costVnd: number;
  }[];
  readonly totalVnd: number;
  readonly warning: PlanWarning | null;
}

export interface RequestSnapshot {
  readonly asOf: string;
  readonly tripRevision: number;
  readonly datasetVersionId: number;
  readonly days: TripContext["days"];
  readonly budget:
    | { readonly mode: "individual"; readonly amountVnd: number }
    | {
        readonly mode: "group";
        readonly totalBudgetVnd: number;
        readonly members: readonly {
          readonly userId: number;
          readonly capVnd: number | null;
        }[];
      };
}

export interface PlanV2 extends PlanV2Content {
  readonly id: number;
  readonly tripId: number;
  readonly ownerId: number;
  readonly datasetVersionId: number;
  readonly mode: "agent" | "manual";
  readonly proposalId: number | null; // null exactly on a manual plan
  readonly tripRevision: number;
  readonly status: "draft" | "saved";
  readonly revision: number;
  readonly savedAt: string | null; // null on a draft
  readonly updatedBy: number | null; // who saved last; null on a draft
  readonly requestSnapshot: RequestSnapshot | null; // null on a draft
}

// A new plan as a private draft, whichever mode made it.
export function draftPlan(
  id: number,
  identity: RunIdentity,
  proposalId: number | null,
  content: PlanV2Content,
): PlanV2 {
  return {
    ...content,
    id,
    tripId: identity.tripId,
    ownerId: identity.ownerId,
    datasetVersionId: identity.datasetVersionId,
    mode: proposalId === null ? "manual" : "agent",
    proposalId,
    tripRevision: identity.tripRevision,
    status: "draft",
    revision: 0,
    savedAt: null,
    updatedBy: null,
    requestSnapshot: null,
  };
}

// What a manual plan starts with: nothing to visit and nothing to pay.
export function emptyContent({ participants }: RunIdentity): PlanV2Content {
  const userIds = participants.map(({ userId }) => userId);
  return {
    stops: [],
    memberCosts: userIds
      .sort((left, right) => left - right)
      .map((userId) => ({ userId, costVnd: 0 })),
    totalVnd: 0,
    warning: null,
  };
}

export function savedPlan(
  old: PlanV2,
  content: PlanV2Content,
  snapshot: RequestSnapshot,
  userId: number,
  savedAt: string,
): PlanV2 {
  return {
    ...old,
    ...content,
    tripRevision: snapshot.tripRevision,
    status: "saved",
    revision: old.revision + 1,
    savedAt,
    updatedBy: userId,
    requestSnapshot: snapshot,
  };
}
