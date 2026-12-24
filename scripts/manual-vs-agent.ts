// Prints the result table of docs/manual-vs-agent.md from the recorded events:
//   npm run compare:modes
//
// requests.json names the two plans of each request; events.jsonl holds the
// lines of GET /v2/plans/{id}/events for all of them, unchanged. A request
// without both plans is listed as not measured; a named plan whose events are
// missing stops the script.

import { readFileSync } from "node:fs";
import {
  eventsOfPlan,
  median,
  timeOf,
} from "../src/observability/mode-times.js";
import type { StoredPlanEvent } from "../src/plans/plan-events.js";

interface Request {
  id: string;
  first: "agent" | "manual";
  agentPlan: number | null;
  manualPlan: number | null;
}

const folder = new URL("../docs/evidence/manual-vs-agent/", import.meta.url);
const read = (file: string) => readFileSync(new URL(file, folder), "utf8");
const requests = JSON.parse(read("requests.json")) as Request[];
const events = read("events.jsonl")
  .split("\n")
  .filter((line) => line.trim() !== "")
  .map((line) => JSON.parse(line) as StoredPlanEvent);

function measure(request: Request, mode: "agent" | "manual") {
  const planId = mode === "agent" ? request.agentPlan : request.manualPlan;
  if (planId === null) throw new Error(`${request.id}: no ${mode} plan yet`);
  try {
    return { planId, ...timeOf(mode, eventsOfPlan(planId, events)) };
  } catch (error) {
    throw new Error(`${request.id}, plan ${planId}`, { cause: error });
  }
}

const measured = requests.filter(
  ({ agentPlan, manualPlan }) => agentPlan !== null && manualPlan !== null,
);
const rows = measured.map((request) => {
  const agent = measure(request, "agent");
  const manual = measure(request, "manual");
  const opened = (id: number) => Date.parse(eventsOfPlan(id, events)[0]!.at);
  const first =
    opened(agent.planId) < opened(manual.planId) ? "agent" : "manual";
  if (first !== request.first)
    throw new Error(`${request.id}: the events say ${first} went first`);
  return { request, agent, manual, ratio: agent.seconds / manual.seconds };
});

console.log(
  "| Request | First | Agent (s) | Manual (s) | Agent ÷ manual | Violations blocked, agent / manual | Edits, agent / manual | Plans, agent / manual |",
);
console.log("| --- | --- | --- | --- | --- | --- | --- | --- |");
for (const { request, agent, manual, ratio } of rows) {
  const cells = [
    request.id,
    request.first,
    agent.seconds.toFixed(1),
    manual.seconds.toFixed(1),
    ratio.toFixed(2),
    `${agent.violations} / ${manual.violations}`,
    `${agent.edits} / ${manual.edits}`,
    `${agent.planId} / ${manual.planId}`,
  ];
  console.log(`| ${cells.join(" | ")} |`);
}

const missing = requests.filter((request) => !measured.includes(request));
console.log(
  `\nMeasured in both modes: ${measured.length} of ${requests.length}. Not measured: ${missing.map(({ id }) => id).join(", ") || "none"}`,
);
const middle = median(rows.map(({ ratio }) => ratio));
console.log(`Median of agent ÷ manual: ${middle.toFixed(3)}`);
console.log(`At most half: ${middle <= 0.5 ? "met" : "missed"}`);
const lost = rows.filter(
  ({ agent, manual, ratio }) => ratio > 1 || agent.edits > manual.edits,
);
console.log(
  `Agent slower or more edits: ${lost.map(({ request }) => request.id).join(", ") || "none"}`,
);
