// Behaviour of a PlanningStore, from src/plans/planning.store.ts and
// docs/contract/planning.md. It runs against every store, so the in-memory
// store and PostgreSQL behave the same.

import { beforeEach, describe, expect, it } from "vitest";
import type {
  PlanV2Content,
  PlanWarning,
  ProposalContent,
  RunCounters,
  Selection,
} from "../src/plans/planning.model.js";
import {
  RUN_LEASE_MS,
  type PlanningStore,
  type SaveCommit,
  type RunLease,
} from "../src/plans/planning.store.js";
import type { RunIdentity, TripContext } from "../src/trips/trip.context.js";

export interface TestStore {
  store: PlanningStore;
  // Moves the clock behind timestamps and lease expiry.
  setNow(now: string): void;
}

const NOW = "2026-12-14T03:00:00.000Z";
const LATER = new Date(Date.parse(NOW) + RUN_LEASE_MS + 1).toISOString();

const IDENTITY: RunIdentity = {
  ownerId: 1,
  tripId: 100,
  tripRevision: 2,
  groupId: 1,
  datasetVersionId: 1,
  participants: [
    { userId: 1, alias: "m1" },
    { userId: 2, alias: "m2" },
  ],
};

const CONTEXT: TripContext = {
  asOf: "2026-12-14",
  days: [
    {
      date: "2026-12-15",
      startTime: "09:00",
      endTime: "20:00",
      startPlaceId: "p017",
    },
  ],
  participants: [
    { alias: "m1", capVnd: 400_000, interests: ["art"], visitedPlaceIds: [] },
    { alias: "m2", capVnd: 600_000, interests: ["food"], visitedPlaceIds: [] },
  ],
  budget: { mode: "group", totalBudgetVnd: 2_000_000 },
};

const PLACE_IDS = [
  "p003",
  "p095",
  "p067",
  "p063",
  "p139",
  "p001",
  "p097",
  "p077",
  "p054",
];

const PROPOSAL: ProposalContent = {
  places: PLACE_IDS.map((placeId) => ({
    placeId,
    selection: "keep",
    scores: [
      { alias: "m1", score: 5, reason: "It is a fair match." },
      { alias: "m2", score: 6, reason: "It is a fair match." },
    ],
  })),
  dayFrame: [
    {
      date: "2026-12-15",
      blocks: [{ start: "09:00", end: "20:00", activity: "Visits" }],
    },
  ],
  warning: null,
};

const DRAFT: PlanV2Content = {
  stops: [
    {
      placeId: "p063",
      startsAt: "2026-12-15T06:30:00.000Z",
      endsAt: "2026-12-15T08:00:00.000Z",
      items: [{ itemId: "p063-m1", qty: 1, forUserIds: [1, 2], priceVnd: 0 }],
    },
  ],
  memberCosts: [
    { userId: 1, costVnd: 0 },
    { userId: 2, costVnd: 0 },
  ],
  totalVnd: 0,
  warning: null,
};

const PROPOSED: RunCounters = {
  toolCalls: 4,
  repairRounds: 0,
  activeMs: 9_200,
};
const BUILT: RunCounters = { toolCalls: 9, repairRounds: 1, activeMs: 21_400 };
const TIME_LIMIT: PlanWarning = {
  code: "time-limit",
  detail: "The agent ran out of time, so this is its best draft so far.",
};
const EVENT = { type: "tool-call", activeMs: 100, payload: { tool: "x" } };

const SNAPSHOT = {
  asOf: "2026-12-14",
  tripRevision: 2,
  datasetVersionId: 1,
  days: CONTEXT.days,
  budget: {
    mode: "group" as const,
    totalBudgetVnd: 2_000_000,
    members: [
      { userId: 1, capVnd: 400_000 },
      { userId: 2, capVnd: 600_000 },
    ],
  },
};
const ONE_PAGE = { page: 1, pageSize: 20 };

const CHOICES: ReadonlyMap<string, Selection> = new Map(
  PLACE_IDS.map((placeId): [string, Selection] => [
    placeId,
    placeId === "p063" ? "pin" : placeId === "p054" ? "remove" : "keep",
  ]),
);

export function planningStoreSuite(
  name: string,
  start: () => Promise<TestStore>,
) {
  describe(name, () => {
    let test: TestStore;
    let store: PlanningStore;

    beforeEach(async () => {
      test = await start();
      test.setNow(NOW);
      store = test.store;
    });

    async function started(identity = IDENTITY): Promise<RunLease> {
      const lease = await store.startRun(identity, CONTEXT);
      if (!lease) throw new Error("The run did not start");
      return lease;
    }

    async function proposed() {
      const lease = await started();
      const proposal = await store.completeProposal(lease, PROPOSED, PROPOSAL);
      if (!proposal) throw new Error("The proposal was not stored");
      return { lease, proposal };
    }

    async function building() {
      const { proposal } = await proposed();
      await store.confirmProposal(proposal.id, CHOICES);
      const lease = await store.startBuild(proposal.runId);
      if (!lease) throw new Error("The build did not start");
      return { lease, proposal };
    }

    async function draftOf(ownerId: number, tripId: number) {
      const identity = { ...IDENTITY, ownerId, tripId };
      const lease = await started(identity);
      const proposal = await store.completeProposal(lease, PROPOSED, PROPOSAL);
      await store.confirmProposal(proposal!.id, CHOICES);
      const build = await store.startBuild(lease.run.id);
      return store.completeBuild(build!, BUILT, DRAFT);
    }

    const commit = (planId: number, change: Partial<SaveCommit>) => ({
      planId,
      userId: 1,
      expectedRevision: 0,
      key: "key",
      fingerprint: "print",
      content: DRAFT,
      snapshot: SNAPSHOT,
      ...change,
    });

    describe("starting a run", () => {
      it("stores a proposing run with no counters and a lease", async () => {
        const lease = await started();

        expect(lease.token).not.toBe("");
        expect(lease.expiresAt).toBe(
          new Date(Date.parse(NOW) + RUN_LEASE_MS).toISOString(),
        );
        expect(lease.run).toMatchObject({
          identity: IDENTITY,
          context: CONTEXT,
          status: "proposing",
          counters: { toolCalls: 0, repairRounds: 0, activeMs: 0 },
          proposalId: null,
          planId: null,
          warning: null,
          createdAt: NOW,
        });
        expect(await store.getRun(lease.run.id)).toEqual(lease.run);
      });

      it("refuses a second working run of the same owner on the trip", async () => {
        await started();

        expect(await store.startRun(IDENTITY, CONTEXT)).toBeUndefined();
      });

      it("lets another member, or another trip, start a run", async () => {
        await started();

        expect(
          await store.startRun({ ...IDENTITY, ownerId: 2 }, CONTEXT),
        ).toBeDefined();
        expect(
          await store.startRun({ ...IDENTITY, tripId: 101 }, CONTEXT),
        ).toBeDefined();
      });

      it("does not count a run waiting for confirmation as working", async () => {
        await proposed();

        expect(await store.startRun(IDENTITY, CONTEXT)).toBeDefined();
      });

      it("interrupts a run whose lease expired, then starts a new one", async () => {
        const old = await started();
        test.setNow(LATER);

        const lease = await started();

        expect(lease.run.id).not.toBe(old.run.id);
        const before = await store.getRun(old.run.id);
        expect(before?.status).toBe("interrupted");
        expect(before?.warning?.code).toBe("interrupted");
      });

      it("counts the runs an owner started since a time", async () => {
        await started();
        await started({ ...IDENTITY, tripId: 101 });
        await started({ ...IDENTITY, ownerId: 2 });

        expect(await store.countRunsSince(1, NOW)).toBe(2);
        expect(await store.countRunsSince(1, LATER)).toBe(0);
        expect(await store.countRunsSince(3, NOW)).toBe(0);
      });
    });

    describe("recording events", () => {
      it("stores the counters with each event", async () => {
        const lease = await started();

        expect(await store.record(lease, PROPOSED, EVENT)).toBe(true);
        expect((await store.getRun(lease.run.id))?.counters).toEqual(PROPOSED);
      });

      it("never lowers a counter", async () => {
        const lease = await started();
        await store.record(lease, BUILT, EVENT);

        await store.record(lease, PROPOSED, EVENT);

        expect((await store.getRun(lease.run.id))?.counters).toEqual(BUILT);
      });

      it("refuses a lease with another token or past its expiry", async () => {
        const lease = await started();

        expect(
          await store.record({ ...lease, token: "other" }, PROPOSED, EVENT),
        ).toBe(false);
        test.setNow(LATER);
        expect(await store.record(lease, PROPOSED, EVENT)).toBe(false);
        expect((await store.getRun(lease.run.id))?.counters.toolCalls).toBe(0);
      });

      it("refuses a lease once its phase has ended", async () => {
        const { lease } = await proposed();

        expect(await store.record(lease, BUILT, EVENT)).toBe(false);
      });
    });

    describe("reading the run log back", () => {
      const event = (type: string, payload: unknown = {}) => ({
        type,
        activeMs: 0,
        payload,
      });

      it("keeps notes and recorded events together, in order", async () => {
        const lease = await started();
        const { id } = lease.run;
        await store.note(id, event("run-started"));
        await store.record(lease, PROPOSED, EVENT);
        await store.interrupt(lease, PROPOSED, TIME_LIMIT);
        test.setNow(LATER);
        await store.note(id, event("run-interrupted"));

        const events = await store.eventsOf(id);

        expect(events.map(({ type, at }) => [type, at])).toEqual([
          ["run-started", NOW],
          ["tool-call", NOW],
          ["run-interrupted", LATER],
        ]);
        expect(events.every(({ runId }) => runId === id)).toBe(true);
        expect((await store.getRun(id))?.status).toBe("interrupted");
      });

      it("leaves out prompts and tool results", async () => {
        const lease = await started();
        const payload = { userPrompt: "secret", result: "big", answer: "{}" };
        await store.note(lease.run.id, event("model-call", payload));

        const [read] = await store.eventsOf(lease.run.id);

        expect(read?.payload).toEqual({ answer: "{}" });
      });

      it("gives only the events and runs asked for", async () => {
        const first = await started();
        await store.note(first.run.id, event("run-started"));
        test.setNow(LATER);
        const second = await started({ ...IDENTITY, ownerId: 2 });

        expect(await store.eventsOf(second.run.id)).toEqual([]);
        expect(await store.eventsSince(LATER)).toEqual([]);
        await store.note(first.run.id, event("plan-saved"));
        const late = await store.eventsSince(LATER);
        expect(late.map(({ type }) => type)).toEqual(["plan-saved"]);
        const recent = await store.outcomesSince(LATER);
        const { identity, context, ...outcome } = second.run;
        expect([identity.ownerId, context]).toEqual([2, CONTEXT]);
        expect(recent).toEqual([outcome]);
        expect(await store.outcomesSince(NOW)).toHaveLength(2);
      });

      it("reads a run whose request died as interrupted, once its lease ends", async () => {
        await started();
        const [working] = await store.outcomesSince(NOW);
        expect(working?.status).toBe("proposing");

        test.setNow(LATER);

        const [dead] = await store.outcomesSince(NOW);
        expect(dead?.status).toBe("interrupted");
        expect(dead?.warning?.code).toBe("interrupted");
        expect(await store.outcomeOf(dead!.id)).toEqual(dead);
        expect(await store.outcomeOf(9_999)).toBeUndefined();
      });
    });

    describe("proposing", () => {
      it("stores the proposal and moves the run to proposed", async () => {
        const { lease, proposal } = await proposed();

        expect(proposal).toMatchObject({
          runId: lease.run.id,
          tripId: 100,
          tripRevision: 2,
          ownerId: 1,
          status: "proposed",
          createdAt: NOW,
          confirmedAt: null,
          ...PROPOSAL,
        });
        expect(await store.getProposal(proposal.id)).toEqual(proposal);
        expect(await store.getRun(lease.run.id)).toMatchObject({
          status: "proposed",
          proposalId: proposal.id,
          counters: PROPOSED,
          warning: null,
        });
      });

      it("keeps a limit warning on the proposal and the run", async () => {
        const lease = await started();

        const proposal = await store.completeProposal(lease, PROPOSED, {
          ...PROPOSAL,
          warning: TIME_LIMIT,
        });

        expect(proposal?.warning).toEqual(TIME_LIMIT);
        expect((await store.getRun(lease.run.id))?.warning).toEqual(TIME_LIMIT);
      });

      it("refuses an expired lease and stores nothing", async () => {
        const lease = await started();
        test.setNow(LATER);

        expect(
          await store.completeProposal(lease, PROPOSED, PROPOSAL),
        ).toBeUndefined();
        expect((await store.getRun(lease.run.id))?.proposalId).toBeNull();
      });
    });

    describe("confirming", () => {
      it("stores the choices and confirms once", async () => {
        const { proposal } = await proposed();

        const confirmed = await store.confirmProposal(proposal.id, CHOICES);

        expect(confirmed?.status).toBe("confirmed");
        expect(confirmed?.confirmedAt).toBe(NOW);
        expect(
          confirmed?.places.map(({ placeId, selection }) => [
            placeId,
            selection,
          ]),
        ).toEqual([...CHOICES]);
        expect(await store.getProposal(proposal.id)).toEqual(confirmed);
      });

      it("answers undefined when the proposal is already confirmed", async () => {
        const { proposal } = await proposed();
        await store.confirmProposal(proposal.id, CHOICES);

        expect(
          await store.confirmProposal(proposal.id, new Map()),
        ).toBeUndefined();
        expect((await store.getProposal(proposal.id))?.places).toHaveLength(9);
      });

      it("answers undefined for a proposal that does not exist", async () => {
        expect(await store.confirmProposal(999, CHOICES)).toBeUndefined();
      });
    });

    describe("building", () => {
      it("does not start before the proposal is confirmed", async () => {
        const { proposal } = await proposed();

        expect(await store.startBuild(proposal.runId)).toBeUndefined();
        expect((await store.getRun(proposal.runId))?.status).toBe("proposed");
      });

      it("starts once, with the counters propose ended with", async () => {
        const { lease } = await building();

        expect(lease.run.status).toBe("building");
        expect(lease.run.counters).toEqual(PROPOSED);
        expect(await store.startBuild(lease.run.id)).toBeUndefined();
      });

      it("lets a new request take over an expired build", async () => {
        const { lease } = await building();
        test.setNow(LATER);

        const next = await store.startBuild(lease.run.id);

        expect(next?.token).not.toBe(lease.token);
        expect(await store.record(lease, BUILT, EVENT)).toBe(false);
        expect(await store.record(next!, BUILT, EVENT)).toBe(true);
      });

      it("stores the draft as private and finishes the run", async () => {
        const { lease, proposal } = await building();

        const plan = await store.completeBuild(lease, BUILT, DRAFT);

        expect(plan).toMatchObject({
          tripId: 100,
          ownerId: 1,
          datasetVersionId: 1,
          mode: "agent",
          proposalId: proposal.id,
          tripRevision: 2,
          status: "draft",
          revision: 0,
          savedAt: null,
          updatedBy: null,
          requestSnapshot: null,
          ...DRAFT,
        });
        expect(await store.getPlan(plan!.id)).toEqual(plan);
        expect(await store.getRun(lease.run.id)).toMatchObject({
          status: "finished",
          planId: plan!.id,
          counters: BUILT,
        });
        expect(await store.startBuild(lease.run.id)).toBeUndefined();
      });

      it("refuses an expired lease and stores no draft", async () => {
        const { lease } = await building();
        test.setNow(LATER);

        expect(await store.completeBuild(lease, BUILT, DRAFT)).toBeUndefined();
        expect((await store.getRun(lease.run.id))?.planId).toBeNull();
        expect(
          (await store.listOwnPlans(1, { page: 1, pageSize: 20 })).total,
        ).toBe(0);
      });
    });

    describe("interrupting", () => {
      it("ends the run with its warning and voids the lease", async () => {
        const lease = await started();

        expect(await store.interrupt(lease, PROPOSED, TIME_LIMIT)).toBe(true);

        expect(await store.getRun(lease.run.id)).toMatchObject({
          status: "interrupted",
          warning: TIME_LIMIT,
          counters: PROPOSED,
        });
        expect(await store.record(lease, PROPOSED, EVENT)).toBe(false);
      });
    });

    describe("listing plans", () => {
      it("lists an owner's plans by ascending id, a page at a time", async () => {
        const first = await draftOf(1, 100);
        await draftOf(2, 100);
        const third = await draftOf(1, 101);

        const all = await store.listOwnPlans(1, { page: 1, pageSize: 20 });
        expect(all.items.map(({ id }) => id)).toEqual([first!.id, third!.id]);
        expect(all.total).toBe(2);

        const second = await store.listOwnPlans(1, { page: 2, pageSize: 1 });
        expect(second.items.map(({ id }) => id)).toEqual([third!.id]);
        expect(second.total).toBe(2);
      });

      it("saves a plan, raising its revision, and lists it for the group", async () => {
        const draft = await draftOf(1, 100);
        const saved = await store.savePlan(commit(draft!.id, { key: "one" }));
        const again = await store.savePlan(
          commit(draft!.id, { key: "two", expectedRevision: 1, userId: 2 }),
        );

        expect(saved).toMatchObject({
          kind: "saved",
          plan: {
            id: draft!.id,
            status: "saved",
            revision: 1,
            savedAt: NOW,
            updatedBy: 1,
            requestSnapshot: SNAPSHOT,
          },
        });
        const latest = await store.getPlan(draft!.id);
        expect(again).toEqual({ kind: "saved", plan: latest });
        expect(latest).toMatchObject({
          revision: 2,
          ownerId: 1,
          updatedBy: 2,
        });
        expect(
          await store.listSavedGroupPlans(1, { page: 1, pageSize: 20 }),
        ).toEqual({ items: [latest], total: 1 });
        expect(await store.savePlan(commit(999, {}))).toEqual({
          kind: "missing",
        });
      });

      it("never lists a draft for the group, nor counts it", async () => {
        await draftOf(1, 100);
        await draftOf(2, 100);

        expect(
          await store.listSavedGroupPlans(1, { page: 1, pageSize: 20 }),
        ).toEqual({ items: [], total: 0 });
      });
    });

    describe("saving at the same time", () => {
      it("lets one of two saves from the same revision win", async () => {
        const draft = await draftOf(1, 100);

        const outcomes = await Promise.all([
          store.savePlan(commit(draft!.id, { key: "a" })),
          store.savePlan(commit(draft!.id, { key: "b", userId: 2 })),
        ]);

        expect(outcomes.map(({ kind }) => kind).sort()).toEqual([
          "conflict",
          "saved",
        ]);
        expect((await store.getPlan(draft!.id))?.revision).toBe(1);
        // The refused save did not use up its key.
        const loser = outcomes[0]!.kind === "conflict" ? 0 : 1;
        expect(
          await store.findSave(loser + 1, loser === 0 ? "a" : "b", "print"),
        ).toEqual({ kind: "new" });
      });

      it("shares one schedule when Save is pressed twice at once", async () => {
        const draft = await draftOf(1, 100);
        const same = commit(draft!.id, {});

        const outcomes = await Promise.all([
          store.savePlan(same),
          store.savePlan(same),
        ]);

        expect(outcomes.map(({ kind }) => kind).sort()).toEqual([
          "replayed",
          "saved",
        ]);
        const plan = await store.getPlan(draft!.id);
        expect(plan?.revision).toBe(1);
        expect(await store.findSave(1, "key", "print")).toEqual({
          kind: "replay",
          response: plan,
        });
      });

      it("keeps a key for one request of one user", async () => {
        const draft = await draftOf(1, 100);
        const other = await draftOf(1, 101);
        await store.savePlan(commit(draft!.id, {}));

        expect(await store.findSave(1, "key", "other")).toEqual({
          kind: "reused",
        });
        expect(await store.findSave(2, "key", "print")).toEqual({
          kind: "new",
        });
        expect(
          await store.savePlan(commit(other!.id, { fingerprint: "other" })),
        ).toEqual({ kind: "key-reused" });
        expect((await store.getPlan(other!.id))?.status).toBe("draft");
      });
    });

    describe("plans made by hand", () => {
      it("are private drafts that keep their own participants", async () => {
        const plan = await store.createManualPlan(IDENTITY);

        expect(plan).toEqual({
          id: plan.id,
          tripId: 100,
          ownerId: 1,
          datasetVersionId: 1,
          mode: "manual",
          proposalId: null,
          tripRevision: 2,
          status: "draft",
          revision: 0,
          savedAt: null,
          updatedBy: null,
          requestSnapshot: null,
          stops: [],
          memberCosts: [
            { userId: 1, costVnd: 0 },
            { userId: 2, costVnd: 0 },
          ],
          totalVnd: 0,
          warning: null,
        });
        expect(await store.getPlan(plan.id)).toEqual(plan);
        expect(await store.manualIdentityOf(plan.id)).toEqual(IDENTITY);
        expect((await store.listSavedGroupPlans(1, ONE_PAGE)).total).toBe(0);
        expect((await store.listOwnPlans(1, ONE_PAGE)).items).toEqual([plan]);
      });

      it("stay manual once saved, and are then the group's", async () => {
        const plan = await store.createManualPlan(IDENTITY);

        await store.savePlan(commit(plan.id, {}));

        const { items } = await store.listSavedGroupPlans(1, ONE_PAGE);
        expect(items).toMatchObject([{ id: plan.id, mode: "manual" }]);
        expect(await store.manualIdentityOf(plan.id)).toEqual(IDENTITY);
      });

      it("have no identity to give for an agent's plan", async () => {
        const draft = await draftOf(1, 100);

        expect(await store.manualIdentityOf(draft!.id)).toBeUndefined();
      });
    });

    describe("plan events", () => {
      it("are found by the plan or by its run, in order", async () => {
        const draft = await draftOf(1, 100);
        const { runId } = (await store.getProposal(draft!.proposalId!))!;
        const other = await store.createManualPlan(IDENTITY);
        const opened = {
          type: "request-opened",
          runId,
          planId: null,
          payload: { mode: "agent" },
        } as const;
        const refused = {
          type: "save-refused",
          runId,
          planId: draft!.id,
          payload: { codes: ["closed"] },
        } as const;
        await store.notePlan(opened);
        await store.notePlan({ ...opened, runId: null, planId: other.id });
        await store.notePlan(refused);

        expect(await store.planEventsOf(draft!.id, runId)).toEqual([
          { at: NOW, level: "info", service: "api", ...opened },
          { at: NOW, level: "warn", service: "api", ...refused },
        ]);
        expect(await store.planEventsOf(other.id, null)).toHaveLength(1);
      });
    });

    it("answers undefined for ids that do not exist", async () => {
      expect(await store.getRun(999)).toBeUndefined();
      expect(await store.getProposal(999)).toBeUndefined();
      expect(await store.getPlan(999)).toBeUndefined();
      expect(await store.startBuild(999)).toBeUndefined();
    });
  });
}
