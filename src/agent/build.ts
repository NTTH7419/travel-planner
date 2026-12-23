// Build: after confirmation 1, the model puts the confirmed places in
// visiting order, code places the times and dishes, validate_plan checks
// the draft, code repairs at most twice, and compute_cost gives the money.
// The draft is always private; only Save shares it. See section 7 of
// docs/contract/eval.md.

import type { CatalogStore } from "../places/catalog.store.js";
import { computeCost, type PlanCost } from "../planning/cost.js";
import type { PlanStop } from "../planning/plan.schema.js";
import type { Violation } from "../planning/validator.js";
import type { PlanWarning, ProposalContent } from "../plans/planning.model.js";
import type { TripContext } from "../trips/trip.context.js";
import type { WeatherForecast } from "../weather/weather.model.js";
import type { AgentDraft, AgentStopped } from "./agent.js";
import {
  AgentRun,
  NO_USABLE_ANSWER,
  type Step,
  TAKEN_OVER,
} from "./agent-run.js";
import { orderingAnswerSchema } from "./answers.js";
import { bestDraft, type CheckedDraft } from "./best-draft.js";
import { type DayOrder, greedySchedule } from "./greedy-schedule.js";
import { orderingRequest, type PlaceSummary } from "./prompts.js";

export interface BuildInput {
  readonly context: TripContext;
  readonly proposal: ProposalContent; // confirmed: pins and removals set
  readonly catalog: CatalogStore;
  readonly forecast: WeatherForecast;
}

// The confirmed places: kept and pinned, in the proposal's ranking.
interface Confirmed {
  readonly ranking: readonly string[];
  readonly pinnedPlaceIds: readonly string[];
}

export async function build(
  input: BuildInput,
  run: AgentRun,
): Promise<AgentDraft | AgentStopped> {
  const confirmed = confirmedPlaces(input.proposal);
  const ordered = await visitingOrder(input, confirmed, run);
  if (!ordered.ok) return run.stopped(ordered.warning);
  return scheduleAndRepair(input, confirmed, ordered.value, run);
}

function confirmedPlaces(proposal: ProposalContent): Confirmed {
  const kept = proposal.places.filter(
    ({ selection }) => selection !== "remove",
  );
  const pinned = kept.filter(({ selection }) => selection === "pin");
  const ranking = kept.map(({ placeId }) => placeId);
  const pinnedPlaceIds = pinned.map(({ placeId }) => placeId);
  return { ranking, pinnedPlaceIds };
}

// Model call 2. When the model gives no usable order, the ranking is the
// order instead, shared out over the days: the run still ends in a draft,
// and the run log says so.
async function visitingOrder(
  input: BuildInput,
  confirmed: Confirmed,
  run: AgentRun,
): Promise<Step<DayOrder[]>> {
  const { context, proposal, catalog } = input;
  const places = confirmed.ranking.map((placeId) =>
    summaryOf(placeId, catalog),
  );
  const { pinnedPlaceIds } = confirmed;
  const { dayFrame } = proposal;
  const request = orderingRequest(
    context.days,
    dayFrame,
    places,
    pinnedPlaceIds,
  );
  const dates = context.days.map(({ date }) => date);
  const scope = {
    keptPlaceIds: confirmed.ranking,
    pinnedPlaceIds: confirmed.pinnedPlaceIds,
    dates,
  };
  const schema = orderingAnswerSchema(scope);
  const answered = await run.askModel(request, schema);
  if (answered.ok) return { ok: true, value: answered.value.days };
  if (answered.warning !== NO_USABLE_ANSWER) return answered;
  const kept = await run.note("order-from-ranking", { dates });
  if (!kept) return { ok: false, warning: TAKEN_OVER };
  const order = rankingOrder(confirmed.ranking, dates);
  return { ok: true, value: order };
}

// What the model needs to order a place: the same fields search_places
// showed it at propose, read again for the confirmed places only.
function summaryOf(placeId: string, catalog: CatalogStore): PlaceSummary {
  const place = catalog.place(placeId);
  if (!place) return { id: placeId };
  return {
    id: place.id,
    name: place.nameEn ?? place.name,
    type: place.category,
    setting: place.indoorOutdoor,
    durationMin: place.typicalDurationMin,
  };
}

// Place n goes to day n modulo the number of days, so every day gets some.
function rankingOrder(
  ranking: readonly string[],
  dates: readonly string[],
): DayOrder[] {
  return dates.map((date, day) => {
    const placeIds = ranking.filter((_, index) => index % dates.length === day);
    return { date, placeIds };
  });
}

// Greedy, then validate_plan. A violation starts a repair round, at most
// two; a limit ends the run with the best draft so far and a warning.
async function scheduleAndRepair(
  input: BuildInput,
  confirmed: Confirmed,
  firstOrder: readonly DayOrder[],
  run: AgentRun,
): Promise<AgentDraft | AgentStopped> {
  const drafts: CheckedDraft[] = [];
  let order = firstOrder;
  for (;;) {
    const scheduled = greedySchedule({ ...input, ...confirmed, order });
    if (!scheduled.ok) return run.stopped(pinsDoNotFit(scheduled.unfitPins));
    const checked = await violationsOf(scheduled.stops, run);
    if (!checked.ok) return finishWithBest(drafts, checked.warning, input, run);
    const draft = { stops: scheduled.stops, violations: checked.value };
    drafts.push(draft);
    if (draft.violations.length === 0) return finish(draft, null, input, run);
    const limit = run.startRepair();
    if (limit) return finishWithBest(drafts, limit, input, run);
    const round = run.counters().repairRounds;
    const codes = draft.violations.map(({ code }) => code);
    const kept = await run.note("repair-round", { round, codes });
    if (!kept) return run.stopped(TAKEN_OVER);
    order = repairedOrder(order, draft.violations, confirmed.ranking);
  }
}

function pinsDoNotFit(pins: readonly string[]): PlanWarning {
  const list = pins.join(", ");
  return {
    code: "interrupted",
    detail: `The pinned places ${list} do not fit the trip together. Unpin one and confirm again.`,
  };
}

// The validate_plan tool call on the draft, as a list of violations.
async function violationsOf(
  stops: readonly PlanStop[],
  run: AgentRun,
): Promise<Step<Violation[]>> {
  const call = { tool: "validate_plan", args: { stops } };
  const called = await run.callTool(call);
  if (!called.ok) return called;
  const result = called.value;
  if (!result.ok) return { ok: false, warning: brokenCheck(result.error) };
  const value = result.value as { violations: Violation[] };
  return { ok: true, value: value.violations };
}

// Our own draft always has the plan's shape; if not, it is a bug.
function brokenCheck(error: string): PlanWarning {
  return {
    code: "interrupted",
    detail: `validate_plan refused the draft: ${error}`,
  };
}

// The greedy already keeps every rule, so a violation is a day left with
// no stop. The repair gives that day the confirmed places no day uses yet.
function repairedOrder(
  order: readonly DayOrder[],
  violations: readonly Violation[],
  ranking: readonly string[],
): DayOrder[] {
  const empty = violations.filter(({ code }) => code === "empty-day");
  const emptyDates = new Set(empty.map(({ date }) => date));
  const used = new Set(order.flatMap(({ placeIds }) => placeIds));
  const unused = ranking.filter((placeId) => !used.has(placeId));
  return order.map((day) => {
    if (!emptyDates.has(day.date)) return day;
    const placeIds = [...day.placeIds, ...unused];
    return { date: day.date, placeIds };
  });
}

async function finishWithBest(
  drafts: readonly CheckedDraft[],
  warning: PlanWarning,
  input: BuildInput,
  run: AgentRun,
): Promise<AgentDraft | AgentStopped> {
  const best = bestDraft(drafts);
  if (!best) return run.stopped(warning);
  return finish(best, warning, input, run);
}

// The money, from compute_cost only. When a limit refuses the tool call,
// the same computeCost runs in code, so a best draft still has its cost.
async function finish(
  draft: CheckedDraft,
  warning: PlanWarning | null,
  input: BuildInput,
  run: AgentRun,
): Promise<AgentDraft | AgentStopped> {
  const costed = await costOf(draft.stops, input, run);
  if (!costed.ok) return run.stopped(costed.warning);
  const { cost, limit } = costed.value;
  const counters = run.counters();
  const stops = draft.stops;
  const shown = warning ?? limit;
  return { ok: true, counters, stops, cost, warning: shown };
}

// The cost, and the limit that refused the compute_cost call, if one did.
interface Costed {
  readonly cost: PlanCost;
  readonly limit: PlanWarning | null;
}

async function costOf(
  stops: readonly PlanStop[],
  input: BuildInput,
  run: AgentRun,
): Promise<Step<Costed>> {
  const call = { tool: "compute_cost", args: { stops } };
  const called = await run.callTool(call);
  if (called.ok && called.value.ok) {
    const cost = called.value.value as PlanCost;
    return { ok: true, value: { cost, limit: null } };
  }
  const computed = computeCost(stops, input.context, input.catalog);
  if (!computed.ok) return { ok: false, warning: noCost() };
  const limit = limitOf(called);
  return { ok: true, value: { cost: computed.cost, limit } };
}

function limitOf(called: Step<unknown>): PlanWarning | null {
  if (called.ok) return null;
  return called.warning;
}

function noCost(): PlanWarning {
  return {
    code: "interrupted",
    detail: "The draft refers to a place or item the catalog does not have.",
  };
}
