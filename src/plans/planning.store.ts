// Storage behind planning. Services depend on this interface; PostgreSQL and
// the in-memory test store implement it. Every method is one transaction.
//
// The store keeps state consistent. It does not decide who may see a resource:
// services check the owner and the group before they return anything.

import type { RunIdentity, TripContext } from "../trips/trip.context.js";
import type {
  PlanningRun,
  PlanV2,
  PlanV2Content,
  PlanWarning,
  Proposal,
  ProposalContent,
  RunCounters,
  Selection,
} from "./planning.model.js";

// The right to work on a run. It expires, so a crashed request cannot hold a
// run forever, and a late one cannot write over its successor.
export interface RunLease {
  readonly run: PlanningRun;
  readonly token: string;
  readonly expiresAt: string;
}

export interface RunEvent {
  readonly type: string;
  readonly activeMs: number;
  readonly payload: unknown; // no names, email addresses or secrets
}

export interface Page<T> {
  readonly items: readonly T[];
  readonly total: number;
}

export interface PlanningStore {
  // Undefined when this owner already has a working run for the trip.
  startRun(
    identity: RunIdentity,
    context: TripContext,
  ): Promise<RunLease | undefined>;

  // Moves a run from "proposed" to "building". Undefined unless its proposal
  // is confirmed and nobody else is building it.
  startBuild(runId: number): Promise<RunLease | undefined>;

  // The methods below return false or undefined when the lease is no longer
  // valid. The caller must then stop and discard its result.

  // Stores an event together with the counters, as it happens, so a crash
  // cannot give the run its used calls back. Counters never go down.
  record(
    lease: RunLease,
    counters: RunCounters,
    event: RunEvent,
  ): Promise<boolean>;
  completeProposal(
    lease: RunLease,
    counters: RunCounters,
    content: ProposalContent,
  ): Promise<Proposal | undefined>;
  // The plan is always created as a private draft.
  completeBuild(
    lease: RunLease,
    counters: RunCounters,
    content: PlanV2Content,
  ): Promise<PlanV2 | undefined>;
  interrupt(
    lease: RunLease,
    counters: RunCounters,
    warning: PlanWarning,
  ): Promise<boolean>;

  // Stores the choices and confirms, only from "proposed". Undefined when the
  // proposal was already confirmed; the service then compares the choices.
  confirmProposal(
    proposalId: number,
    choices: ReadonlyMap<string, Selection>,
  ): Promise<Proposal | undefined>;

  getRun(id: number): Promise<PlanningRun | undefined>;
  getProposal(id: number): Promise<Proposal | undefined>;
  getPlan(id: number): Promise<PlanV2 | undefined>;

  // Drafts and saved plans of one owner, by ascending id.
  listOwnPlans(
    ownerId: number,
    page: number,
    pageSize: number,
  ): Promise<Page<PlanV2>>;
  // Saved plans only. Neither the items nor the total may include a draft.
  listSavedGroupPlans(
    groupId: number,
    page: number,
    pageSize: number,
  ): Promise<Page<PlanV2>>;

  // Save v2 adds its own method with the Save task: it must commit the plan,
  // the snapshot and the idempotency record together.
}
