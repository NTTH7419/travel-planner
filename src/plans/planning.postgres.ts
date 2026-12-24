// PlanningStore on PostgreSQL, for the deployment. Each method is one
// transaction; a run's row is locked while its lease is checked or moved.
// The behaviour is the in-memory store's: both pass the same suite.

import { randomUUID } from "node:crypto";
import type { Database, SqlSession } from "../database/database.js";
import type { KeyLookup } from "../shared/idempotency.js";
import { pageOffset, type Page, type PageRequest } from "../shared/input.js";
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

interface RunRow {
  id: number;
  body: Omit<PlanningRun, "id">;
  lease_token: string | null;
  lease_expires_at: Date | string | null;
}

interface EventRow {
  run_id: number;
  recorded_at: Date | string;
  event: RunEvent;
}

interface PlanEventRow {
  plan_id: number | null;
  run_id: number | null;
  recorded_at: Date | string;
  event: Pick<PlanEvent, "type" | "payload">;
}

interface StoredRun {
  readonly run: PlanningRun;
  readonly token: string | null;
  readonly expiresAt: number | null;
}

// Without the request behind the run, which is most of its size.
const SELECT_OUTCOMES = `SELECT id, body - 'identity' - 'context' AS body,
  lease_token, lease_expires_at FROM travel_planner.planning_runs`;

export class PostgresPlanningStore implements PlanningStore {
  constructor(
    private readonly db: Database,
    private readonly now: () => Date = () => new Date(),
  ) {}

  startRun(
    identity: RunIdentity,
    context: TripContext,
  ): Promise<RunLease | undefined> {
    return this.db.transaction(async (db) => {
      // One owner starts one run at a time.
      await db.query("SELECT pg_advisory_xact_lock(73032, $1)", [
        identity.ownerId,
      ]);
      const { rows } = await db.query<RunRow>(
        `SELECT id, body, lease_token, lease_expires_at FROM travel_planner.planning_runs
         WHERE owner_id = $1 AND trip_id = $2 AND status IN ('proposing', 'building')
         FOR UPDATE`,
        [identity.ownerId, identity.tripId],
      );
      for (const row of rows) {
        const stored = storedOf(row);
        if (this.isLive(stored)) return undefined;
        await this.write(db, {
          ...stored.run,
          status: "interrupted",
          warning: LEASE_LOST,
        });
      }
      const createdAt = this.now().toISOString();
      const inserted = await db.query<{ id: number }>(
        `INSERT INTO travel_planner.planning_runs (owner_id, trip_id, status, created_at, body)
         VALUES ($1, $2, 'proposing', $3, '{}') RETURNING id`,
        [identity.ownerId, identity.tripId, createdAt],
      );
      const run: PlanningRun = {
        id: inserted.rows[0]!.id,
        identity,
        context,
        status: "proposing",
        counters: NO_COUNTERS,
        proposalId: null,
        planId: null,
        warning: null,
        createdAt,
      };
      return this.write(db, run, this.newLease());
    });
  }

  startBuild(runId: number): Promise<RunLease | undefined> {
    return this.db.transaction(async (db) => {
      const stored = await this.load(db, runId, true);
      if (!stored || stored.run.proposalId === null) return undefined;
      const proposal = await this.loadProposal(db, stored.run.proposalId);
      if (proposal?.status !== "confirmed") return undefined;
      const { status } = stored.run;
      const takeOver = status === "building" && !this.isLive(stored);
      if (status !== "proposed" && !takeOver) return undefined;
      return this.write(
        db,
        { ...stored.run, status: "building" },
        this.newLease(),
      );
    });
  }

  record(
    lease: RunLease,
    counters: RunCounters,
    event: RunEvent,
  ): Promise<boolean> {
    return this.db.transaction(async (db) => {
      const stored = await this.held(db, lease);
      if (!stored) return false;
      await this.write(db, raised(stored.run, counters), keep(stored));
      await this.insertEvent(db, lease.run.id, event);
      return true;
    });
  }

  note(runId: number, event: RunEvent): Promise<void> {
    return this.db.use((db) => this.insertEvent(db, runId, event));
  }

  private async insertEvent(db: SqlSession, runId: number, event: RunEvent) {
    await db.query(
      `INSERT INTO travel_planner.planning_run_events (run_id, recorded_at, event)
       VALUES ($1, $2, $3)`,
      [runId, this.now().toISOString(), JSON.stringify(event)],
    );
  }

  completeProposal(
    lease: RunLease,
    counters: RunCounters,
    content: ProposalContent,
  ): Promise<Proposal | undefined> {
    return this.db.transaction(async (db) => {
      const stored = await this.held(db, lease, "proposing");
      if (!stored) return undefined;
      const { identity } = stored.run;
      const inserted = await db.query<{ id: number }>(
        `INSERT INTO travel_planner.planning_proposals (run_id, status, body)
         VALUES ($1, 'proposed', '{}') RETURNING id`,
        [stored.run.id],
      );
      const proposal: Proposal = {
        ...content,
        id: inserted.rows[0]!.id,
        runId: stored.run.id,
        tripId: identity.tripId,
        tripRevision: identity.tripRevision,
        ownerId: identity.ownerId,
        status: "proposed",
        createdAt: this.now().toISOString(),
        confirmedAt: null,
      };
      await this.writeProposal(db, proposal);
      await this.write(db, {
        ...raised(stored.run, counters),
        status: "proposed",
        proposalId: proposal.id,
        warning: content.warning,
      });
      return proposal;
    });
  }

  completeBuild(
    lease: RunLease,
    counters: RunCounters,
    content: PlanV2Content,
  ): Promise<PlanV2 | undefined> {
    return this.db.transaction(async (db) => {
      const stored = await this.held(db, lease, "building");
      if (!stored || stored.run.proposalId === null) return undefined;
      const { identity, proposalId } = stored.run;
      const plan = await this.insertPlan(db, identity, proposalId, content);
      await this.write(db, {
        ...raised(stored.run, counters),
        status: "finished",
        planId: plan.id,
        warning: content.warning,
      });
      return plan;
    });
  }

  interrupt(
    lease: RunLease,
    counters: RunCounters,
    warning: PlanWarning,
  ): Promise<boolean> {
    return this.db.transaction(async (db) => {
      const stored = await this.held(db, lease);
      if (!stored) return false;
      await this.write(db, {
        ...raised(stored.run, counters),
        status: "interrupted",
        warning,
      });
      return true;
    });
  }

  confirmProposal(
    proposalId: number,
    choices: ReadonlyMap<string, Selection>,
  ): Promise<Proposal | undefined> {
    return this.db.transaction(async (db) => {
      const proposal = await this.loadProposal(db, proposalId, true);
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
      await this.writeProposal(db, confirmed);
      return confirmed;
    });
  }

  createManualPlan(identity: RunIdentity): Promise<PlanV2> {
    return this.db.transaction(async (db) => {
      const content = emptyContent(identity);
      const plan = await this.insertPlan(db, identity, null, content);
      await db.query(
        "UPDATE travel_planner.planning_plans SET identity = $2 WHERE id = $1",
        [plan.id, JSON.stringify(identity)],
      );
      return plan;
    });
  }

  private async insertPlan(
    db: SqlSession,
    identity: RunIdentity,
    proposalId: number | null,
    content: PlanV2Content,
  ): Promise<PlanV2> {
    const { rows } = await db.query<{ id: number }>(
      `INSERT INTO travel_planner.planning_plans (owner_id, group_id, status, body)
       VALUES ($1, $2, 'draft', '{}') RETURNING id`,
      [identity.ownerId, identity.groupId],
    );
    const plan = draftPlan(rows[0]!.id, identity, proposalId, content);
    await this.writePlan(db, plan);
    return plan;
  }

  manualIdentityOf(planId: number): Promise<RunIdentity | undefined> {
    return this.db.use(async (db) => {
      const { rows } = await db.query<{ identity: RunIdentity | null }>(
        "SELECT identity FROM travel_planner.planning_plans WHERE id = $1",
        [planId],
      );
      return rows[0]?.identity ?? undefined;
    });
  }

  savePlan(commit: SaveCommit): Promise<SaveOutcome> {
    const { planId, userId, key, fingerprint } = commit;
    return this.db.transaction(async (db) => {
      // A second Save of this plan waits here, then sees what the first left.
      const { rows } = await db.query<{ body: PlanV2 }>(
        "SELECT body FROM travel_planner.planning_plans WHERE id = $1 FOR UPDATE",
        [planId],
      );
      if (!rows[0]) return { kind: "missing" };
      const old = planOf(rows[0].body);
      const found = await this.lookupKey(db, userId, key, fingerprint);
      if (found.kind === "replay") {
        return { kind: "replayed", plan: found.response };
      }
      if (found.kind === "reused") return { kind: "key-reused" };
      if (old.revision !== commit.expectedRevision) return { kind: "conflict" };

      const { content, snapshot } = commit;
      const at = this.now().toISOString();
      const plan = savedPlan(old, content, snapshot, userId, at);
      // Before the plan is written: when the same key was just used on
      // another plan, there is nothing to undo.
      const kept = await db.query(
        `INSERT INTO travel_planner.planning_save_keys
           (user_id, key, fingerprint, response, created_at)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT DO NOTHING RETURNING user_id`,
        [userId, key, fingerprint, JSON.stringify(plan), at],
      );
      if (kept.rows.length === 0) return { kind: "key-reused" };
      await this.writePlan(db, plan);
      return { kind: "saved", plan };
    });
  }

  findSave(
    userId: number,
    key: string,
    fingerprint: string,
  ): Promise<KeyLookup<PlanV2>> {
    return this.db.use((db) => this.lookupKey(db, userId, key, fingerprint));
  }

  private async lookupKey(
    db: SqlSession,
    userId: number,
    key: string,
    fingerprint: string,
  ): Promise<KeyLookup<PlanV2>> {
    const { rows } = await db.query<{ fingerprint: string; response: PlanV2 }>(
      `SELECT fingerprint, response FROM travel_planner.planning_save_keys
       WHERE user_id = $1 AND key = $2`,
      [userId, key],
    );
    if (!rows[0]) return { kind: "new" };
    if (rows[0].fingerprint !== fingerprint) return { kind: "reused" };
    return { kind: "replay", response: rows[0].response };
  }

  async notePlan(event: PlanEvent): Promise<void> {
    const { planId, runId, ...rest } = event;
    await this.db.use((db) =>
      db.query(
        `INSERT INTO travel_planner.planning_plan_events
           (plan_id, run_id, recorded_at, event)
         VALUES ($1, $2, $3, $4)`,
        [planId, runId, this.now().toISOString(), JSON.stringify(rest)],
      ),
    );
  }

  planEventsOf(
    planId: number,
    runId: number | null,
  ): Promise<StoredPlanEvent[]> {
    return this.db.use(async (db) => {
      const { rows } = await db.query<PlanEventRow>(
        `SELECT plan_id, run_id, recorded_at, event
         FROM travel_planner.planning_plan_events
         WHERE plan_id = $1 OR run_id = $2 ORDER BY id`,
        [planId, runId],
      );
      return rows.map((row) =>
        storedEvent(
          { ...row.event, planId: row.plan_id, runId: row.run_id },
          new Date(row.recorded_at).toISOString(),
        ),
      );
    });
  }

  countRunsSince(ownerId: number, since: string): Promise<number> {
    return this.db.use(async (db) => {
      const { rows } = await db.query<{ total: unknown }>(
        `SELECT count(*) AS total FROM travel_planner.planning_runs
         WHERE owner_id = $1 AND created_at >= $2`,
        [ownerId, since],
      );
      return Number(rows[0]!.total);
    });
  }

  outcomesSince(since: string): Promise<RunOutcome[]> {
    return this.db.use(async (db) => {
      const { rows } = await db.query<RunRow>(
        `${SELECT_OUTCOMES} WHERE created_at >= $1 ORDER BY id`,
        [since],
      );
      return rows.map((row) => this.outcome(row));
    });
  }

  outcomeOf(runId: number): Promise<RunOutcome | undefined> {
    return this.db.use(async (db) => {
      const { rows } = await db.query<RunRow>(
        `${SELECT_OUTCOMES} WHERE id = $1`,
        [runId],
      );
      return rows[0] && this.outcome(rows[0]);
    });
  }

  private outcome(row: RunRow): RunOutcome {
    const stored = storedOf(row);
    const outcome: RunOutcome = stored.run;
    const dead = WORKING.includes(outcome.status) && !this.isLive(stored);
    if (!dead) return outcome;
    return { ...outcome, status: "interrupted", warning: LEASE_LOST };
  }

  eventsOf(runId: number): Promise<StoredEvent[]> {
    return this.events("run_id = $1", runId);
  }

  eventsSince(since: string): Promise<StoredEvent[]> {
    return this.events("recorded_at >= $1", since);
  }

  // Prompts and tool results are most of an event's size, so they stay in
  // the database. ctid breaks a tie between two events of one millisecond:
  // rows are only ever added.
  private events(
    where: "run_id = $1" | "recorded_at >= $1",
    value: number | string,
  ): Promise<StoredEvent[]> {
    return this.db.use(async (db) => {
      const { rows } = await db.query<EventRow>(
        `SELECT run_id, recorded_at,
           event #- '{payload,userPrompt}' #- '{payload,result}' AS event
         FROM travel_planner.planning_run_events
         WHERE ${where}
         ORDER BY run_id, recorded_at, (event->>'activeMs')::numeric, ctid`,
        [value],
      );
      return rows.map((row) => ({
        ...row.event,
        runId: row.run_id,
        at: new Date(row.recorded_at).toISOString(),
      }));
    });
  }

  getRun(id: number): Promise<PlanningRun | undefined> {
    return this.db.use(async (db) => (await this.load(db, id))?.run);
  }

  getProposal(id: number): Promise<Proposal | undefined> {
    return this.db.use((db) => this.loadProposal(db, id));
  }

  getPlan(id: number): Promise<PlanV2 | undefined> {
    return this.db.use(async (db) => {
      const { rows } = await db.query<{ body: PlanV2 }>(
        "SELECT body FROM travel_planner.planning_plans WHERE id = $1",
        [id],
      );
      return rows[0] && planOf(rows[0].body);
    });
  }

  listOwnPlans(ownerId: number, page: PageRequest): Promise<Page<PlanV2>> {
    return this.listPlans("owner_id = $1", ownerId, page);
  }

  listSavedGroupPlans(
    groupId: number,
    page: PageRequest,
  ): Promise<Page<PlanV2>> {
    return this.listPlans("group_id = $1 AND status = 'saved'", groupId, page);
  }

  // The condition is one of the two above, never text from a request.
  private listPlans(
    condition: string,
    id: number,
    page: PageRequest,
  ): Promise<Page<PlanV2>> {
    return this.db.use(async (db) => {
      const count = await db.query<{ total: unknown }>(
        `SELECT count(*) AS total FROM travel_planner.planning_plans WHERE ${condition}`,
        [id],
      );
      const { rows } = await db.query<{ body: PlanV2 }>(
        `SELECT body FROM travel_planner.planning_plans WHERE ${condition}
         ORDER BY id LIMIT $2 OFFSET $3`,
        [id, page.pageSize, pageOffset(page)],
      );
      return {
        items: rows.map(({ body }) => planOf(body)),
        total: Number(count.rows[0]!.total),
      };
    });
  }

  private newLease() {
    return {
      token: randomUUID(),
      expiresAt: this.now().getTime() + RUN_LEASE_MS,
    };
  }

  private isLive(stored: StoredRun): boolean {
    return (
      stored.token !== null &&
      stored.expiresAt !== null &&
      stored.expiresAt > this.now().getTime()
    );
  }

  // The run, locked, when the caller's lease is its current one, unexpired,
  // and the run is in a working phase (the given one, when named).
  private async held(
    db: SqlSession,
    lease: RunLease,
    phase?: RunStatus,
  ): Promise<StoredRun | undefined> {
    const stored = await this.load(db, lease.run.id, true);
    if (!stored || !WORKING.includes(stored.run.status)) return undefined;
    if (phase !== undefined && stored.run.status !== phase) return undefined;
    if (stored.token !== lease.token || !this.isLive(stored)) return undefined;
    return stored;
  }

  private async load(
    db: SqlSession,
    id: number,
    forUpdate = false,
  ): Promise<StoredRun | undefined> {
    const { rows } = await db.query<RunRow>(
      `SELECT id, body, lease_token, lease_expires_at FROM travel_planner.planning_runs
       WHERE id = $1${forUpdate ? " FOR UPDATE" : ""}`,
      [id],
    );
    return rows[0] ? storedOf(rows[0]) : undefined;
  }

  // Writes the run; a lease is kept only when one is given, so ending a
  // phase drops it.
  private async write(
    db: SqlSession,
    run: PlanningRun,
    lease?: { token: string; expiresAt: number },
  ): Promise<RunLease> {
    const { id, ...body } = run;
    await db.query(
      `UPDATE travel_planner.planning_runs
       SET status = $2, body = $3, lease_token = $4, lease_expires_at = $5
       WHERE id = $1`,
      [
        id,
        run.status,
        JSON.stringify(body),
        lease?.token ?? null,
        lease ? new Date(lease.expiresAt).toISOString() : null,
      ],
    );
    return {
      run,
      token: lease?.token ?? "",
      expiresAt: lease ? new Date(lease.expiresAt).toISOString() : "",
    };
  }

  private async loadProposal(
    db: SqlSession,
    id: number,
    forUpdate = false,
  ): Promise<Proposal | undefined> {
    const { rows } = await db.query<{ body: Proposal }>(
      `SELECT body FROM travel_planner.planning_proposals WHERE id = $1${forUpdate ? " FOR UPDATE" : ""}`,
      [id],
    );
    return rows[0]?.body;
  }

  private async writeProposal(db: SqlSession, proposal: Proposal) {
    await db.query(
      "UPDATE travel_planner.planning_proposals SET status = $2, body = $3 WHERE id = $1",
      [proposal.id, proposal.status, JSON.stringify(proposal)],
    );
  }

  private async writePlan(db: SqlSession, plan: PlanV2) {
    await db.query(
      "UPDATE travel_planner.planning_plans SET status = $2, body = $3 WHERE id = $1",
      [plan.id, plan.status, JSON.stringify(plan)],
    );
  }
}

// Plans from before PA#5 have neither field: all came from the agent, and
// only their owner could save them.
function planOf(body: PlanV2): PlanV2 {
  const savedBy = body.status === "saved" ? body.ownerId : null;
  return {
    ...body,
    mode: body.mode ?? "agent",
    updatedBy: body.updatedBy ?? savedBy,
  };
}

function storedOf(row: RunRow): StoredRun {
  return {
    run: { id: row.id, ...row.body },
    token: row.lease_token,
    expiresAt:
      row.lease_expires_at === null
        ? null
        : new Date(row.lease_expires_at).getTime(),
  };
}

// Keeps the current lease while the run's body changes.
function keep(stored: StoredRun) {
  return stored.token !== null && stored.expiresAt !== null
    ? { token: stored.token, expiresAt: stored.expiresAt }
    : undefined;
}

function raised(run: PlanningRun, counters: RunCounters): PlanningRun {
  const old = run.counters;
  return {
    ...run,
    counters: {
      toolCalls: Math.max(old.toolCalls, counters.toolCalls),
      repairRounds: Math.max(old.repairRounds, counters.repairRounds),
      activeMs: Math.max(old.activeMs, counters.activeMs),
    },
  };
}
