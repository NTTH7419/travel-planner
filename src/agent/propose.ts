// Propose: find the places open during the trip, let the model score them
// for each member, and return 8 to 12 of them for confirmation 1. Code calls
// the tools in a fixed order; the model only judges. See the fallback in
// section 5 of the brief.

import type { CatalogStore } from "../places/catalog.store.js";
import { overlapsOpening } from "../places/opening-hours.js";
import { minuteOf, weekdayOf } from "../planning/clock.js";
import type {
  ProposalContent,
  ProposedPlace,
} from "../plans/planning.model.js";
import type { TripContext, TripDay } from "../trips/trip.context.js";
import type { AgentProposal, AgentStopped } from "./agent.js";
import { AgentRun, type Step } from "./agent-run.js";
import {
  MIN_PROPOSED,
  scoringAnswerSchema,
  type ScoringAnswer,
} from "./answers.js";
import type { ToolResult } from "./limited-toolbox.js";
import { type PlaceSummary, scoringRequest } from "./prompts.js";

const TOO_FEW_PLACES = {
  code: "interrupted",
  detail: `Fewer than ${MIN_PROPOSED} places are open during the trip.`,
} as const;

export async function propose(
  context: TripContext,
  catalog: CatalogStore,
  run: AgentRun,
): Promise<AgentProposal | AgentStopped> {
  const found = await openPlaces(context.days, catalog, run);
  if (!found.ok) return run.stopped(found.warning);
  const places = found.value;
  if (places.length < MIN_PROPOSED) return run.stopped(TOO_FEW_PLACES);
  const scored = await scoredPlaces(context, places, run);
  if (!scored.ok) return run.stopped(scored.warning);
  const content = proposalOf(scored.value);
  const counters = run.counters();
  return { ok: true, counters, content };
}

// One search_places call for each day. search_places gives places open at
// some time that day; only those open during the day's hours are kept, so
// the model never sees a place it could not visit.
async function openPlaces(
  days: readonly TripDay[],
  catalog: CatalogStore,
  run: AgentRun,
): Promise<Step<PlaceSummary[]>> {
  const found = new Map<string, PlaceSummary>();
  for (const day of days) {
    const call = { tool: "search_places", args: { date: day.date } };
    const searched = await run.callTool(call);
    if (!searched.ok) return searched;
    const places = placesOf(searched.value);
    const open = places.filter((place) => isOpenDuring(place, day, catalog));
    for (const place of open) found.set(place.id, place);
  }
  const places = [...found.values()];
  return { ok: true, value: places };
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

// The model sees each member as an alias with what get_profile would give:
// interests and visited places. Never a name or a cap.
async function scoredPlaces(
  context: TripContext,
  places: readonly PlaceSummary[],
  run: AgentRun,
): Promise<Step<ScoringAnswer>> {
  const members = context.participants.map(
    ({ alias, interests, visitedPlaceIds }) => ({
      alias,
      interests,
      visitedPlaceIds,
    }),
  );
  const request = scoringRequest(context.days, members, places);
  const placeIds = places.map(({ id }) => id);
  const aliases = members.map(({ alias }) => alias);
  const scope = { placeIds, aliases, days: context.days };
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
