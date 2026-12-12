// A finished run to build screens and tests against, without a model. Never
// use it on the deployment.
//
// It answers dev request d03: three people on Tuesday 15 December 2026, with
// caps of 200,000, 400,000 and none. Places, items and prices are real, and a
// test checks the draft with the published eval.mjs. It ignores its arguments,
// so it cannot show that a pin or a removal works.

import type { PlanStop } from "../planning/plan.schema.js";
import type {
  PlanWarning,
  ProposalContent,
  ProposedPlace,
  RunCounters,
  Selection,
} from "../plans/planning.model.js";
import type { TripContext } from "../trips/trip.context.js";
import type { Agent, AgentDraft } from "./agent.js";

const DATE = "2026-12-15";

export const FAKE_CONTEXT: TripContext = {
  asOf: "2026-12-14",
  days: [
    {
      date: DATE,
      startTime: "09:00",
      endTime: "20:00",
      startPlaceId: "p017",
    },
  ],
  participants: [
    { alias: "m1", capVnd: 200_000, interests: ["art"], visitedPlaceIds: [] },
    { alias: "m2", capVnd: 400_000, interests: ["food"], visitedPlaceIds: [] },
    {
      alias: "m3",
      capVnd: null,
      interests: ["shopping", "entertainment"],
      visitedPlaceIds: [],
    },
  ],
  budget: { mode: "group", totalBudgetVnd: 900_000 },
};

type Score = [score: number, reason: string];

const place = (
  placeId: string,
  m1: Score,
  m2: Score,
  m3: Score,
): ProposedPlace => ({
  placeId,
  selection: "keep",
  scores: [m1, m2, m3].map(([score, reason], index) => ({
    alias: `m${index + 1}`,
    score,
    reason,
  })),
});

export const FAKE_PROPOSAL: ProposalContent = {
  places: [
    place(
      "p003",
      [10, "A fine arts museum matches art directly."],
      [3, "There is no food here."],
      [4, "It is a calm indoor visit."],
    ),
    place(
      "p095",
      [5, "It is an easy lunch stop."],
      [9, "It serves pho, a good match for food."],
      [5, "It is an easy lunch stop."],
    ),
    place(
      "p067",
      [3, "There is little art here."],
      [6, "The mall has places to eat."],
      [10, "A large shopping mall matches shopping."],
    ),
    place(
      "p063",
      [9, "A gallery matches art, and entry is free."],
      [2, "There is no food here."],
      [4, "It is a short visit."],
    ),
    place(
      "p139",
      [5, "It is a quiet break."],
      [8, "Egg coffee is worth tasting."],
      [5, "It is a break between stops."],
    ),
    place(
      "p001",
      [5, "It shows photographs and documents."],
      [2, "There is no food here."],
      [3, "The subject is heavy for a fun day."],
    ),
    place(
      "p097",
      [4, "It is a lunch option."],
      [8, "It serves chicken pho and glass noodles."],
      [4, "It is a lunch option."],
    ),
    place(
      "p077",
      [2, "There is no art here."],
      [2, "There is little food here."],
      [9, "It is a busy clothes market."],
    ),
    place(
      "p054",
      [3, "There is no art here."],
      [1, "There is no food here."],
      [9, "An escape room matches entertainment."],
    ),
  ],
  dayFrame: [
    {
      date: DATE,
      blocks: [
        { start: "09:00", end: "11:30", activity: "Museum" },
        { start: "11:30", end: "13:00", activity: "Lunch" },
        { start: "13:00", end: "16:30", activity: "Gallery and coffee" },
        { start: "16:30", end: "20:00", activity: "Shopping" },
      ],
    },
  ],
  warning: null,
};

// The same proposal after confirmation 1: the gallery is pinned and the
// escape room is removed.
const CHOICES: Readonly<Record<string, Selection>> = {
  p063: "pin",
  p054: "remove",
};
export const FAKE_CONFIRMED_PROPOSAL: ProposalContent = {
  ...FAKE_PROPOSAL,
  places: FAKE_PROPOSAL.places.map((entry) => ({
    ...entry,
    selection: CHOICES[entry.placeId] ?? entry.selection,
  })),
};

const everyone = ["m1", "m2", "m3"];
const stop = (
  placeId: string,
  start: string,
  end: string,
  items: PlanStop["items"],
): PlanStop => ({ date: DATE, place: placeId, start, end, items });

export const FAKE_DRAFT: AgentDraft = {
  ok: true,
  counters: { toolCalls: 9, repairRounds: 1, activeMs: 21_400 },
  stops: [
    stop("p003", "09:30", "11:00", [
      { item: "p003-m1", qty: 1, for: everyone },
    ]),
    stop("p095", "11:45", "12:45", [
      { item: "p095-m1", qty: 1, for: ["m1", "m3"] },
      { item: "p095-m2", qty: 1, for: ["m2"] },
    ]),
    stop("p063", "13:30", "15:00", [
      { item: "p063-m1", qty: 1, for: everyone },
    ]),
    stop("p139", "15:30", "16:30", [
      { item: "p139-m1", qty: 1, for: everyone },
    ]),
    stop("p067", "17:00", "18:30", [
      { item: "p067-m1", qty: 1, for: everyone },
    ]),
  ],
  cost: {
    perPersonCost: { m1: 185_000, m2: 195_000, m3: 185_000 },
    totalVnd: 565_000,
  },
  warning: null,
};

// For the red warning on the review screen.
export const FAKE_WARNING: PlanWarning = {
  code: "time-limit",
  detail: "The agent ran out of time, so this is its best draft so far.",
};

const PROPOSED: RunCounters = {
  toolCalls: 4,
  repairRounds: 0,
  activeMs: 9_200,
};

export const fakeAgent: Agent = {
  propose: () =>
    Promise.resolve({ ok: true, counters: PROPOSED, content: FAKE_PROPOSAL }),
  build: () => Promise.resolve(FAKE_DRAFT),
};
