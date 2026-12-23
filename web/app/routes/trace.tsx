// One run, step by step, and every log line it wrote. The run's id is the one
// id for both. Open to the owner, to the group after Save, and to ops viewers.

import { load } from "../api";
import { usd } from "../format";
import type { Route } from "./+types/trace";

interface Step {
  at: string;
  kind: "tool" | "model" | "repair" | "validator" | "event";
  name: string;
  durationMs: number | null;
  ok: boolean | null;
  detail: string;
  model: {
    name: string;
    promptTokens: number | null;
    completionTokens: number | null;
    costUsd: number | null;
    finishReason: string | null;
  } | null;
}

interface Trace {
  runId: number;
  planId: number | null;
  status: string;
  startedAt: string;
  toolCalls: number;
  repairRounds: number;
  seconds: number;
  warning: { detail: string } | null;
  model: {
    calls: number;
    promptTokens: number;
    completionTokens: number;
    costUsd: number;
  };
  steps: Step[];
}

interface LogLine {
  time: string;
  level: "info" | "warn" | "error";
  service: string;
  type: string;
  message: string;
}

export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  const run = `/v1/runs/${params.runId}`;
  const [trace, logs] = await Promise.all([
    load<Trace>(`${run}/trace`),
    load<{ items: LogLine[] }>(`${run}/logs`),
  ]);
  return { trace, lines: logs.items };
}

const KIND_NAMES = {
  tool: "Tool call",
  model: "Model call",
  repair: "Repair round",
  validator: "Validator",
  event: "Event",
} as const;

function result(step: Step): string {
  if (step.ok === null) return "–";
  if (step.kind === "tool") return step.ok ? "Correct" : "Wrong structure";
  if (step.kind === "validator") return step.ok ? "Passed" : "Refused";
  return step.ok ? "Answered" : "Failed";
}

function tokens(model: Step["model"]): string {
  if (!model) return "";
  if (model.promptTokens === null || model.completionTokens === null)
    return "Not reported";
  const cost = model.costUsd === null ? "" : `, ${usd(model.costUsd)}`;
  return `${model.promptTokens} in, ${model.completionTokens} out${cost}`;
}

export default function TracePage({ loaderData }: Route.ComponentProps) {
  const { trace, lines } = loaderData;
  const longest = Math.max(1, ...trace.steps.map((s) => s.durationMs ?? 0));
  return (
    <>
      <h1>Trace of run {trace.runId}</h1>
      <p>
        {trace.status}, started {trace.startedAt}. {trace.toolCalls} of 12 tool
        calls, {trace.repairRounds} of 2 repair rounds, {trace.seconds} of 90
        seconds. {trace.model.calls} model calls, {trace.model.promptTokens}{" "}
        tokens in and {trace.model.completionTokens} out,{" "}
        {usd(trace.model.costUsd)} at list price.
        {trace.planId !== null && ` Plan ${trace.planId}.`}
      </p>
      {trace.warning && <p className="warning">{trace.warning.detail}</p>}

      <div className="wide">
        <table>
          <thead>
            <tr>
              <th>Time (UTC)</th>
              <th>Step</th>
              <th>Name</th>
              <th>Duration</th>
              <th>Result</th>
              <th>Tokens</th>
              <th>Detail</th>
            </tr>
          </thead>
          <tbody>
            {trace.steps.map((step, index) => (
              <tr key={index} className={step.ok === false ? "bad" : undefined}>
                <td>{step.at.slice(11, 23)}</td>
                <td>{KIND_NAMES[step.kind]}</td>
                <td>{step.name}</td>
                <td>
                  {step.durationMs === null ? (
                    "–"
                  ) : (
                    <>
                      {step.durationMs} ms{" "}
                      <meter max={longest} value={step.durationMs} />
                    </>
                  )}
                </td>
                <td>{result(step)}</td>
                <td>{tokens(step.model)}</td>
                <td className="detail">{step.detail}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>Log lines of run {trace.runId}</h2>
      <pre className="log">
        {lines
          .map(
            (line) =>
              `${line.time} ${line.level.toUpperCase().padEnd(5)} ${line.service} run=${trace.runId} ${line.type} ${line.message}`,
          )
          .join("\n")}
      </pre>
    </>
  );
}
