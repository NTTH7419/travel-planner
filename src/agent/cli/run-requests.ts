// The agent command's work: each request line runs through the same propose
// and build as the web, with no web server, database or sign-in. See
// section 2 and section 7 of docs/contract/eval.md.
//
// The harness confirmation keeps every proposed place and pins none. Nothing
// is saved or shared: the draft goes to plans.jsonl for evaluation only.
//
// Three files are written, one line at a time as each request finishes:
//   plans.jsonl     one plan per request that produced a draft
//   tool-log.jsonl  every tool call as it was made, in order
//   run-log.jsonl   prompts, answers, results and failures, for diagnosis;
//                   aliases only, never a name, an email address or a key

import {
  appendFileSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { loadCatalogFiles } from "../../places/catalog.loader.js";
import { CatalogStore } from "../../places/catalog.store.js";
import type { RunCounters } from "../../plans/planning.model.js";
import type { RunEvent } from "../../plans/planning.store.js";
import type { TripContext } from "../../trips/trip.context.js";
import { fileWeather } from "../../weather/weather.file.js";
import { type Agent, createAgent, type RecordEvent } from "../agent.js";
import type { Clock } from "../limits.js";
import type { ModelClient } from "../model.js";
import { contextOf, parseRequestLine } from "./request-line.js";

export interface RunOptions {
  readonly dataDir: string;
  readonly requestsPath: string;
  readonly outDir: string;
  readonly model: ModelClient;
  // A pause between requests keeps a free tier under its per-minute limit.
  // It is outside every run, so it is never counted as agent time.
  readonly pauseMs?: number;
  readonly clock?: Clock;
}

export interface RunSummary {
  readonly requests: number;
  readonly plans: number;
  readonly failed: readonly string[]; // request ids, or line numbers
}

interface OutputFiles {
  readonly plans: string;
  readonly toolLog: string;
  readonly runLog: string;
}

export async function runRequests(options: RunOptions): Promise<RunSummary> {
  const files = startOutput(options.outDir);
  const agent = agentFor(options);
  const lines = requestLines(options.requestsPath);
  const failed: string[] = [];
  let plans = 0;
  for (const [index, text] of lines.entries()) {
    if (index > 0) await pause(options.pauseMs ?? 0);
    const label = `line ${index + 1}`;
    const parsed = parseRequestLine(text);
    if (!parsed.ok) {
      writeLine(files.runLog, { line: index + 1, failure: parsed.error });
      failed.push(label);
      continue;
    }
    const requestId = parsed.request.id;
    const context = contextOf(parsed.request);
    const planned = await planRequest(agent, requestId, context, files);
    if (planned) plans += 1;
    else failed.push(requestId);
  }
  return { requests: lines.length, plans, failed };
}

function startOutput(outDir: string): OutputFiles {
  mkdirSync(outDir, { recursive: true });
  const files = {
    plans: join(outDir, "plans.jsonl"),
    toolLog: join(outDir, "tool-log.jsonl"),
    runLog: join(outDir, "run-log.jsonl"),
  };
  for (const path of Object.values(files)) writeFileSync(path, "");
  return files;
}

function agentFor(options: RunOptions): Agent {
  const catalogData = loadCatalogFiles(options.dataDir);
  const catalog = new CatalogStore(catalogData);
  const weather = fileWeather(options.dataDir);
  const { model, clock } = options;
  return createAgent({ catalog, weather, model, clock });
}

function requestLines(path: string): string[] {
  const text = readFileSync(path, "utf8");
  return text.split("\n").filter((line) => line.trim() !== "");
}

// Propose, the harness confirmation, then build. True when a plan line was
// written. A warning or a failure stays visible in the run log.
async function planRequest(
  agent: Agent,
  requestId: string,
  context: TripContext,
  files: OutputFiles,
): Promise<boolean> {
  const record = recorderFor(requestId, files);
  try {
    const proposed = await agent.propose(context, record);
    if (!proposed.ok) return failure(requestId, "propose", proposed, files);
    const counters = proposed.counters;
    const confirmed = proposed.content; // every place kept, none pinned
    const built = await agent.build(context, confirmed, counters, record);
    if (!built.ok) return failure(requestId, "build", built, files);
    const planLine = {
      requestId,
      stops: built.stops,
      perPersonCost: built.cost.perPersonCost,
      toolCalls: built.counters.toolCalls,
      seconds: secondsOf(built.counters),
    };
    writeLine(files.plans, planLine);
    const finished = { requestId, finished: built.warning ?? "no warning" };
    writeLine(files.runLog, finished);
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown error";
    writeLine(files.runLog, { requestId, failure: message });
    return false;
  }
}

// Every event goes to the run log; a tool call also goes to the tool log,
// with its arguments exactly as they were sent.
function recorderFor(requestId: string, files: OutputFiles): RecordEvent {
  return (_counters, event: RunEvent) => {
    writeLine(files.runLog, { requestId, ...event });
    if (event.type === "tool-call") {
      const { seq, tool, args } = event.payload as ToolCallPayload;
      writeLine(files.toolLog, { requestId, seq, tool, args });
    }
    return Promise.resolve(true);
  };
}

interface ToolCallPayload {
  readonly seq: number;
  readonly tool: string;
  readonly args: unknown;
}

function failure(
  requestId: string,
  phase: string,
  stopped: { counters: RunCounters; warning: unknown },
  files: OutputFiles,
): false {
  const line = {
    requestId,
    phase,
    stopped: stopped.warning,
    counters: stopped.counters,
  };
  writeLine(files.runLog, line);
  return false;
}

// Seconds of active work, from the same counter the 90-second limit uses.
function secondsOf(counters: RunCounters): number {
  const seconds = counters.activeMs / 1000;
  return Math.round(seconds * 1000) / 1000;
}

function writeLine(path: string, value: unknown): void {
  appendFileSync(path, `${JSON.stringify(value)}\n`);
}

function pause(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}
