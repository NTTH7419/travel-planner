// Storage behind planning. Services depend on this interface; PostgreSQL and
// the in-memory test store implement it. Every method is one transaction.
//
// The store keeps state consistent. It does not decide who may see a resource:
// services check the owner and the group before they return anything.

import type { Page, PageRequest } from "../shared/input.js";
import type { RunIdentity, TripContext } from "../trips/trip.context.js";
import type {
  PlanningRun,
  PlanV2,
  PlanV2Content,
  PlanWarning,
  Proposal,
  RequestSnapshot,
  ProposalContent,
  RunCounters,
  RunOutcome,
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

// An event as it was kept. Prompts are left out: nothing that reads the run
// log back has a use for them.
export interface StoredEvent extends RunEvent {
  readonly runId: number;
  readonly at: string;
}

export type { Page, PageRequest };

// How long a request may work on a run before another may take it over: the
// agent's 90 seconds, plus room for storage and the network.
export const RUN_LEASE_MS = 120_000;

export interface PlanningStore {
  // Undefined when this owner already has a working run for the trip. A run
  // whose lease expired is not working: it is interrupted first.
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
  // Stores an event of a run nobody is working on, such as the validator at
  // Save. It needs no lease and never changes the run.
  note(runId: number, event: RunEvent): Promise<void>;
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

  // Runs the owner started at or after `since`, an ISO instant, for the
  // daily limit. Interrupted runs count too.
  countRunsSince(ownerId: number, since: string): Promise<number>;

  // How the runs started at or after `since` went, oldest first. A working
  // run whose lease expired reads as interrupted: its request crashed, and
  // nothing else marks it until its owner comes back.
  outcomesSince(since: string): Promise<RunOutcome[]>;
  // One run read the same way.
  outcomeOf(runId: number): Promise<RunOutcome | undefined>;
  // The events of one run, or of every run since an ISO instant, in the
  // order they happened within each run.
  eventsOf(runId: number): Promise<StoredEvent[]>;
  eventsSince(since: string): Promise<StoredEvent[]>;

  getRun(id: number): Promise<PlanningRun | undefined>;
  getProposal(id: number): Promise<Proposal | undefined>;
  getPlan(id: number): Promise<PlanV2 | undefined>;

  // Drafts and saved plans of one owner, by ascending id.
  listOwnPlans(ownerId: number, page: PageRequest): Promise<Page<PlanV2>>;
  // Saved plans only. Neither the items nor the total may include a draft.
  listSavedGroupPlans(
    groupId: number,
    page: PageRequest,
  ): Promise<Page<PlanV2>>;

  // Save v2: the plan becomes saved, or stays saved, with these stops and
  // costs, and its revision goes up by one. Undefined for an unknown plan.
  savePlan(
    planId: number,
    content: PlanV2Content,
    snapshot: RequestSnapshot,
  ): Promise<PlanV2 | undefined>;
}
