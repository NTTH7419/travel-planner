// Scores plans with the published eval.mjs, offline, from a temporary folder.
// Tests use it to check that our rules agree with the grader.

import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ToolCall } from "../src/agent/limited-toolbox.js";
import type { TripContext } from "../src/trips/trip.context.js";

export const root = fileURLToPath(new URL("../", import.meta.url));
export const publishedData = join(root, "data");
const evalScript = join(root, "data/travel-eval/eval.mjs");

export interface EvalCase {
  readonly request: Record<string, unknown> & { id: string };
  readonly stops: unknown;
  readonly perPersonCost: Record<string, number>;
}

export interface EvalViolation {
  readonly request: string;
  readonly rule: string;
  readonly stop: number | null; // 1-based index in the plan as written
  readonly member: string | null;
  readonly date?: string; // only on faults of a whole day
}

// The eval's request line for a trip context. The eval has one window for
// every date, so it takes the hours and start point of the first day.
export function evalRequest(id: string, context: TripContext) {
  const [first] = context.days;
  if (!first) throw new Error("A trip needs at least one day");
  const { budget, participants } = context;
  return {
    id,
    asOf: context.asOf,
    dates: context.days.map(({ date }) => date),
    hours: { from: first.startTime, to: first.endTime },
    startingPoint: first.startPlaceId,
    budget:
      budget.mode === "individual"
        ? { kind: "individual", amount: budget.amountVnd }
        : {
            kind: "group",
            total: budget.totalBudgetVnd,
            members: participants.map(({ alias, capVnd }) =>
              capVnd === null ? { id: alias } : { id: alias, cap: capVnd },
            ),
          },
    interests: Object.fromEntries(
      participants.map(({ alias, interests }) => [alias, interests]),
    ),
  };
}

export function scoreWithEval(
  cases: readonly EvalCase[],
  data = publishedData,
): EvalViolation[] {
  return withTempDir((dir) => {
    const requests = join(dir, "requests.jsonl");
    const plans = join(dir, "plans.jsonl");
    const report = join(dir, "report.json");
    writeJsonl(requests, cases.map(toRequestLine));
    writeJsonl(plans, cases.map(toPlanLine));
    runEval({ data, requests, plans, report });
    return readViolations(report);
  });
}

const toRequestLine = ({ request }: EvalCase) => request;

// A tool log is not part of these checks, so the counters are placeholders.
const toPlanLine = ({ request, stops, perPersonCost }: EvalCase) => ({
  requestId: request.id,
  stops,
  perPersonCost,
  toolCalls: 0,
  seconds: 1,
});

export interface EvalToolProblem {
  readonly call: number | null; // seq of the call
  readonly message: string;
}

// The request every tool call below belongs to: a group of m1 and m2, the
// same members as the session in tool-session.ts.
const toolRequest = {
  id: "t01",
  asOf: "2026-12-14",
  dates: ["2026-12-15"],
  hours: { from: "08:00", to: "20:00" },
  startingPoint: "p014",
  budget: {
    kind: "group",
    total: 500000,
    members: [{ id: "m1" }, { id: "m2" }],
  },
  interests: { m1: [], m2: [] },
};

// The calls eval.mjs counts as having the wrong structure. Each call is one
// line of tool-log.jsonl, with seq from 1 in the order given.
export function toolProblemsWithEval(
  calls: readonly ToolCall[],
): EvalToolProblem[] {
  return withTempDir((dir) => {
    const requests = join(dir, "requests.jsonl");
    const plans = join(dir, "plans.jsonl");
    const tools = join(dir, "tool-log.jsonl");
    const report = join(dir, "report.json");
    writeJsonl(requests, [toolRequest]);
    writeJsonl(plans, [emptyPlan(calls.length)]);
    writeJsonl(tools, calls.map(toToolLine));
    runEval({ data: publishedData, requests, plans, tools, report });
    return readToolProblems(report);
  });
}

const emptyPlan = (toolCalls: number) => ({
  requestId: toolRequest.id,
  stops: [],
  perPersonCost: { m1: 0, m2: 0 },
  toolCalls,
  seconds: 1,
});

const toToolLine = ({ tool, args }: ToolCall, index: number) => ({
  requestId: toolRequest.id,
  seq: index + 1,
  tool,
  args,
});

function readToolProblems(report: string): EvalToolProblem[] {
  const parsed = JSON.parse(readFileSync(report, "utf8")) as {
    toolProblems: EvalToolProblem[];
  };
  return parsed.toolProblems;
}

interface EvalFiles {
  readonly data: string;
  readonly requests: string;
  readonly plans: string;
  readonly tools?: string; // tool-log.jsonl, when the check needs one
  readonly report: string; // where eval.mjs writes its JSON report
}

function runEval({ data, requests, plans, tools, report }: EvalFiles): void {
  const toolArgs = tools === undefined ? [] : ["--tools", tools];
  const args = [
    ...["--data", data, "--requests", requests],
    ...["--plans", plans, ...toolArgs, "--json", report],
  ];
  const run = spawnSync(process.execPath, [evalScript, ...args], {
    encoding: "utf8",
  });
  // eval.mjs exits 1 for any violation, and also without a tool log.
  if (run.status !== 0 && run.status !== 1) throw new Error(run.stderr);
}

function readViolations(report: string): EvalViolation[] {
  const parsed = JSON.parse(readFileSync(report, "utf8")) as {
    violations: EvalViolation[];
  };
  return parsed.violations;
}

export function writeJsonl(path: string, lines: readonly unknown[]): void {
  writeFileSync(path, lines.map((line) => JSON.stringify(line)).join("\n"));
}

export function withTempDir<T>(use: (dir: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), "travel-eval-"));
  try {
    return use(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
