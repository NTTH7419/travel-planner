// A model for tests: it answers from a script, in order, and never touches
// the network. It keeps every request so a test can read the prompts.

import type { ModelClient, ModelRequest } from "../src/agent/model.js";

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

  complete(request: ModelRequest, signal: AbortSignal): Promise<string> {
    this.requests.push(request);
    const answer = this.answers.shift();
    if (answer === undefined) {
      return Promise.reject(new Error("The fake model has no answer left"));
    }
    if (answer instanceof Error) return Promise.reject(answer);
    if (answer === "hang") return untilAborted(signal);
    if (typeof answer === "function") return Promise.resolve(answer(request));
    return Promise.resolve(answer);
  }
}

function untilAborted(signal: AbortSignal): Promise<string> {
  return new Promise((_resolve, reject) => {
    signal.addEventListener("abort", () => reject(new Error("aborted")), {
      once: true,
    });
  });
}
