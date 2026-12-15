// The real adapter, against a fake fetch: no test touches the network or a
// real model.

import { describe, expect, it } from "vitest";
import {
  type Fetch,
  modelSettingsFrom,
  OpenAiCompatibleModel,
} from "../src/agent/openai-compatible-model.js";

const SETTINGS = {
  baseUrl: "https://models.example/v1",
  name: "test-model",
  apiKey: "secret-test-key",
};
const REQUEST = { systemPrompt: "rules", userPrompt: '{"places":[]}' };
const signal = new AbortController().signal;

function answer(text: string): Response {
  const body = { choices: [{ message: { role: "assistant", content: text } }] };
  return new Response(JSON.stringify(body), { status: 200 });
}

// A fetch that answers from a script and keeps what it was sent.
function fakeFetch(responses: Response[]) {
  const sent: { url: string; init: RequestInit }[] = [];
  const fetchFn: Fetch = (url, init) => {
    sent.push({ url, init });
    const next = responses.shift();
    if (!next) return Promise.reject(new Error("no response left"));
    return Promise.resolve(next);
  };
  return { fetchFn, sent };
}

describe("modelSettingsFrom", () => {
  it("names the missing variables, never a value", () => {
    const result = modelSettingsFrom({ MODEL_API_KEY: "secret-test-key" });
    expect(result).toEqual({
      ok: false,
      missing: ["MODEL_BASE_URL", "MODEL_NAME"],
    });
  });

  it("drops a trailing slash from the base URL", () => {
    const result = modelSettingsFrom({
      MODEL_BASE_URL: "https://models.example/v1/",
      MODEL_NAME: "test-model",
      MODEL_API_KEY: "secret-test-key",
    });
    if (!result.ok) throw new Error("settings refused");
    expect(result.settings.baseUrl).toBe("https://models.example/v1");
  });
});

describe("OpenAiCompatibleModel", () => {
  it("sends both prompts as JSON chat and returns the answer text", async () => {
    const { fetchFn, sent } = fakeFetch([answer('{"ok":true}')]);
    const model = new OpenAiCompatibleModel(SETTINGS, fetchFn);
    const text = await model.complete(REQUEST, signal);
    expect(text).toBe('{"ok":true}');
    expect(sent[0]!.url).toBe("https://models.example/v1/chat/completions");
    const body = JSON.parse(sent[0]!.init.body as string) as {
      model: string;
      messages: { role: string; content: string }[];
      response_format: unknown;
    };
    expect(body.model).toBe("test-model");
    expect(body.messages).toEqual([
      { role: "system", content: "rules" },
      { role: "user", content: '{"places":[]}' },
    ]);
    expect(body.response_format).toEqual({ type: "json_object" });
  });

  it("sends the key only in the Authorization header", async () => {
    const { fetchFn, sent } = fakeFetch([answer("{}")]);
    const model = new OpenAiCompatibleModel(SETTINGS, fetchFn);
    await model.complete(REQUEST, signal);
    const { init, url } = sent[0]!;
    const headers = init.headers as Record<string, string>;
    expect(headers.authorization).toBe("Bearer secret-test-key");
    expect(url).not.toContain("secret-test-key");
    expect(init.body as string).not.toContain("secret-test-key");
  });

  it("waits and retries once when rate limited", async () => {
    const busy = new Response("busy", {
      status: 429,
      headers: { "retry-after": "0.01" },
    });
    const { fetchFn, sent } = fakeFetch([busy, answer("{}")]);
    const model = new OpenAiCompatibleModel(SETTINGS, fetchFn);
    await expect(model.complete(REQUEST, signal)).resolves.toBe("{}");
    expect(sent).toHaveLength(2);
  });

  it("says so plainly when still rate limited", async () => {
    const busy = () =>
      new Response("busy", { status: 429, headers: { "retry-after": "0.01" } });
    const { fetchFn } = fakeFetch([busy(), busy()]);
    const model = new OpenAiCompatibleModel(SETTINGS, fetchFn);
    await expect(model.complete(REQUEST, signal)).rejects.toThrow(
      "rate limited by the model provider (429)",
    );
  });

  it("reports an error status with a short reason and no key", async () => {
    const long = "bad request ".repeat(100);
    const refused = new Response(long, { status: 400 });
    const { fetchFn } = fakeFetch([refused]);
    const model = new OpenAiCompatibleModel(SETTINGS, fetchFn);
    const error = await model.complete(REQUEST, signal).catch((e: Error) => e);
    expect(error).toBeInstanceOf(Error);
    const message = (error as Error).message;
    expect(message).toContain("answered 400");
    expect(message.length).toBeLessThan(300);
    expect(message).not.toContain("secret-test-key");
  });

  it("stops waiting when the deadline aborts", async () => {
    const busy = new Response("busy", {
      status: 429,
      headers: { "retry-after": "5" },
    });
    const { fetchFn, sent } = fakeFetch([busy]);
    const model = new OpenAiCompatibleModel(SETTINGS, fetchFn);
    const deadline = AbortSignal.timeout(20);
    await expect(model.complete(REQUEST, deadline)).rejects.toThrow("aborted");
    expect(sent).toHaveLength(1);
  });
});
