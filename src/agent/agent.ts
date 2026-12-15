// The agent as the web and the CLI see it: propose, then build once the user
// has confirmed. See docs/contract/eval.md, section 7.

import type { CatalogStore } from "../places/catalog.store.js";
import type { PlanCost } from "../planning/cost.js";
import type { PlanStop } from "../planning/plan.schema.js";
import type {
  PlanWarning,
  ProposalContent,
  RunCounters,
} from "../plans/planning.model.js";
import type { RunEvent } from "../plans/planning.store.js";
import type { TripContext } from "../trips/trip.context.js";
import type { WeatherSource } from "../weather/weather.model.js";
import { AgentRun } from "./agent-run.js";
import { monotonicClock, NO_COUNTERS, type Clock } from "./limits.js";
import type { ModelClient } from "./model.js";
import { propose } from "./propose.js";

// Called for every event of a run, as it happens. False means the run was
// taken over or cancelled: the agent must stop and its result is discarded.
export type RecordEvent = (
  counters: RunCounters,
  event: RunEvent,
) => Promise<boolean>;

// The run ended with nothing the user could review.
export interface AgentStopped {
  readonly ok: false;
  readonly counters: RunCounters;
  readonly warning: PlanWarning;
}

export interface AgentProposal {
  readonly ok: true;
  readonly counters: RunCounters;
  readonly content: ProposalContent; // 8 to 12 places, all still "keep"
}

export interface AgentDraft {
  readonly ok: true;
  readonly counters: RunCounters;
  readonly stops: readonly PlanStop[];
  readonly cost: PlanCost; // from computeCost
  readonly warning: PlanWarning | null; // set when a limit was reached
}

export interface Agent {
  propose(
    context: TripContext,
    record: RecordEvent,
  ): Promise<AgentProposal | AgentStopped>;
  // Takes the confirmed proposal, and the counters propose ended with.
  build(
    context: TripContext,
    proposal: ProposalContent,
    counters: RunCounters,
    record: RecordEvent,
  ): Promise<AgentDraft | AgentStopped>;
}

export interface AgentDependencies {
  readonly catalog: CatalogStore;
  readonly weather: WeatherSource;
  readonly model: ModelClient;
  readonly clock?: Clock; // monotonicClock unless a test passes a fake
}

// The weather is loaded before the first step; when it cannot be, the run
// cannot start, and the caller answers weather-unavailable. Build is still
// a placeholder until its own commit.
export function createAgent(dependencies: AgentDependencies): Agent {
  const { catalog, weather, model } = dependencies;
  const clock = dependencies.clock ?? monotonicClock;
  return {
    async propose(context, record) {
      const dates = context.days.map(({ date }) => date);
      const forecast = await weather.load(context.asOf, dates);
      const phase = { catalog, forecast, model, clock };
      const run = new AgentRun(context, NO_COUNTERS, phase, record);
      return propose(context, catalog, run);
    },
    build: () => Promise.reject(new Error("build is not implemented yet")),
  };
}
