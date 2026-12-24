// Reads a stored event into one flat shape that the trace, the log lines and
// the dashboard all use. Events are JSON written over several releases, so
// each field is checked here, once, and a missing one is null.
//
// Nothing personal gets past this file: prompts, answers, interests and
// scores are not copied, and free text goes through safeText.

import { INVALID_ANSWER, type MatchEvent } from "../companions/match-scorer.js";
import type { StoredEvent } from "../plans/planning.store.js";

export interface ModelUse {
  readonly name: string;
  readonly promptTokens: number | null;
  readonly completionTokens: number | null;
  readonly finishReason: string | null;
  readonly requests: number; // retries included; 1 where it was not recorded
}

export interface RunLogEvent {
  readonly runId: number | null; // null for a companion match score
  readonly at: string;
  readonly type: string;
  readonly durationMs: number | null;
  readonly ok: boolean | null; // null when the event cannot fail
  readonly name: string; // the tool's or the model's, or the type
  readonly detail: string;
  readonly model: ModelUse | null;
  readonly codes: readonly string[]; // violations, one per broken rule
}

type Payload = Readonly<Record<string, unknown>>;

const FAILED_CALL = "call failed: ";
const MAX_TEXT = 300;
const EMAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/g;
// A place the owner kept or pinned is part of a draft nobody else may see.
const PLACE_ID = /\bp\d{3}(-m\d+)?\b/g;
const API_KEY = /\b(AIza|AQ\.|sk-|sb_secret_)[\w.-]{8,}/g;

export function safeText(text: string): string {
  const clean = text
    .replace(EMAIL, "[removed]")
    .replace(API_KEY, "[removed]")
    .replace(PLACE_ID, "[place]");
  if (clean.length <= MAX_TEXT) return clean;
  return `${clean.slice(0, MAX_TEXT)}…`;
}

export function readEvent(event: StoredEvent): RunLogEvent {
  const payload = payloadOf(event);
  const base = {
    runId: event.runId,
    at: event.at,
    type: event.type,
    durationMs: numberOf(payload.durationMs),
    ok: null,
    name: event.type,
    detail: "",
    model: null,
    codes: codesOf(payload.codes),
  };
  switch (event.type) {
    case "tool-call":
      return { ...base, ...toolCall(payload) };
    case "model-call":
      return { ...base, ...modelCall(payload) };
    case "answer-refused":
      return { ...base, detail: textOf(payload.problem) };
    case "order-from-ranking":
      return { ...base, detail: "The code ordered the places by ranking." };
    case "repair-round":
      return { ...base, detail: repairDetail(payload, base.codes) };
    case "save-validated":
      return { ...base, ...validation(payload, base.codes) };
    default:
      return { ...base, detail: textOf(payload.detail) };
  }
}

// A match score uses the same model key as a run, so the dashboard counts its
// call too: one model call, and a refused answer when the schema refused it.
export function readMatchEvent({ at, payload }: MatchEvent): RunLogEvent[] {
  const { model: name, requests, problem = "" } = payload;
  const refused = problem === INVALID_ANSWER;
  const base = { runId: null, at, name, codes: [] };
  const call: RunLogEvent = {
    ...base,
    type: "model-call",
    durationMs: payload.seconds * 1_000,
    ok: problem === "" || refused,
    detail: safeText(problem),
    model: {
      name,
      promptTokens: payload.promptTokens,
      completionTokens: payload.completionTokens,
      finishReason: null,
      requests,
    },
  };
  if (!refused) return [call];
  const refusal: RunLogEvent = {
    ...base,
    type: "answer-refused",
    durationMs: null,
    ok: null,
    detail: problem,
    model: null,
  };
  return [call, refusal];
}

// Runs from before PA#5 did not store `accepted`. Their calls came from code
// in a fixed order, and the PA#4 evals scored that structure 100%, but this
// run's was not recorded, so it stays unknown.
function toolCall(payload: Payload) {
  const accepted = payload.accepted;
  const ok = typeof accepted === "boolean" ? accepted : null;
  const args = JSON.stringify(withoutSchedule(payload.args));
  return { name: textOf(payload.tool), ok, detail: safeText(args) };
}

// A draft is its owner's until Save, and an ops viewer may be in the same
// group: the trace counts the stops and never shows them.
function withoutSchedule(args: unknown): Payload {
  const shown = payloadPart(args);
  if (!Array.isArray(shown.stops)) return shown;
  return { ...shown, stops: shown.stops.length };
}

function modelCall(payload: Payload) {
  const answer = typeof payload.answer === "string" ? payload.answer : "";
  const failed = answer.startsWith(FAILED_CALL);
  const usage = payloadPart(payload.usage);
  const name = textOf(payload.model);
  const model = {
    name,
    promptTokens: numberOf(usage.promptTokens),
    completionTokens: numberOf(usage.completionTokens),
    finishReason: textOf(payload.finishReason) || null,
    requests: numberOf(payload.sends) ?? 1,
  };
  const attempt = numberOf(payload.attempt) ?? 1;
  const reason = failed ? `: ${answer.slice(FAILED_CALL.length)}` : "";
  const detail = safeText(`attempt ${attempt}${reason}`);
  return { name, ok: !failed, detail, model };
}

function repairDetail(payload: Payload, codes: readonly string[]): string {
  const round = numberOf(payload.round) ?? 1;
  return `Round ${round}, because of: ${codes.join(", ")}`;
}

function validation(payload: Payload, codes: readonly string[]) {
  const ok = payload.ok === true;
  const detail = ok ? "The schedule passed." : `Refused: ${codes.join(", ")}`;
  return { name: "validator at Save", ok, detail };
}

function payloadOf(event: StoredEvent): Payload {
  return payloadPart(event.payload);
}

function payloadPart(value: unknown): Payload {
  if (typeof value !== "object" || value === null) return {};
  return value as Payload;
}

function numberOf(value: unknown): number | null {
  return typeof value === "number" ? value : null;
}

function textOf(value: unknown): string {
  return typeof value === "string" ? safeText(value) : "";
}

function codesOf(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((code) => typeof code === "string");
}
