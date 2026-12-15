import { describe, expect, it } from "vitest";
import {
  orderingAnswerSchema,
  parseAnswer,
  scoringAnswerSchema,
} from "../src/agent/answers.js";

const DATE = "2026-12-15";
const PLACE_IDS = Array.from({ length: 10 }, (_, index) => `p${100 + index}`);
const scoringSchema = scoringAnswerSchema({
  placeIds: PLACE_IDS,
  aliases: ["m1", "m2"],
  days: [{ date: DATE, startTime: "09:00", endTime: "20:00" }],
});

function scoredPlace(placeId: string) {
  return {
    placeId,
    scores: [
      { alias: "m1", score: 7, reason: "It matches art." },
      { alias: "m2", score: 4, reason: "There is little food." },
    ],
  };
}

const DAY_FRAME = [
  {
    date: DATE,
    blocks: [{ start: "09:00", end: "11:00", activity: "Museum" }],
  },
];

function scoringAnswer(placeIds: readonly string[]) {
  const places = placeIds.map(scoredPlace);
  return { places, dayFrame: DAY_FRAME };
}

const EIGHT = PLACE_IDS.slice(0, 8);

describe("parseAnswer", () => {
  it("accepts a valid answer", () => {
    const text = JSON.stringify(scoringAnswer(EIGHT));
    const parsed = parseAnswer(scoringSchema, text);
    expect(parsed.ok).toBe(true);
  });

  it("reads JSON inside a code fence", () => {
    const json = JSON.stringify(scoringAnswer(EIGHT));
    const text = "```json\n" + json + "\n```";
    const parsed = parseAnswer(scoringSchema, text);
    expect(parsed.ok).toBe(true);
  });

  it("refuses text that is not JSON", () => {
    const parsed = parseAnswer(scoringSchema, "Here are my picks: p100");
    expect(parsed).toEqual({
      ok: false,
      error: "the answer is not valid JSON",
    });
  });

  it("drops a price or a total the model adds", () => {
    const answer = scoringAnswer(EIGHT);
    const priced = { ...answer, totalVnd: 1, places: [...answer.places] };
    priced.places[0] = { ...priced.places[0]!, priceVnd: 5 } as never;
    const text = JSON.stringify(priced);
    const parsed = parseAnswer(scoringSchema, text);
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.value).not.toHaveProperty("totalVnd");
    expect(parsed.value.places[0]).not.toHaveProperty("priceVnd");
  });
});

describe("scoringAnswerSchema", () => {
  const refused = (answer: unknown) =>
    parseAnswer(scoringSchema, JSON.stringify(answer)).ok === false;

  it("needs 8 to 12 places", () => {
    expect(refused(scoringAnswer(PLACE_IDS.slice(0, 7)))).toBe(true);
    expect(refused(scoringAnswer(PLACE_IDS.slice(0, 10)))).toBe(false);
  });

  it("refuses a place the search did not return", () => {
    const placeIds = [...EIGHT.slice(0, 7), "p999"];
    expect(refused(scoringAnswer(placeIds))).toBe(true);
  });

  it("refuses the same place twice", () => {
    const placeIds = [...EIGHT.slice(0, 7), EIGHT[0]!];
    expect(refused(scoringAnswer(placeIds))).toBe(true);
  });

  it("needs a score for every member, once", () => {
    const answer = scoringAnswer(EIGHT);
    const missing = {
      ...answer.places[0]!,
      scores: [answer.places[0]!.scores[0]!],
    };
    const places = [missing, ...answer.places.slice(1)];
    expect(refused({ ...answer, places })).toBe(true);
  });

  it("refuses a member who is not in the run", () => {
    const answer = scoringAnswer(EIGHT);
    const stranger = { alias: "m9", score: 5, reason: "Fine." };
    const first = answer.places[0]!;
    const scores = [first.scores[0]!, stranger];
    const places = [{ ...first, scores }, ...answer.places.slice(1)];
    expect(refused({ ...answer, places })).toBe(true);
  });

  it("refuses a score outside 0 to 10", () => {
    const answer = scoringAnswer(EIGHT);
    const first = answer.places[0]!;
    const high = { ...first.scores[0]!, score: 11 };
    const places = [
      { ...first, scores: [high, first.scores[1]!] },
      ...answer.places.slice(1),
    ];
    expect(refused({ ...answer, places })).toBe(true);
  });

  it("needs each trip date in the frame exactly once", () => {
    const answer = scoringAnswer(EIGHT);
    expect(refused({ ...answer, dayFrame: [] })).toBe(true);
    const twice = [...DAY_FRAME, ...DAY_FRAME];
    expect(refused({ ...answer, dayFrame: twice })).toBe(true);
  });

  it("fits the frame to the day's hours", () => {
    const blocks = [
      { start: "06:00", end: "08:00", activity: "Too early" },
      { start: "19:00", end: "21:00", activity: "Dinner" },
    ];
    const answer = {
      ...scoringAnswer(EIGHT),
      dayFrame: [{ date: DATE, blocks }],
    };
    const parsed = parseAnswer(scoringSchema, JSON.stringify(answer));
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.value.dayFrame[0]!.blocks).toEqual([
      { start: "19:00", end: "20:00", activity: "Dinner" },
    ]);
  });

  it("refuses a day with no block inside its hours", () => {
    const blocks = [{ start: "05:00", end: "08:00", activity: "Too early" }];
    const answer = {
      ...scoringAnswer(EIGHT),
      dayFrame: [{ date: DATE, blocks }],
    };
    expect(refused(answer)).toBe(true);
  });
});

describe("orderingAnswerSchema", () => {
  const orderingSchema = orderingAnswerSchema({
    keptPlaceIds: ["p100", "p101", "p102"],
    pinnedPlaceIds: ["p101"],
    dates: [DATE],
  });
  const ordering = (placeIds: readonly string[]) =>
    JSON.stringify({ days: [{ date: DATE, placeIds }] });

  it("accepts kept places with every pin", () => {
    const parsed = parseAnswer(orderingSchema, ordering(["p100", "p101"]));
    expect(parsed.ok).toBe(true);
  });

  it("refuses an order without a pinned place", () => {
    const parsed = parseAnswer(orderingSchema, ordering(["p100", "p102"]));
    expect(parsed.ok).toBe(false);
  });

  it("refuses a place that was not kept", () => {
    const parsed = parseAnswer(orderingSchema, ordering(["p101", "p103"]));
    expect(parsed.ok).toBe(false);
  });

  it("refuses a place visited twice", () => {
    const parsed = parseAnswer(orderingSchema, ordering(["p101", "p101"]));
    expect(parsed.ok).toBe(false);
  });
});
