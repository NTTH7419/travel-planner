// One run as a trace and as log lines. See docs/contract/observability.md.

import type { PlanningRun } from "../plans/planning.model.js";
import { listPriceUsd } from "./cost.js";
import { safeText, type ModelUse, type RunLogEvent } from "./run-events.js";

const KINDS: Readonly<Record<string, string>> = {
  "tool-call": "tool",
  "model-call": "model",
  "repair-round": "repair",
  "save-validated": "validator",
};

const SERVICES: Readonly<Record<string, string>> = {
  "tool-call": "agent",
  "model-call": "agent",
  "answer-refused": "agent",
  "order-from-ranking": "agent",
  "repair-round": "agent",
  "save-validated": "validator",
};

const WARNINGS = new Set([
  "answer-refused",
  "order-from-ranking",
  "repair-round",
]);

export function traceOf(run: PlanningRun, events: readonly RunLogEvent[]) {
  return {
    runId: run.id,
    tripId: run.identity.tripId,
    planId: run.planId,
    status: run.status,
    startedAt: run.createdAt,
    toolCalls: run.counters.toolCalls,
    repairRounds: run.counters.repairRounds,
    seconds: secondsOf(run.counters.activeMs),
    warning: run.warning && {
      code: run.warning.code,
      detail: safeText(run.warning.detail),
    },
    model: modelTotals(events),
    steps: events.map(stepOf),
  };
}

function stepOf(event: RunLogEvent) {
  return {
    at: event.at,
    kind: KINDS[event.type] ?? "event",
    name: event.name,
    durationMs: event.durationMs === null ? null : Math.round(event.durationMs),
    ok: event.ok,
    detail: event.detail,
    model: event.model && modelStep(event.model),
  };
}

function modelStep(use: ModelUse) {
  return { ...use, costUsd: costOf(use) };
}

function costOf(use: ModelUse): number | null {
  if (use.promptTokens === null || use.completionTokens === null) return null;
  return listPriceUsd(use.promptTokens, use.completionTokens);
}

export function modelTotals(events: readonly RunLogEvent[]) {
  const uses = events.flatMap(({ model }) => (model ? [model] : []));
  const promptTokens = sum(uses.map((use) => use.promptTokens ?? 0));
  const completionTokens = sum(uses.map((use) => use.completionTokens ?? 0));
  const costUsd = listPriceUsd(promptTokens, completionTokens);
  return { calls: uses.length, promptTokens, completionTokens, costUsd };
}

export function logLinesOf(run: PlanningRun, events: readonly RunLogEvent[]) {
  return events.map((event) => ({
    time: event.at,
    level: levelOf(event),
    service: SERVICES[event.type] ?? "api",
    runId: run.id,
    planId: run.planId,
    type: event.type,
    message: messageOf(event),
  }));
}

function levelOf(event: RunLogEvent): "info" | "warn" | "error" {
  if (event.type === "run-interrupted") return "error";
  if (event.type === "model-call" && event.ok === false) return "error";
  if (event.ok === false || WARNINGS.has(event.type)) return "warn";
  return "info";
}

function messageOf(event: RunLogEvent): string {
  const parts = event.name === event.type ? [] : [event.name];
  if (event.detail !== "") parts.push(event.detail);
  if (event.durationMs !== null) {
    parts.push(`${Math.round(event.durationMs)} ms`);
  }
  return parts.join(" | ");
}

export function secondsOf(activeMs: number): number {
  return Math.round(activeMs / 100) / 10;
}

export function sum(numbers: readonly number[]): number {
  return numbers.reduce((total, number) => total + number, 0);
}
