// A model for tests: it answers from a script, in order, and never touches
// the network. It keeps every request so a test can read the prompts.

import type {
  ModelAnswer,
  ModelClient,
  ModelRequest,
} from "../src/agent/model.js";
import { SCORING_SYSTEM_PROMPT } from "../src/agent/prompts.js";

// One scripted answer: text to return, text made from the request (to
// answer with the places it was sent), an error to throw, or "hang" to wait
// until the deadline aborts the call.
export type FakeAnswer =
  string | ((request: ModelRequest) => string) | Error | "hang";

export class FakeModel implements ModelClient {
  readonly name = "fake-model";
  readonly requests: ModelRequest[] = [];
  private readonly answers: FakeAnswer[];

  constructor(answers: readonly FakeAnswer[]) {
    this.answers = [...answers];
  }

  complete(
    request: ModelRequest,
    signal: AbortSignal,
    onSend?: () => void,
  ): Promise<ModelAnswer> {
    onSend?.();
    this.requests.push(request);
    const answer = this.answers.shift();
    if (answer === undefined) {
      return Promise.reject(new Error("The fake model has no answer left"));
    }
    if (answer instanceof Error) return Promise.reject(answer);
    if (answer === "hang") return untilAborted(signal);
    if (typeof answer === "function") {
      const text = answer(request);
      return Promise.resolve({ text });
    }
    return Promise.resolve({ text: answer });
  }
}

function untilAborted(signal: AbortSignal): Promise<ModelAnswer> {
  return new Promise((_resolve, reject) => {
    signal.addEventListener("abort", () => reject(new Error("aborted")), {
      once: true,
    });
  });
}

interface PromptData {
  days: { date: string; from: string; to: string }[];
  members?: { alias: string }[];
  places: { id: string }[];
}

// Answers either prompt like a cooperative model: the first 10 places, each
// member scored, and the places shared out over the days in turn.
export function cooperative(request: ModelRequest): string {
  const data = JSON.parse(request.userPrompt) as PromptData;
  if (request.systemPrompt === SCORING_SYSTEM_PROMPT) {
    const places = data.places.slice(0, 10).map(({ id }) => ({
      placeId: id,
      scores: data.members!.map(({ alias }) => ({
        alias,
        score: 5,
        reason: "It fits.",
      })),
    }));
    const dayFrame = data.days.map(({ date, from, to }) => ({
      date,
      blocks: [{ start: from, end: to, activity: "Explore" }],
    }));
    return JSON.stringify({ places, dayFrame });
  }
  const days = data.days.map(({ date }, day) => ({
    date,
    placeIds: data.places
      .map(({ id }) => id)
      .filter((_, index) => index % data.days.length === day),
  }));
  return JSON.stringify({ days });
}
