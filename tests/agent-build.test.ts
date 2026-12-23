import { describe, expect, it } from "vitest";
import { createAgent, type RecordEvent } from "../src/agent/agent.js";
import { MODEL_ATTEMPTS } from "../src/agent/agent-run.js";
import {
  FAKE_CONFIRMED_PROPOSAL,
  FAKE_CONTEXT,
} from "../src/agent/agent.fake.js";
import type { Clock } from "../src/agent/limits.js";
import type { ModelRequest } from "../src/agent/model.js";
import { loadCatalogFiles } from "../src/places/catalog.loader.js";
import { CatalogStore } from "../src/places/catalog.store.js";
import { computeCost } from "../src/planning/cost.js";
import { validatePlan } from "../src/planning/validator.js";
import type {
  ProposalContent,
  RunCounters,
} from "../src/plans/planning.model.js";
import type { RunEvent } from "../src/plans/planning.store.js";
import type { TripContext } from "../src/trips/trip.context.js";
import { fileWeather } from "../src/weather/weather.file.js";
import { publishedData } from "./eval-runner.js";
import { type FakeAnswer, FakeModel } from "./fake-model.js";

const catalog = new CatalogStore(loadCatalogFiles(publishedData));
const weather = fileWeather(publishedData);
const stoppedClock: Clock = { now: () => 0 };

// What propose ended with: 3 profiles and a search, 9.2 seconds.
const PROPOSED: RunCounters = {
  toolCalls: 4,
  repairRounds: 0,
  activeMs: 9_200,
};

interface OrderingData {
  days: { date: string }[];
  places: { id: string }[];
}

// A valid order for whatever the model was sent: every place on the first
// day, in the order it came.
function everythingOnDayOne(request: ModelRequest): string {
  const data = JSON.parse(request.userPrompt) as OrderingData;
  const days = data.days.map(({ date }, index) => {
    const placeIds = index === 0 ? data.places.map(({ id }) => id) : [];
    return { date, placeIds };
  });
  return JSON.stringify({ days });
}

function recorder() {
  const events: RunEvent[] = [];
  const record: RecordEvent = (_counters, event) => {
    events.push(event);
    return Promise.resolve(true);
  };
  return { events, record };
}

async function buildWith(
  answers: readonly FakeAnswer[],
  options: {
    context?: TripContext;
    proposal?: ProposalContent;
    counters?: RunCounters;
    clock?: Clock;
  } = {},
) {
  const model = new FakeModel(answers);
  const clock = options.clock ?? stoppedClock;
  const agent = createAgent({ catalog, weather, model, clock });
  const { events, record } = recorder();
  const context = options.context ?? FAKE_CONTEXT;
  const proposal = options.proposal ?? FAKE_CONFIRMED_PROPOSAL;
  const counters = options.counters ?? PROPOSED;
  const result = await agent.build(context, proposal, counters, record);
  return { result, model, events, context };
}

const toolCalls = (events: readonly RunEvent[]) =>
  events
    .filter(({ type }) => type === "tool-call")
    .map(({ payload }) => payload as { seq: number; tool: string });

// Two days of d03. Every place fits on the first day, so the second day
// stays empty unless a repair gives it places.
const TWO_DAYS: TripContext = {
  ...FAKE_CONTEXT,
  days: [
    FAKE_CONTEXT.days[0]!,
    { ...FAKE_CONTEXT.days[0]!, date: "2026-12-16" },
  ],
};

describe("build", () => {
  it("makes a valid draft with the pin and without the removed place", async () => {
    const { result, context } = await buildWith([everythingOnDayOne]);
    if (!result.ok) throw new Error(result.warning.detail);
    expect(result.warning).toBeNull();
    const places = result.stops.map(({ place }) => place);
    expect(places).toContain("p063"); // pinned
    expect(places).not.toContain("p054"); // removed
    const forecast = await weather.load(context.asOf, ["2026-12-15"]);
    expect(validatePlan(result.stops, context, catalog, forecast)).toEqual([]);
  });

  it("takes the money from compute_cost, never from the model", async () => {
    const pricedAnswer = (request: ModelRequest) => {
      const answer = JSON.parse(everythingOnDayOne(request)) as object;
      return JSON.stringify({ ...answer, totalVnd: 1, perPersonCost: {} });
    };
    const { result, events } = await buildWith([pricedAnswer]);
    if (!result.ok) throw new Error(result.warning.detail);
    const expected = computeCost(result.stops, FAKE_CONTEXT, catalog);
    if (!expected.ok) throw new Error("unknown references");
    expect(result.cost).toEqual(expected.cost);
    expect(toolCalls(events).map(({ tool }) => tool)).toEqual([
      "validate_plan",
      "compute_cost",
    ]);
  });

  it("numbers its calls after propose's", async () => {
    const { result, events } = await buildWith([everythingOnDayOne]);
    expect(toolCalls(events).map(({ seq }) => seq)).toEqual([5, 6]);
    if (!result.ok) throw new Error(result.warning.detail);
    expect(result.counters.toolCalls).toBe(6);
  });

  it("starts its clock from propose's time, not counting the wait", async () => {
    const { result } = await buildWith([everythingOnDayOne]);
    if (!result.ok) throw new Error(result.warning.detail);
    expect(result.counters.activeMs).toBe(PROPOSED.activeMs);
  });

  it("orders by the ranking when the model gives no usable order", async () => {
    const { result, events } = await buildWith(["no", "still no"]);
    if (!result.ok) throw new Error(result.warning.detail);
    expect(result.warning).toBeNull();
    expect(events.map(({ type }) => type)).toContain("order-from-ranking");
    expect(result.stops.map(({ place }) => place)).toContain("p063");
  });

  it("refuses well-formed JSON outside the confirmed places before validate_plan sees it", async () => {
    // Valid JSON in the right shape, but it brings back the place the user
    // removed and one that does not exist. The schema refuses it, so the
    // validator only ever sees a draft made of confirmed places.
    // A retry adds the problems to the prompt, so the same answer is
    // made once, from the first request, and given every time.
    let text: string | undefined;
    const smuggles = (request: ModelRequest) => {
      if (text === undefined) {
        const answer = JSON.parse(everythingOnDayOne(request)) as {
          days: { date: string; placeIds: string[] }[];
        };
        answer.days[0]!.placeIds.push("p054", "p999");
        text = JSON.stringify(answer);
      }
      return text;
    };
    const answers = Array<FakeAnswer>(MODEL_ATTEMPTS).fill(smuggles);
    const { result, events } = await buildWith(answers);
    if (!result.ok) throw new Error(result.warning.detail);

    const types = events.map(({ type }) => type);
    expect(types.filter((type) => type === "answer-refused")).toHaveLength(
      MODEL_ATTEMPTS,
    );
    const firstCheck = types.indexOf("tool-call");
    expect(types.indexOf("answer-refused")).toBeLessThan(firstCheck);

    const checked = events
      .filter(({ type }) => type === "tool-call")
      .map(({ payload }) => payload as { tool: string; args: unknown })
      .filter(({ tool }) => tool === "validate_plan");
    expect(checked.length).toBeGreaterThan(0);
    for (const { args } of checked) {
      const sent = JSON.stringify(args);
      expect(sent).not.toContain("p054");
      expect(sent).not.toContain("p999");
    }
    const places = result.stops.map(({ place }) => place);
    expect(places).not.toContain("p054");
    expect(places).not.toContain("p999");
  });

  it("stops when the pins do not fit together", async () => {
    const shortDay: TripContext = {
      ...FAKE_CONTEXT,
      days: [{ ...FAKE_CONTEXT.days[0]!, endTime: "11:00" }],
    };
    const pins: ProposalContent = {
      ...FAKE_CONFIRMED_PROPOSAL,
      places: FAKE_CONFIRMED_PROPOSAL.places.map((place) => ({
        ...place,
        selection: ["p003", "p067"].includes(place.placeId)
          ? ("pin" as const)
          : ("keep" as const),
      })),
    };
    const { result } = await buildWith([everythingOnDayOne], {
      context: shortDay,
      proposal: pins,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.warning.detail).toContain("p003, p067");
  });

  it("repairs a day left empty", async () => {
    // The model leaves the mall and the market out; the repair gives them to
    // the empty second day.
    const leavesTwoOut = (request: ModelRequest) => {
      const data = JSON.parse(request.userPrompt) as OrderingData;
      const ids = data.places
        .map(({ id }) => id)
        .filter((id) => id !== "p067" && id !== "p077");
      return JSON.stringify({
        days: [
          { date: "2026-12-15", placeIds: ids },
          { date: "2026-12-16", placeIds: [] },
        ],
      });
    };
    const { result } = await buildWith([leavesTwoOut], { context: TWO_DAYS });
    if (!result.ok) throw new Error(result.warning.detail);
    expect(result.warning).toBeNull();
    expect(result.counters.repairRounds).toBe(1);
    const dayTwo = result.stops.filter(({ date }) => date === "2026-12-16");
    expect(dayTwo.length).toBeGreaterThan(0);
  });

  it("never starts a third repair, and keeps the best draft", async () => {
    const { result, events } = await buildWith([everythingOnDayOne], {
      context: TWO_DAYS,
    });
    if (!result.ok) throw new Error(result.warning.detail);
    expect(result.warning?.code).toBe("repair-limit");
    expect(result.counters.repairRounds).toBe(2);
    const checks = toolCalls(events).filter(
      ({ tool }) => tool === "validate_plan",
    );
    expect(checks).toHaveLength(3); // the draft and two repairs
    const repairs = events.filter(({ type }) => type === "repair-round");
    expect(repairs.map(({ payload }) => payload)).toEqual([
      { round: 1, codes: ["empty-day"] },
      { round: 2, codes: ["empty-day"] },
    ]);
    expect(result.stops.length).toBeGreaterThan(0);
  });

  it("never makes a 13th tool call, and still costs the draft", async () => {
    const eleven = { ...PROPOSED, toolCalls: 11 };
    const { result, events } = await buildWith([everythingOnDayOne], {
      counters: eleven,
    });
    if (!result.ok) throw new Error(result.warning.detail);
    expect(result.warning?.code).toBe("tool-limit");
    expect(result.counters.toolCalls).toBe(12);
    expect(toolCalls(events).map(({ tool }) => tool)).toEqual([
      "validate_plan",
    ]);
    const expected = computeCost(result.stops, FAKE_CONTEXT, catalog);
    if (!expected.ok) throw new Error("unknown references");
    expect(result.cost).toEqual(expected.cost);
  });

  it("stops with nothing to show when no draft was checked", async () => {
    const twelve = { ...PROPOSED, toolCalls: 12 };
    const { result } = await buildWith([everythingOnDayOne], {
      counters: twelve,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.warning.code).toBe("tool-limit");
  });

  it("stops at 90 seconds while the model is still ordering", async () => {
    // Propose used 89.95 s, so build has 50 ms left.
    const late = { ...PROPOSED, activeMs: 89_950 };
    const { result } = await buildWith(["hang"], { counters: late });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.warning.code).toBe("time-limit");
  });
});
