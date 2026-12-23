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

// A fetch that answers from a script and keeps what it was sent. "hang"
// answers nothing until the call's signal aborts it, like a stuck provider;
// "stall" sends the headers and then no body; an Error is a failed
// connection.
function fakeFetch(responses: (Response | "hang" | "stall" | Error)[]) {
  const sent: { url: string; init: RequestInit }[] = [];
  const fetchFn: Fetch = (url, init) => {
    sent.push({ url, init });
    const next = responses.shift();
    if (!next) return Promise.reject(new Error("no response left"));
    if (next === "hang") return untilAborted(init.signal!);
    if (next === "stall") return Promise.resolve(stalledBody(init.signal!));
    if (next instanceof Error) return Promise.reject(next);
    return Promise.resolve(next);
  };
  return { fetchFn, sent };
}

function untilAborted(signal: AbortSignal): Promise<Response> {
  return new Promise((_resolve, reject) => {
    signal.addEventListener("abort", () => reject(new Error("aborted")), {
      once: true,
    });
  });
}

// A 200 whose body never arrives, until the call's signal aborts it, as a
// real fetch does.
function stalledBody(signal: AbortSignal): Response {
  const body = new ReadableStream({
    start(controller) {
      signal.addEventListener("abort", () => controller.error(signal.reason), {
        once: true,
      });
    },
  });
  return new Response(body, { status: 200 });
}

function overloaded(): Response {
  return new Response("high demand", { status: 503 });
}

// Short timeouts, so a test never waits for the real 25 seconds.
const QUICK = { sends: 3, callTimeoutMs: 20, minWaitMs: 1 };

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
    const { text } = await model.complete(REQUEST, signal);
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

  it("passes on why the answer stopped and the tokens it took", async () => {
    const body = {
      choices: [{ message: { content: '{"cut":' }, finish_reason: "length" }],
      usage: { prompt_tokens: 1_200, completion_tokens: 800 },
    };
    const cut = new Response(JSON.stringify(body), { status: 200 });
    const { fetchFn } = fakeFetch([cut]);
    const model = new OpenAiCompatibleModel(SETTINGS, fetchFn);
    const answered = await model.complete(REQUEST, signal);
    expect(answered).toEqual({
      text: '{"cut":',
      finishReason: "length",
      usage: { promptTokens: 1_200, completionTokens: 800 },
    });
  });

  it("leaves both out when the provider does not send them", async () => {
    const { fetchFn } = fakeFetch([answer("{}")]);
    const model = new OpenAiCompatibleModel(SETTINGS, fetchFn);
    const answered = await model.complete(REQUEST, signal);
    expect(answered.finishReason).toBeUndefined();
    expect(answered.usage).toBeUndefined();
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
    const model = new OpenAiCompatibleModel(SETTINGS, fetchFn, QUICK);
    await expect(model.complete(REQUEST, signal)).resolves.toMatchObject({
      text: "{}",
    });
    expect(sent).toHaveLength(2);
  });

  it("says so plainly when still rate limited after the last send", async () => {
    const busy = () =>
      new Response("busy", { status: 429, headers: { "retry-after": "0.01" } });
    const { fetchFn } = fakeFetch([busy(), busy(), busy()]);
    const model = new OpenAiCompatibleModel(SETTINGS, fetchFn, QUICK);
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

  it("sends again when the provider is overloaded (503)", async () => {
    const { fetchFn, sent } = fakeFetch([overloaded(), answer("{}")]);
    const model = new OpenAiCompatibleModel(SETTINGS, fetchFn, QUICK);
    await expect(model.complete(REQUEST, signal)).resolves.toMatchObject({
      text: "{}",
    });
    expect(sent).toHaveLength(2);
  });

  it("cuts off a call that hangs and sends it again", async () => {
    const { fetchFn, sent } = fakeFetch(["hang", answer("{}")]);
    const model = new OpenAiCompatibleModel(SETTINGS, fetchFn, QUICK);
    await expect(model.complete(REQUEST, signal)).resolves.toMatchObject({
      text: "{}",
    });
    expect(sent).toHaveLength(2);
  });

  it("gives up after the last send and says why", async () => {
    const script = [overloaded(), "hang" as const, overloaded(), answer("{}")];
    const { fetchFn, sent } = fakeFetch(script);
    const model = new OpenAiCompatibleModel(SETTINGS, fetchFn, QUICK);
    await expect(model.complete(REQUEST, signal)).rejects.toThrow(
      "answered 503",
    );
    expect(sent).toHaveLength(3);
  });

  it("reports every request as it is sent, even when the call fails", async () => {
    const { fetchFn } = fakeFetch([overloaded(), "hang", overloaded()]);
    const model = new OpenAiCompatibleModel(SETTINGS, fetchFn, QUICK);
    let sends = 0;
    const onSend = () => {
      sends += 1;
    };
    await expect(model.complete(REQUEST, signal, onSend)).rejects.toThrow();
    expect(sends).toBe(3);
  });

  it("says so when the last send timed out", async () => {
    const { fetchFn } = fakeFetch(["hang", "hang", "hang"]);
    const model = new OpenAiCompatibleModel(SETTINGS, fetchFn, QUICK);
    await expect(model.complete(REQUEST, signal)).rejects.toThrow(
      "did not answer in time",
    );
  });

  it("cuts off a body that stalls after the headers, and sends again", async () => {
    const { fetchFn, sent } = fakeFetch(["stall", answer("{}")]);
    const model = new OpenAiCompatibleModel(SETTINGS, fetchFn, QUICK);
    await expect(model.complete(REQUEST, signal)).resolves.toMatchObject({
      text: "{}",
    });
    expect(sent).toHaveLength(2);
  });

  it("waits at least the pacing gap before sending again", async () => {
    const soon = new Response("busy", {
      status: 429,
      headers: { "retry-after": "0.001" },
    });
    const { fetchFn } = fakeFetch([soon, answer("{}")]);
    const paced = { sends: 3, callTimeoutMs: 1_000, minWaitMs: 60 };
    const model = new OpenAiCompatibleModel(SETTINGS, fetchFn, paced);
    const started = performance.now();
    await model.complete(REQUEST, signal);
    expect(performance.now() - started).toBeGreaterThanOrEqual(55);
  });

  it("reports a failed connection at once instead of sending again", async () => {
    const refused = new Error("connection refused");
    const { fetchFn, sent } = fakeFetch([refused, answer("{}")]);
    const model = new OpenAiCompatibleModel(SETTINGS, fetchFn, QUICK);
    await expect(model.complete(REQUEST, signal)).rejects.toThrow(
      "connection refused",
    );
    expect(sent).toHaveLength(1);
  });

  it("never sends again once the run's deadline has passed", async () => {
    const { fetchFn, sent } = fakeFetch(["hang", answer("{}")]);
    const slow = { sends: 3, callTimeoutMs: 5_000, minWaitMs: 1 };
    const model = new OpenAiCompatibleModel(SETTINGS, fetchFn, slow);
    const deadline = AbortSignal.timeout(20);
    await expect(model.complete(REQUEST, deadline)).rejects.toThrow("aborted");
    expect(sent).toHaveLength(1);
  });
});
