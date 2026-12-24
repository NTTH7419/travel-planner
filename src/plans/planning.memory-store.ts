// PlanningStore in memory, for createApp(), tests and local work. Each
// method finishes before it yields, so it behaves as one transaction.

import { randomUUID } from "node:crypto";
import { IdempotencyStore, type KeyLookup } from "../shared/idempotency.js";
import { pageOf, type Page, type PageRequest } from "../shared/input.js";
import type { RunIdentity, TripContext } from "../trips/trip.context.js";
import {
  storedEvent,
  type PlanEvent,
  type StoredPlanEvent,
} from "./plan-events.js";
import { draftPlan, emptyContent, savedPlan } from "./planning.model.js";
import type {
  PlanningRun,
  PlanV2,
  PlanV2Content,
  PlanWarning,
  Proposal,
  ProposalContent,
  RunCounters,
  RunOutcome,
  RunStatus,
  Selection,
} from "./planning.model.js";
import {
  RUN_LEASE_MS,
  type PlanningStore,
  type RunEvent,
  type RunLease,
  type SaveCommit,
  type SaveOutcome,
  type StoredEvent,
} from "./planning.store.js";

const NO_COUNTERS: RunCounters = { toolCalls: 0, repairRounds: 0, activeMs: 0 };
const WORKING: readonly RunStatus[] = ["proposing", "building"];
const LEASE_LOST: PlanWarning = {
  code: "interrupted",
  detail: "The run stopped before it finished.",
};

interface StoredLease {
  readonly token: string;
  readonly expiresAt: string;
}

interface StoredPlan {
  readonly plan: PlanV2;
  readonly groupId: number | null;
  readonly identity?: RunIdentity; // only on a plan made by hand
}

function withoutRequest(run: PlanningRun): RunOutcome {
  return {
    id: run.id,
    status: run.status,
    counters: run.counters,
    proposalId: run.proposalId,
    planId: run.planId,
    warning: run.warning,
    createdAt: run.createdAt,
  };
}

export class MemoryPlanningStore implements PlanningStore {
  private readonly runs = new Map<number, PlanningRun>();
  private readonly leases = new Map<number, StoredLease>();
  private readonly events = new Map<number, StoredEvent[]>();
  private readonly proposals = new Map<number, Proposal>();
  private readonly plans = new Map<number, StoredPlan>();
  private readonly planEvents: StoredPlanEvent[] = [];
  private readonly savedKeys = new IdempotencyStore<PlanV2>();

  constructor(private readonly now: () => Date = () => new Date()) {}

  async startRun(
    identity: RunIdentity,
    context: TripContext,
  ): Promise<RunLease | undefined> {
    for (const run of this.runs.values()) {
      const same =
        run.identity.ownerId === identity.ownerId &&
        run.identity.tripId === identity.tripId;
      if (!same || !WORKING.includes(run.status)) continue;
      if (this.leaseIsLive(run.id)) return undefined;
      this.update(run.id, { status: "interrupted", warning: LEASE_LOST });
      this.leases.delete(run.id);
    }

    const run: PlanningRun = {
      id: this.runs.size + 1,
      identity,
      context,
      status: "proposing",
      counters: NO_COUNTERS,
      proposalId: null,
      planId: null,
      warning: null,
      createdAt: this.now().toISOString(),
    };
    this.runs.set(run.id, run);
    this.events.set(run.id, []);
    return this.lease(run);
  }

  async startBuild(runId: number): Promise<RunLease | undefined> {
    const run = this.runs.get(runId);
    if (!run || run.proposalId === null) return undefined;
    if (this.proposals.get(run.proposalId)?.status !== "confirmed") {
      return undefined;
    }
    const takeOver = run.status === "building" && !this.leaseIsLive(runId);
    if (run.status !== "proposed" && !takeOver) return undefined;
    return this.lease(this.update(runId, { status: "building" }));
  }

  async record(
    lease: RunLease,
    counters: RunCounters,
    event: RunEvent,
  ): Promise<boolean> {
    if (!this.holds(lease)) return false;
    this.raise(lease.run.id, counters);
    await this.note(lease.run.id, event);
    return true;
  }

  async note(runId: number, event: RunEvent): Promise<void> {
    const at = this.now().toISOString();
    this.events.get(runId)?.push(withoutPrompt({ ...event, runId, at }));
  }

  async completeProposal(
    lease: RunLease,
    counters: RunCounters,
    content: ProposalContent,
  ): Promise<Proposal | undefined> {
    if (!this.holds(lease, "proposing")) return undefined;
    const { identity } = lease.run;
    const proposal: Proposal = {
      ...content,
      id: this.proposals.size + 1,
      runId: lease.run.id,
      tripId: identity.tripId,
      tripRevision: identity.tripRevision,
      ownerId: identity.ownerId,
      status: "proposed",
      createdAt: this.now().toISOString(),
      confirmedAt: null,
    };
    this.proposals.set(proposal.id, proposal);
    this.raise(lease.run.id, counters);
    this.update(lease.run.id, {
      status: "proposed",
      proposalId: proposal.id,
      warning: content.warning,
    });
    this.leases.delete(lease.run.id);
    return proposal;
  }

  async completeBuild(
    lease: RunLease,
    counters: RunCounters,
    content: PlanV2Content,
  ): Promise<PlanV2 | undefined> {
    if (!this.holds(lease, "building")) return undefined;
    const { identity, proposalId } = lease.run;
    if (proposalId === null) return undefined;
    const id = this.plans.size + 1;
    const plan = draftPlan(id, identity, proposalId, content);
    this.plans.set(plan.id, { plan, groupId: identity.groupId });
    this.raise(lease.run.id, counters);
    this.update(lease.run.id, {
      status: "finished",
      planId: plan.id,
      warning: content.warning,
    });
    this.leases.delete(lease.run.id);
    return plan;
  }

  async interrupt(
    lease: RunLease,
    counters: RunCounters,
    warning: PlanWarning,
  ): Promise<boolean> {
    if (!this.holds(lease)) return false;
    this.raise(lease.run.id, counters);
    this.update(lease.run.id, { status: "interrupted", warning });
    this.leases.delete(lease.run.id);
    return true;
  }

  async confirmProposal(
    proposalId: number,
    choices: ReadonlyMap<string, Selection>,
  ): Promise<Proposal | undefined> {
    const proposal = this.proposals.get(proposalId);
    if (proposal?.status !== "proposed") return undefined;
    const confirmed: Proposal = {
      ...proposal,
      places: proposal.places.map((place) => ({
        ...place,
        selection: choices.get(place.placeId) ?? place.selection,
      })),
      status: "confirmed",
      confirmedAt: this.now().toISOString(),
    };
    this.proposals.set(proposalId, confirmed);
    return confirmed;
  }

  async createManualPlan(identity: RunIdentity): Promise<PlanV2> {
    const id = this.plans.size + 1;
    const plan = draftPlan(id, identity, null, emptyContent(identity));
    this.plans.set(id, { plan, groupId: identity.groupId, identity });
    return plan;
  }

  async manualIdentityOf(planId: number): Promise<RunIdentity | undefined> {
    return this.plans.get(planId)?.identity;
  }

  async savePlan(commit: SaveCommit): Promise<SaveOutcome> {
    const { planId, userId, key, fingerprint } = commit;
    const stored = this.plans.get(planId);
    if (!stored) return { kind: "missing" };
    const found = this.savedKeys.lookup(userId, key, fingerprint);
    if (found.kind === "replay") {
      return { kind: "replayed", plan: found.response };
    }
    if (found.kind === "reused") return { kind: "key-reused" };
    if (stored.plan.revision !== commit.expectedRevision) {
      return { kind: "conflict" };
    }
    const { content, snapshot } = commit;
    const at = this.now().toISOString();
    const plan = savedPlan(stored.plan, content, snapshot, userId, at);
    this.savedKeys.remember(userId, key, fingerprint, plan);
    this.plans.set(planId, { ...stored, plan });
    return { kind: "saved", plan };
  }

  async findSave(
    userId: number,
    key: string,
    fingerprint: string,
  ): Promise<KeyLookup<PlanV2>> {
    return this.savedKeys.lookup(userId, key, fingerprint);
  }

  async notePlan(event: PlanEvent): Promise<void> {
    this.planEvents.push(storedEvent(event, this.now().toISOString()));
  }

  async planEventsOf(
    planId: number,
    runId: number | null,
  ): Promise<StoredPlanEvent[]> {
    return this.planEvents.filter(
      (event) =>
        event.planId === planId || (runId !== null && event.runId === runId),
    );
  }

  async countRunsSince(ownerId: number, since: string): Promise<number> {
    const from = Date.parse(since);
    return [...this.runs.values()].filter(
      (run) =>
        run.identity.ownerId === ownerId && Date.parse(run.createdAt) >= from,
    ).length;
  }

  async outcomesSince(since: string): Promise<RunOutcome[]> {
    const from = Date.parse(since);
    const recent = [...this.runs.values()].filter(
      (run) => Date.parse(run.createdAt) >= from,
    );
    return recent.map((run) => this.outcome(run));
  }

  async outcomeOf(runId: number): Promise<RunOutcome | undefined> {
    const run = this.runs.get(runId);
    return run && this.outcome(run);
  }

  async eventsOf(runId: number): Promise<StoredEvent[]> {
    return [...(this.events.get(runId) ?? [])];
  }

  async eventsSince(since: string): Promise<StoredEvent[]> {
    const from = Date.parse(since);
    const events = [...this.events.values()].flat();
    return events.filter(({ at }) => Date.parse(at) >= from);
  }

  async getRun(id: number): Promise<PlanningRun | undefined> {
    return this.runs.get(id);
  }

  async getProposal(id: number): Promise<Proposal | undefined> {
    return this.proposals.get(id);
  }

  async getPlan(id: number): Promise<PlanV2 | undefined> {
    return this.plans.get(id)?.plan;
  }

  async listOwnPlans(
    ownerId: number,
    page: PageRequest,
  ): Promise<Page<PlanV2>> {
    return this.listPlans((entry) => entry.plan.ownerId === ownerId, page);
  }

  async listSavedGroupPlans(
    groupId: number,
    page: PageRequest,
  ): Promise<Page<PlanV2>> {
    return this.listPlans(
      (entry) => entry.groupId === groupId && entry.plan.status === "saved",
      page,
    );
  }

  private listPlans(
    keep: (entry: StoredPlan) => boolean,
    page: PageRequest,
  ): Page<PlanV2> {
    const plans = [...this.plans.values()]
      .filter(keep)
      .map(({ plan }) => plan)
      .sort((left, right) => left.id - right.id);
    return pageOf(plans, page);
  }

  private lease(run: PlanningRun): RunLease {
    const expiresAt = new Date(
      this.now().getTime() + RUN_LEASE_MS,
    ).toISOString();
    const stored = { token: randomUUID(), expiresAt };
    this.leases.set(run.id, stored);
    return { run, ...stored };
  }

  private outcome(run: PlanningRun): RunOutcome {
    const outcome = withoutRequest(run);
    const dead = WORKING.includes(run.status) && !this.leaseIsLive(run.id);
    if (!dead) return outcome;
    return { ...outcome, status: "interrupted", warning: LEASE_LOST };
  }

  private leaseIsLive(runId: number): boolean {
    const lease = this.leases.get(runId);
    return lease !== undefined && Date.parse(lease.expiresAt) > +this.now();
  }

  // The caller's lease is the run's current one, unexpired, and the run is
  // still in a working phase (the given one, when named).
  private holds(lease: RunLease, phase?: RunStatus): boolean {
    const run = this.runs.get(lease.run.id);
    if (!run || !WORKING.includes(run.status)) return false;
    if (phase !== undefined && run.status !== phase) return false;
    return (
      this.leases.get(run.id)?.token === lease.token && this.leaseIsLive(run.id)
    );
  }

  private raise(runId: number, counters: RunCounters): void {
    const { counters: old } = this.runs.get(runId)!;
    this.update(runId, {
      counters: {
        toolCalls: Math.max(old.toolCalls, counters.toolCalls),
        repairRounds: Math.max(old.repairRounds, counters.repairRounds),
        activeMs: Math.max(old.activeMs, counters.activeMs),
      },
    });
  }

  private update(runId: number, change: Partial<PlanningRun>): PlanningRun {
    const run = { ...this.runs.get(runId)!, ...change };
    this.runs.set(runId, run);
    return run;
  }
}

// What PostgreSQL leaves out of the read, so both stores answer the same.
function withoutPrompt(event: StoredEvent): StoredEvent {
  const payload = { ...(event.payload as Record<string, unknown>) };
  delete payload.userPrompt;
  delete payload.result;
  return { ...event, payload };
}
