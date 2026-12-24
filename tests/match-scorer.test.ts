import { expect, it } from "vitest";
import type { ModelClient } from "../src/agent/model.js";
import { MatchScorer } from "../src/companions/match-scorer.js";
import { FakeModel } from "./fake-model.js";

const now = () => new Date("2026-12-24T13:00:00.000Z");

it("records the tokens and the list price of a score", async () => {
  const model: ModelClient = {
    name: "counting-model",
    complete: (_request, _signal, onSend) => {
      onSend?.();
      onSend?.(); // one retry
      const text = '{"score":80,"reason":"Both like art."}';
      const usage = { promptTokens: 300, completionTokens: 20 };
      return Promise.resolve({ text, usage });
    },
  };
  const { outcome, event } = await new MatchScorer(model, now).score(
    ["art"],
    ["museums"],
  );
  expect(outcome).toMatchObject({ ok: true, match: { score: 80 } });
  expect(event).toEqual({
    at: "2026-12-24T13:00:00.000Z",
    level: "info",
    service: "companions",
    type: "match-scored",
    runId: null,
    planId: null,
    payload: {
      model: "counting-model",
      requests: 2,
      seconds: expect.any(Number),
      promptTokens: 300,
      completionTokens: 20,
      usd: 0.00014,
    },
  });
});

it("never copies an interest from a bad answer into the event", async () => {
  const model = new FakeModel(['{"score":"secret interest"}']);
  const scorer = new MatchScorer(model, now);
  const { outcome, event } = await scorer.score(["secret interest"], ["art"]);
  expect(outcome.ok).toBe(false);
  expect(event).toMatchObject({ level: "error", type: "match-failed" });
  expect(JSON.stringify(event)).not.toContain("secret");
});

it("gives up at its deadline", async () => {
  const scorer = new MatchScorer(new FakeModel(["hang"]), now, 20);
  const { outcome } = await scorer.score(["art"], ["art"]);
  expect(outcome).toEqual({
    ok: false,
    problem: "the model did not answer in time",
  });
});

it("sends only short lists of interests", async () => {
  const model = new FakeModel(['{"score":1,"reason":"Little fits."}']);
  const many = Array.from({ length: 20 }, () => "x".repeat(100));
  await new MatchScorer(model, now).score(many, ["art"]);
  const sent = JSON.parse(model.requests[0]!.userPrompt);
  expect(sent.first).toHaveLength(10);
  expect(sent.first[0]).toHaveLength(60);
});
