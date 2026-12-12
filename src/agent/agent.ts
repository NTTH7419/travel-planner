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
  // E4 and E6 add the model client and the clock.
}

// Placeholder until E6. Use fakeAgent from agent.fake.ts to build screens.
export function createAgent(dependencies: AgentDependencies): Agent {
  void dependencies;
  const missing = () =>
    Promise.reject(new Error("The agent is not implemented yet"));
  return { propose: missing, build: missing };
}
