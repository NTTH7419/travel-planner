// Planning use cases: start a run, confirmation 1, build, and the reads and
// lists of plans. Each checks in the order of docs/contract/planning.md,
// section 6: token, visibility, body, state, quota, then weather and model.
//
// Nothing here shares a plan: a build stores a private draft, and only Save
// v2 can change that.

import type {
  Agent,
  AgentDraft,
  AgentProposal,
  AgentStopped,
  RecordEvent,
} from "../agent/agent.js";
import { NO_USABLE_ANSWER } from "../agent/agent-run.js";
import { visibleGroup } from "../groups/group.service.js";
import type { GroupStore } from "../groups/group.store.js";
import type { CatalogStore } from "../places/catalog.store.js";
import { computeCost } from "../planning/cost.js";
import { RAIN_ABOVE } from "../planning/rules/rain.js";
import { validatePlan, type Violation } from "../planning/validator.js";
import { fingerprint } from "../shared/idempotency.js";
import { pageFrom, type ReadBody } from "../shared/input.js";
import type { FieldError } from "../shared/problems.js";
import { ProblemError } from "../shared/problem-error.js";
import {
  sameParticipants,
  userIdOf,
  type RunIdentity,
  type TripContext,
} from "../trips/trip.context.js";
import type { TripService } from "../trips/trip.service.js";
import type { TripStore } from "../trips/trip.store.js";
import {
  isInWindow,
  WeatherUnavailableError,
} from "../weather/weather.forecast.js";
import type {
  WeatherForecast,
  WeatherSource,
} from "../weather/weather.model.js";
import { countEdits, type PlanEvent } from "./plan-events.js";
import {
  QUOTA_REACHED,
  type PlanningRun,
  type PlanV2,
  type PlanWarning,
  type Proposal,
  type RequestSnapshot,
  type RunCounters,
} from "./planning.model.js";
import type { PlanningStore, RunLease } from "./planning.store.js";
import {
  draftContent,
  localMidnight,
  proposalView,
  readChoices,
  runView,
  sameChoices,
} from "./planning.views.js";
import {
  readRevision,
  readSaveRequest,
  type SaveStop,
} from "./save-v2.request.js";

export interface PlanningServiceDeps {
  planning: PlanningStore;
  agent: Agent;
  catalog: CatalogStore;
  tripService: TripService;
  trips: TripStore;
  groups: GroupStore;
  weather: WeatherSource;
  runsPerDay: number;
  opsViewerIds: ReadonlySet<number>; // may read every plan's events
}

export interface ReportNotice {
  readonly reportId: number;
  readonly planRevision: number;
  readonly stop: number; // index in the plan's stops
  readonly reason: string;
}

export interface SaveCommand {
  readonly userId: number;
  readonly planId: number | undefined;
  readonly key: string;
  readonly readBody: ReadBody;
}

const NO_FORECAST: PlanWarning = {
  code: "interrupted",
  detail: "The forecast could not be loaded.",
};
const FAILED: PlanWarning = {
  code: "interrupted",
  detail: "The run failed before it finished.",
};

export class PlanningService {
  constructor(private readonly deps: PlanningServiceDeps) {}

  // Save v2, in the order of docs/contract/save-plan-v2.md section 3. The
  // validator runs on whatever the body holds, every time: an edited
  // schedule gets no less checking than the agent's draft.
  async save(command: SaveCommand) {
    const { userId, planId, key } = command;
    const { catalog, planning } = this.deps;
    const body = command.readBody();
    const plan = await this.getPlan(userId, planId);

    const print = fingerprint({ op: "save-v2", planId: plan.id, body });
    const previous = await planning.findSave(userId, key, print);
    if (previous.kind === "reused") throw keyReused();
    if (previous.kind === "replay") {
      return { replayed: true, plan: previous.response };
    }

    const { identity, proposal, run } = await this.sourceOf(plan);
    const { participants } = identity;
    const request = readSaveRequest(body, participants);
    const expectedRevision = readRevision(body, plan);
    if (expectedRevision !== plan.revision) throw revisionConflict();
    const { context } = await this.requireFresh(userId, identity);

    const forecast = await this.forecastOf(context);
    const startedAt = performance.now();
    const violations: (FieldError & Partial<Pick<Violation, "alias">>)[] = [
      ...(proposal ? selectionViolations(proposal, request.stops) : []),
      ...validatePlan(request.planStops, context, catalog, forecast),
    ];
    const codes = violations.map(({ code }) => code);
    if (run) {
      await this.note(run, "save-validated", {
        planId: plan.id,
        ok: violations.length === 0,
        codes,
        durationMs: performance.now() - startedAt,
      });
    }
    const { mode } = plan;
    const ids = { planId: plan.id, runId: run?.id ?? null };
    if (violations.length > 0) {
      await this.notePlan({
        ...ids,
        type: "save-refused",
        payload: { mode, codes },
      });
      throw new ProblemError(
        "plan-rejected",
        `The schedule breaks ${violations.length} rule(s)`,
        violations.map((violation) => withUserId(violation, participants)),
      );
    }

    const cost = computeCost(request.planStops, context, catalog);
    if (!cost.ok) throw new Error("A valid plan could not be costed");
    const draft = draftContent(
      { stops: request.planStops, cost: cost.cost, warning: plan.warning },
      participants,
      catalog,
    );
    const outcome = await planning.savePlan({
      planId: plan.id,
      userId,
      expectedRevision,
      key,
      fingerprint: print,
      content: { ...draft, stops: priced(request.stops, draft) },
      snapshot: snapshotOf(identity, context),
    });
    switch (outcome.kind) {
      case "replayed":
        return { replayed: true, plan: outcome.plan };
      case "key-reused":
        throw keyReused();
      case "conflict":
        throw revisionConflict();
      case "missing":
        throw new Error("The plan disappeared");
    }
    const saved = outcome.plan;
    if (run) {
      await this.note(run, "plan-saved", {
        planId: saved.id,
        detail: `Plan ${saved.id}, revision ${saved.revision}`,
      });
    }
    const edits = countEdits(plan.stops, saved.stops);
    await this.notePlan({
      ...ids,
      type: "save-accepted",
      payload: { mode, revision: saved.revision, edits },
    });
    return { replayed: false, plan: saved };
  }

  // Manual mode: an empty private draft, with no run and no model.
  async createManual(userId: number, tripId: number | undefined) {
    const { tripService, planning } = this.deps;
    const { identity, context } = await tripService.runInput(userId, tripId);
    requireDatesToCome(context);
    const plan = await planning.createManualPlan(identity);
    await this.notePlan({
      type: "request-opened",
      runId: null,
      planId: plan.id,
      payload: { mode: "manual", tripId: identity.tripId },
    });
    return plan;
  }

  async planEvents(userId: number, planId: number | undefined) {
    const { planning, opsViewerIds } = this.deps;
    const plan =
      planId !== undefined && opsViewerIds.has(userId)
        ? await planning.getPlan(planId)
        : await this.getPlan(userId, planId);
    if (!plan) throw noSuchPlan();
    const { run } = await this.sourceOf(plan);
    return { items: await planning.planEventsOf(plan.id, run?.id ?? null) };
  }

  // What a report on this plan is filed under: its group and its run.
  async originOf(plan: PlanV2) {
    const { identity, run } = await this.sourceOf(plan);
    return { groupId: identity.groupId, runId: run?.id ?? null };
  }

  // Puts a stored report in the run's log and among the plan's events. Never
  // its note: free text may hold a name.
  async noteReport(plan: PlanV2, report: ReportNotice) {
    const { reportId, planRevision, stop, reason } = report;
    const { run } = await this.sourceOf(plan);
    if (run) {
      await this.note(run, "problem-reported", {
        planId: plan.id,
        detail: `Report ${reportId}: stop ${stop + 1} of revision ${planRevision}, ${reason}`,
      });
    }
    await this.notePlan({
      type: "problem-reported",
      runId: run?.id ?? null,
      planId: plan.id,
      payload: { reportId, planRevision, stop, reason },
    });
  }

  async startRun(userId: number, tripId: number | undefined) {
    const { identity, context } = await this.deps.tripService.runInput(
      userId,
      tripId,
    );
    requireDatesToCome(context);
    const lease = await this.deps.planning.startRun(identity, context);
    if (!lease) throw inProgress();

    // The new run counts, so the limit is reached when the count passes it.
    const since = localMidnight(context.asOf);
    const runs = await this.deps.planning.countRunsSince(userId, since);
    if (runs > this.deps.runsPerDay) {
      await this.deps.planning.interrupt(
        lease,
        lease.run.counters,
        QUOTA_REACHED,
      );
      await this.note(lease.run, "run-interrupted", QUOTA_REACHED);
      throw new ProblemError(
        "run-quota-exceeded",
        `At most ${this.deps.runsPerDay} runs a day`,
      );
    }

    await this.note(lease.run, "run-started", { detail: `Trip ${tripId}` });
    await this.notePlan({
      type: "request-opened",
      runId: lease.run.id,
      planId: null,
      payload: { mode: "agent", tripId: identity.tripId },
    });
    const result = await this.work(lease, (record) =>
      this.deps.agent.propose(context, record),
    );
    const proposal = await this.deps.planning.completeProposal(
      lease,
      result.counters,
      result.content,
    );
    if (!proposal) throw interrupted();
    const run = await this.runOf(proposal.runId);
    await this.note(run, "proposal-ready", {
      detail: `${proposal.places.length} places proposed`,
    });
    return {
      run: runView(run),
      proposal: proposalView(proposal, identity.participants),
    };
  }

  async getRun(userId: number, runId: number | undefined) {
    return runView(await this.ownRun(userId, runId, "No such run"));
  }

  async getProposal(userId: number, proposalId: number | undefined) {
    const { proposal, run } = await this.ownProposal(userId, proposalId);
    return proposalView(proposal, run.identity.participants);
  }

  async confirm(
    userId: number,
    proposalId: number | undefined,
    readBody: ReadBody,
  ) {
    const { proposal, run } = await this.ownProposal(userId, proposalId);
    const choices = readChoices(readBody(), proposal, run.context.days.length);
    const view = (confirmed: Proposal) =>
      proposalView(confirmed, run.identity.participants);

    if (proposal.status === "confirmed") {
      if (sameChoices(proposal, choices)) return view(proposal);
      throw alreadyConfirmed();
    }
    await this.requireFresh(userId, run.identity);
    const confirmed = await this.deps.planning.confirmProposal(
      proposal.id,
      choices,
    );
    if (confirmed) {
      await this.note(run, "proposal-confirmed", {
        detail: choiceCounts(confirmed),
      });
      return view(confirmed);
    }
    // Confirmed by a parallel request in the meantime.
    const latest = await this.deps.planning.getProposal(proposal.id);
    if (latest && sameChoices(latest, choices)) return view(latest);
    throw alreadyConfirmed();
  }

  // Answers 201 with a new draft, or 200 with the one already built.
  async build(userId: number, proposalId: number | undefined) {
    const { proposal, run } = await this.ownProposal(userId, proposalId);
    if (run.planId !== null) {
      return { created: false, body: await this.withPlan(run) };
    }
    if (proposal.status !== "confirmed") {
      throw new ProblemError(
        "proposal-not-confirmed",
        "Confirm the places before building",
      );
    }
    await this.requireFresh(userId, run.identity);
    if (run.status === "interrupted") throw interrupted();
    const lease = await this.deps.planning.startBuild(run.id);
    if (!lease) throw inProgress();

    await this.note(lease.run, "build-started", {});
    const result = await this.work(lease, (record) =>
      this.deps.agent.build(run.context, proposal, lease.run.counters, record),
    );
    const content = draftContent(
      result,
      run.identity.participants,
      this.deps.catalog,
    );
    const plan = await this.deps.planning.completeBuild(
      lease,
      result.counters,
      content,
    );
    if (!plan) throw interrupted();
    const limit = plan.warning === null ? "" : `. ${plan.warning.detail}`;
    await this.note(run, "draft-ready", {
      planId: plan.id,
      detail: `Private draft ${plan.id}${limit}`,
    });
    return {
      created: true,
      body: await this.withPlan(await this.runOf(run.id)),
    };
  }

  async getPlan(userId: number, planId: number | undefined): Promise<PlanV2> {
    const plan =
      planId === undefined
        ? undefined
        : await this.deps.planning.getPlan(planId);
    if (plan && (await this.canSeePlan(userId, plan))) return plan;
    throw noSuchPlan();
  }

  // Where a plan came from: its run and proposal, or for a manual plan only
  // the participants it was created with. The caller has checked access.
  private async sourceOf(plan: PlanV2): Promise<{
    identity: RunIdentity;
    proposal: Proposal | null;
    run: PlanningRun | null;
  }> {
    const { planning } = this.deps;
    if (plan.proposalId === null) {
      const identity = await planning.manualIdentityOf(plan.id);
      if (!identity) throw new Error("A manual plan has no participants");
      return { identity, proposal: null, run: null };
    }
    const proposal = await planning.getProposal(plan.proposalId);
    if (!proposal) throw new Error("The plan's proposal disappeared");
    const run = await this.runOf(proposal.runId);
    return { identity: run.identity, proposal, run };
  }

  // Whoever can see the run's plan can read its log, so after Save the group
  // can; before that only the owner.
  async canSeeRun(userId: number, run: PlanningRun): Promise<boolean> {
    if (await this.isOwner(userId, run.identity)) return true;
    if (run.planId === null) return false;
    const plan = await this.deps.planning.getPlan(run.planId);
    return plan !== undefined && this.canSeePlan(userId, plan);
  }

  // What the validator and the agent know about the trip's days, so the user
  // can see why an outdoor place was left out.
  async forecast(userId: number, tripId: number | undefined) {
    const input = await this.deps.tripService.runInput(userId, tripId);
    const { context } = input;
    const forecast = await this.forecastOf(context);
    const days = context.days.map(({ date }) => ({
      date,
      holiday: forecast.holiday(date),
      inForecast: isInWindow(date, context.asOf),
      rainyHours: rainyHours(forecast, date),
    }));
    return { days };
  }

  async listOwn(userId: number, query: unknown) {
    const page = pageFrom(query);
    const { items, total } = await this.deps.planning.listOwnPlans(
      userId,
      page,
    );
    return { items, ...page, total };
  }

  async listOfGroup(
    userId: number,
    groupId: number | undefined,
    query: unknown,
  ) {
    const group = await visibleGroup(this.deps.groups, groupId, userId);
    const page = pageFrom(query);
    const { items, total } = await this.deps.planning.listSavedGroupPlans(
      group.id,
      page,
    );
    return { items, ...page, total };
  }

  // Runs one phase of the agent under the lease. A run that ends with
  // nothing to review is interrupted, and the caller gets the reason.
  private async work<Done extends AgentProposal | AgentDraft>(
    lease: RunLease,
    phase: (record: RecordEvent) => Promise<Done | AgentStopped>,
  ): Promise<Done> {
    const record: RecordEvent = (counters, event) =>
      this.deps.planning.record(lease, counters, event);
    let result: Done | AgentStopped;
    try {
      result = await phase(record);
    } catch (error) {
      const latest = await this.deps.planning.getRun(lease.run.id);
      const counters = latest?.counters ?? lease.run.counters;
      if (error instanceof WeatherUnavailableError) {
        await this.interrupt(lease, counters, NO_FORECAST);
        throw new ProblemError(
          "weather-unavailable",
          "The forecast for this trip cannot be loaded",
        );
      }
      await this.interrupt(lease, counters, FAILED);
      throw error;
    }
    if (result.ok) return result;
    await this.interrupt(lease, result.counters, result.warning);
    if (result.warning === NO_USABLE_ANSWER) {
      throw new ProblemError(
        "model-unavailable",
        "The model gave no usable answer; nothing was shared",
      );
    }
    throw interrupted();
  }

  private async interrupt(
    lease: RunLease,
    counters: RunCounters,
    warning: PlanWarning,
  ) {
    // Refused when another request took the run over: that one is still
    // working, so the log must not say the run ended.
    const ended = await this.deps.planning.interrupt(lease, counters, warning);
    if (ended) await this.note(lease.run, "run-interrupted", warning);
  }

  // Adds a line to the run's log. A line that cannot be written never fails
  // the request it describes; the server's own log says it was lost.
  private async note(run: PlanningRun, type: string, payload: object) {
    const event = { type, activeMs: run.counters.activeMs, payload };
    try {
      await this.deps.planning.note(run.id, event);
    } catch (error) {
      reportLostEvent(run.id, type, error);
    }
  }

  // The same for the events of docs/contract/schedules.md.
  private async notePlan(event: PlanEvent) {
    try {
      await this.deps.planning.notePlan(event);
    } catch (error) {
      reportLostEvent(event.runId ?? event.planId, event.type, error);
    }
  }

  private async forecastOf(context: TripContext): Promise<WeatherForecast> {
    const dates = context.days.map(({ date }) => date);
    try {
      return await this.deps.weather.load(context.asOf, dates);
    } catch (error) {
      if (!(error instanceof WeatherUnavailableError)) throw error;
      throw new ProblemError(
        "weather-unavailable",
        "The forecast for this trip cannot be loaded",
      );
    }
  }

  private async withPlan(run: PlanningRun) {
    const plan = await this.deps.planning.getPlan(run.planId!);
    return { run: runView(run), plan };
  }

  private async runOf(runId: number): Promise<PlanningRun> {
    const run = await this.deps.planning.getRun(runId);
    if (!run) throw new Error("The run disappeared");
    return run;
  }

  // The owner still able to see the trip, or the same 404 as a missing run.
  private async ownRun(
    userId: number,
    runId: number | undefined,
    missing: string,
  ): Promise<PlanningRun> {
    const run =
      runId === undefined ? undefined : await this.deps.planning.getRun(runId);
    if (run && (await this.isOwner(userId, run.identity))) return run;
    throw new ProblemError("not-found", missing);
  }

  private async ownProposal(userId: number, proposalId: number | undefined) {
    const missing = "No such proposal";
    const proposal =
      proposalId === undefined
        ? undefined
        : await this.deps.planning.getProposal(proposalId);
    if (!proposal) throw new ProblemError("not-found", missing);
    const run = await this.ownRun(userId, proposal.runId, missing);
    return { proposal, run };
  }

  private async isOwner(userId: number, identity: RunIdentity) {
    if (identity.ownerId !== userId) return false;
    return this.inTripScope(userId, identity.groupId);
  }

  private async inTripScope(userId: number, groupId: number | null) {
    if (groupId === null) return true;
    const group = await this.deps.groups.find(groupId);
    return group?.members.some((member) => member.userId === userId) ?? false;
  }

  private async canSeePlan(userId: number, plan: PlanV2): Promise<boolean> {
    const trip = await this.deps.trips.find(plan.tripId);
    if (!trip) return false;
    if (plan.ownerId === userId) return this.inTripScope(userId, trip.groupId);
    if (plan.status !== "saved" || trip.groupId === null) return false;
    return this.inTripScope(userId, trip.groupId);
  }

  // The trip, its dataset and its participants are still those the run
  // started from. A cap or total change alone is not stale: Save checks it.
  private async requireFresh(userId: number, identity: RunIdentity) {
    const input = await this.deps.tripService.runInput(userId, identity.tripId);
    const now = input.identity;
    const same =
      now.tripRevision === identity.tripRevision &&
      now.datasetVersionId === identity.datasetVersionId &&
      sameParticipants(now.participants, identity.participants);
    if (!same) {
      throw new ProblemError(
        "stale-context",
        "The trip changed; start a new run",
      );
    }
    return input;
  }
}

function reportLostEvent(id: number | null, type: string, error: unknown) {
  const reason = error instanceof Error ? error.message : "unknown error";
  const line = { level: "error", service: "api", id, type, reason };
  console.error(JSON.stringify(line));
}

function requireDatesToCome({ asOf, days }: TripContext) {
  if (days.some(({ date }) => date < asOf)) {
    throw new ProblemError("trip-in-past", "A date of this trip has passed");
  }
}

function noSuchPlan(): ProblemError {
  return new ProblemError("not-found", "No such plan");
}

function keyReused(): ProblemError {
  return new ProblemError(
    "idempotency-key-reused",
    "This Idempotency-Key was used for another request",
  );
}

export function revisionConflict(): ProblemError {
  return new ProblemError(
    "revision-conflict",
    "Someone else saved this schedule after you opened it",
  );
}

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);

function rainyHours(forecast: WeatherForecast, date: string): number[] {
  return HOURS.filter(
    (hour) => (forecast.rainChance(date, hour) ?? 0) > RAIN_ABOVE,
  );
}

function choiceCounts({ places }: Proposal): string {
  const count = (choice: string) =>
    places.filter(({ selection }) => selection === choice).length;
  return `${count("keep")} kept, ${count("pin")} pinned, ${count("remove")} removed`;
}

function inProgress(): ProblemError {
  return new ProblemError("run-in-progress", "A run is already working");
}

function interrupted(): ProblemError {
  return new ProblemError(
    "run-interrupted",
    "The run ended with nothing to review; start a new one",
  );
}

function alreadyConfirmed(): ProblemError {
  return new ProblemError(
    "proposal-confirmed",
    "The proposal was confirmed with other choices",
  );
}

// Confirmation 1 holds on every Save: pins in, removed places out.
function selectionViolations(
  proposal: Proposal,
  stops: readonly SaveStop[],
): FieldError[] {
  const visited = new Set(stops.map(({ placeId }) => placeId));
  return proposal.places.flatMap(({ placeId, selection }) => {
    if (selection === "pin" && !visited.has(placeId)) {
      return [
        {
          pointer: "/stops",
          code: "pinned-place-missing",
          detail: `The pinned place ${placeId} is not in the schedule.`,
        },
      ];
    }
    if (selection === "remove" && visited.has(placeId)) {
      return [
        {
          pointer: "/stops",
          code: "removed-place",
          detail: `The removed place ${placeId} is in the schedule.`,
        },
      ];
    }
    return [];
  });
}

// Over HTTP a member is a user id, never a run alias.
function withUserId(
  violation: FieldError & Partial<Pick<Violation, "alias">>,
  participants: RunIdentity["participants"],
) {
  const { alias, ...rest } = violation;
  return alias === undefined
    ? rest
    : { ...rest, userId: userIdOf(participants, alias) };
}

// The submitted stops, in their order, with the catalog's price on each line.
function priced(
  stops: readonly SaveStop[],
  draft: ReturnType<typeof draftContent>,
) {
  return stops.map((stop, index) => ({
    ...stop,
    items: stop.items.map((line, at) => ({
      ...line,
      priceVnd: draft.stops[index]!.items[at]!.priceVnd,
    })),
  }));
}

function snapshotOf(
  identity: RunIdentity,
  context: TripContext,
): RequestSnapshot {
  const base = {
    asOf: context.asOf,
    tripRevision: identity.tripRevision,
    datasetVersionId: identity.datasetVersionId,
    days: context.days,
  };
  if (context.budget.mode === "individual") {
    return { ...base, budget: context.budget };
  }
  const members = [...identity.participants]
    .sort((left, right) => left.userId - right.userId)
    .map(({ userId, alias }) => ({
      userId,
      capVnd:
        context.participants.find((entry) => entry.alias === alias)?.capVnd ??
        null,
    }));
  return {
    ...base,
    budget: {
      mode: "group",
      totalBudgetVnd: context.budget.totalBudgetVnd,
      members,
    },
  };
}
