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
import { pageFrom, type ReadBody } from "../shared/input.js";
import { ProblemError } from "../shared/problem-error.js";
import type { RunIdentity } from "../trips/trip.context.js";
import type { TripService } from "../trips/trip.service.js";
import type { TripStore } from "../trips/trip.store.js";
import { WeatherUnavailableError } from "../weather/weather.forecast.js";
import type {
  PlanningRun,
  PlanV2,
  PlanWarning,
  Proposal,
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

export interface PlanningServiceDeps {
  planning: PlanningStore;
  agent: Agent;
  catalog: CatalogStore;
  tripService: TripService;
  trips: TripStore;
  groups: GroupStore;
  runsPerDay: number;
}

const QUOTA_REACHED: PlanWarning = {
  code: "interrupted",
  detail: "The daily limit of runs was reached.",
};
const FAILED: PlanWarning = {
  code: "interrupted",
  detail: "The run failed before it finished.",
};

export class PlanningService {
  constructor(private readonly deps: PlanningServiceDeps) {}

  async startRun(userId: number, tripId: number | undefined) {
    const { identity, context } = await this.deps.tripService.runInput(
      userId,
      tripId,
    );
    if (context.days.some(({ date }) => date < context.asOf)) {
      throw new ProblemError("trip-in-past", "A date of this trip has passed");
    }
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
      throw new ProblemError(
        "run-quota-exceeded",
        `At most ${this.deps.runsPerDay} runs a day`,
      );
    }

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
    if (confirmed) return view(confirmed);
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
    throw new ProblemError("not-found", "No such plan");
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
        await this.deps.planning.interrupt(lease, counters, {
          code: "interrupted",
          detail: "The forecast could not be loaded.",
        });
        throw new ProblemError(
          "weather-unavailable",
          "The forecast for this trip cannot be loaded",
        );
      }
      await this.deps.planning.interrupt(lease, counters, FAILED);
      throw error;
    }
    if (result.ok) return result;
    await this.deps.planning.interrupt(lease, result.counters, result.warning);
    if (result.warning === NO_USABLE_ANSWER) {
      throw new ProblemError(
        "model-unavailable",
        "The model gave no usable answer; nothing was shared",
      );
    }
    throw interrupted();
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
    const { identity: now } = await this.deps.tripService.runInput(
      userId,
      identity.tripId,
    );
    const same =
      now.tripRevision === identity.tripRevision &&
      now.datasetVersionId === identity.datasetVersionId &&
      JSON.stringify(now.participants) ===
        JSON.stringify(identity.participants);
    if (!same) {
      throw new ProblemError(
        "stale-context",
        "The trip changed; start a new run",
      );
    }
  }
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
