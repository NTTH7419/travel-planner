// A model with fixed answers, for createApp() and local work: no network, no
// key and no cost. It plays the real model's part through the same prompts
// and schemas, so the rest of the agent runs as it does on the deployment.
// Never use it on the deployment.
//
// Scoring: the first places it is sent, every member scoring 5, and one block
// per day. Ordering: the pinned places first, then the others in ranking
// order, shared out over the days.

import type { ModelAnswer, ModelClient, ModelRequest } from "./model.js";
import { MAX_PROPOSED } from "./answers.js";
import { SCORING_SYSTEM_PROMPT } from "./prompts.js";

interface PromptDay {
  readonly date: string;
  readonly from: string;
  readonly to: string;
}

interface ScoringData {
  readonly days: readonly PromptDay[];
  readonly members: readonly { readonly alias: string }[];
  readonly places: readonly { readonly id: string }[];
}

interface OrderingData {
  readonly days: readonly PromptDay[];
  readonly places: readonly { readonly id: string }[];
  readonly pinnedPlaceIds: readonly string[];
}

export class OfflineModel implements ModelClient {
  readonly name = "offline-model";

  complete(request: ModelRequest): Promise<ModelAnswer> {
    const data: unknown = JSON.parse(request.userPrompt);
    const answer =
      request.systemPrompt === SCORING_SYSTEM_PROMPT
        ? scoring(data as ScoringData)
        : ordering(data as OrderingData);
    const text = JSON.stringify(answer);
    return Promise.resolve({ text });
  }
}

function scoring({ days, members, places }: ScoringData) {
  return {
    places: places.slice(0, MAX_PROPOSED).map((place) => ({
      placeId: place.id,
      scores: members.map(({ alias }) => ({
        alias,
        score: 5,
        reason: "The offline model has no preference.",
      })),
    })),
    dayFrame: days.map((day) => ({
      date: day.date,
      blocks: [{ start: day.from, end: day.to, activity: "Visits" }],
    })),
  };
}

function ordering({ days, places, pinnedPlaceIds }: OrderingData) {
  const pinned = places.filter(({ id }) => pinnedPlaceIds.includes(id));
  const others = places.filter(({ id }) => !pinnedPlaceIds.includes(id));
  const order = [...pinned, ...others].map(({ id }) => id);
  return {
    days: days.map((day, index) => ({
      date: day.date,
      placeIds: order.filter((_, at) => at % days.length === index),
    })),
  };
}
