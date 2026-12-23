// Propose: read each member's profile, find the places open during the
// trip, let the model score them for each member, and return 8 to 12 of them
// for confirmation 1. Code calls the tools in a fixed order; the model only
// judges. See the fallback in section 5 of the brief.

import { z } from "zod";
import type { CatalogStore } from "../places/catalog.store.js";
import { overlapsOpening } from "../places/opening-hours.js";
import { minuteOf, weekdayOf } from "../planning/clock.js";
import type {
  ProposalContent,
  ProposedPlace,
} from "../plans/planning.model.js";
import type {
  TripContext,
  TripDay,
  TripParticipant,
} from "../trips/trip.context.js";
import type { WeatherForecast } from "../weather/weather.model.js";
import type { AgentProposal, AgentStopped } from "./agent.js";
import { AgentRun, type Step } from "./agent-run.js";
import {
  MIN_PROPOSED,
  scoringAnswerSchema,
  type ScoringAnswer,
} from "./answers.js";
import type { ToolResult } from "./limited-toolbox.js";
import { MAX_REPAIR_ROUNDS, MAX_TOOL_CALLS } from "./limits.js";
import type { ModelRequest } from "./model.js";
import {
  type MemberInterests,
  type PlaceSummary,
  scoringRequest,
} from "./prompts.js";
import { canAfford } from "./usual-item.js";

const TOO_FEW_PLACES = {
  code: "interrupted",
  detail: `Fewer than ${MIN_PROPOSED} places are open during the trip.`,
} as const;

export async function propose(
  context: TripContext,
  catalog: CatalogStore,
  forecast: WeatherForecast,
  run: AgentRun,
): Promise<AgentProposal | AgentStopped> {
  const profiles = await memberProfiles(context, run);
  if (!profiles.ok) return run.stopped(profiles.warning);
  const members = profiles.value;
  const found = await openPlaces(context, catalog, run);
  if (!found.ok) return run.stopped(found.warning);
  const places = found.value;
  if (places.length < MIN_PROPOSED) return run.stopped(TOO_FEW_PLACES);
  const holidayOn = (date: string) => forecast.holiday(date);
  const request = scoringRequest(context.days, members, places, holidayOn);
  const scored = await scoredPlaces(
    request,
    context.days,
    members,
    places,
    run,
  );
  if (!scored.ok) return run.stopped(scored.warning);
  const content = proposalOf(scored.value);
  const counters = run.counters();
  return { ok: true, counters, content };
}

// One get_profile call for each member of the run, by alias. The model
// sees what these calls return: interests and visited places, never a name
// or a cap.
//
// A big group would spend the 12 calls on profiles alone. When the profiles
// do not fit the calls left after the searches, the checks and the cost,
// they are read from the run context instead: the same data get_profile
// gives, so the model sees the same prompt either way.
async function memberProfiles(
  context: TripContext,
  run: AgentRun,
): Promise<Step<MemberInterests[]>> {
  const budget = profileCallBudget(context.days.length);
  if (context.participants.length > budget) {
    const members = context.participants.map(profileFromContext);
    return { ok: true, value: members };
  }
  const members: MemberInterests[] = [];
  for (const { alias } of context.participants) {
    const call = { tool: "get_profile", args: { member: alias } };
    const called = await run.callTool(call);
    if (!called.ok) return called;
    const profile = profileOf(alias, called.value);
    members.push(profile);
  }
  return { ok: true, value: members };
}

// The calls a run must keep for after the profiles: one search per day, the
// first validate_plan and its repairs, and compute_cost.
function profileCallBudget(dayCount: number): number {
  const checks = 1 + MAX_REPAIR_ROUNDS;
  const reserved = dayCount + checks + 1;
  return MAX_TOOL_CALLS - reserved;
}

function profileFromContext(participant: TripParticipant): MemberInterests {
  const { alias, interests, visitedPlaceIds } = participant;
  return { alias, interests, visitedPlaceIds };
}

const profileResult = z.object({
  interests: z.array(z.string()),
  visitedPlaces: z.array(z.string()),
});

// A profile that cannot be read counts as a member with no interests:
// the run goes on, and the scores say the place matches nothing.
function profileOf(alias: string, result: ToolResult): MemberInterests {
  const empty = { alias, interests: [], visitedPlaceIds: [] };
  if (!result.ok) return empty;
  const parsed = profileResult.safeParse(result.value);
  if (!parsed.success) return empty;
  const { interests, visitedPlaces } = parsed.data;
  return { alias, interests, visitedPlaceIds: visitedPlaces };
}

// One search_places call for each day. search_places gives places open at
// some time that day; only those open during the day's hours are kept, so
// the model never sees a place it could not visit.
async function openPlaces(
  context: TripContext,
  catalog: CatalogStore,
  run: AgentRun,
): Promise<Step<PlaceSummary[]>> {
  const found = new Map<string, PlaceSummary>();
  for (const day of context.days) {
    const call = { tool: "search_places", args: { date: day.date } };
    const searched = await run.callTool(call);
    if (!searched.ok) return searched;
    const places = placesOf(searched.value);
    const open = places.filter((place) => isOpenDuring(place, day, catalog));
    for (const place of open) found.set(place.id, place);
  }
  const places = [...found.values()];
  return { ok: true, value: affordablePlaces(places, context, catalog) };
}

// Without the places one visit to which is already over a member's cap or
// the budget. Too few left is no reason to stop: the user then sees them all.
function affordablePlaces(
  places: PlaceSummary[],
  context: TripContext,
  catalog: CatalogStore,
): PlaceSummary[] {
  const affordable = places.filter(({ id }) => canAfford(id, context, catalog));
  if (affordable.length < MIN_PROPOSED) return places;
  return affordable;
}

// Our own call cannot have bad arguments, but the result is checked all
// the same rather than trusted.
function placesOf(result: ToolResult): PlaceSummary[] {
  if (!result.ok) return [];
  const value = result.value;
  if (!isRecord(value) || !Array.isArray(value.places)) return [];
  return value.places.filter(isPlaceSummary);
}

function isOpenDuring(
  place: PlaceSummary,
  day: TripDay,
  catalog: CatalogStore,
): boolean {
  const found = catalog.place(place.id);
  if (!found) return false;
  const weekday = weekdayOf(day.date);
  const from = minuteOf(day.startTime);
  const to = minuteOf(day.endTime);
  return overlapsOpening(found.openingHours, weekday, from, to);
}

async function scoredPlaces(
  request: ModelRequest,
  days: readonly TripDay[],
  members: readonly MemberInterests[],
  places: readonly PlaceSummary[],
  run: AgentRun,
): Promise<Step<ScoringAnswer>> {
  const placeIds = places.map(({ id }) => id);
  const aliases = members.map(({ alias }) => alias);
  const scope = { placeIds, aliases, days };
  const schema = scoringAnswerSchema(scope);
  return run.askModel(request, schema);
}

// Every place starts as "keep"; the user pins or removes at confirmation 1.
function proposalOf(answer: ScoringAnswer): ProposalContent {
  const places: ProposedPlace[] = answer.places.map(({ placeId, scores }) => ({
    placeId,
    selection: "keep",
    scores,
  }));
  return { places, dayFrame: answer.dayFrame, warning: null };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isPlaceSummary(value: unknown): value is PlaceSummary {
  return isRecord(value) && typeof value.id === "string";
}
