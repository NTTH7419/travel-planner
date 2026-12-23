// The dashboard of the last 7 days. Open without an account: it holds totals
// only. A run's trace asks for one.

import { data, Form, Link, redirect } from "react-router";
import { percent, usd } from "../format";
import type { Route } from "./+types/ops";

interface Dashboard {
  from: string;
  to: string;
  runs: {
    started: number;
    finished: number;
    interrupted: number;
    waitingForUser: number;
  };
  plansPerHour: { hour: string; plans: number }[];
  planSeconds: { count: number; p50: number | null; p90: number | null };
  toolCalls: {
    total: number;
    judged: number;
    correct: number;
    share: number | null;
  };
  repairRounds: { total: number; runsRepaired: number };
  validator: {
    saves: number;
    refusedSaves: number;
    byCode: Record<string, number>;
  };
  stopped: {
    toolLimit: number;
    timeLimit: number;
    repairLimit: number;
    other: number;
  };
  model: {
    calls: number;
    promptTokens: number;
    completionTokens: number;
    costUsd: number;
    errors: number;
    timeouts: number;
    refusedAnswers: number;
    billedVnd: number;
    capVnd: number;
    requestsLastDay: number;
    freeRequestsPerDay: number;
  };
  slo: {
    target: number;
    withinSeconds: number;
    ended: number;
    good: number;
    ratio: number | null;
    status: "ok" | "breached" | "no-data";
    lastMissAt: string | null;
  };
  recentRuns: {
    runId: number;
    startedAt: string;
    status: string;
    seconds: number;
    toolCalls: number;
    repairRounds: number;
    warning: string | null;
    costUsd: number;
  }[];
}

const ALERTS =
  "https://github.com/NTTH7419/travel-planner/issues?q=label%3Aslo-alert";

export async function clientLoader() {
  const response = await fetch("/v1/ops/dashboard");
  if (response.ok) return (await response.json()) as Dashboard;
  throw data("The dashboard cannot be loaded right now.", {
    status: response.status,
  });
}

// "Find a run": the id a marker noted opens its trace and log lines.
export async function clientAction({ request }: Route.ClientActionArgs) {
  const form = await request.formData();
  return redirect(`/runs/${Number(form.get("runId"))}/trace`);
}

const seconds = (value: number | null) =>
  value === null ? "No plans yet" : `${value} s`;

const STATUS = {
  ok: "Met",
  breached: "Breached",
  "no-data": "Too few runs to judge",
} as const;

export default function Ops({ loaderData }: Route.ComponentProps) {
  const { runs, planSeconds, toolCalls, repairRounds, validator } = loaderData;
  const { stopped, model, slo } = loaderData;
  const busiest = Math.max(1, ...loaderData.plansPerHour.map((h) => h.plans));
  const rows: [string, string][] = [
    [
      "Runs",
      `${runs.started} started, ${runs.finished} finished, ${runs.interrupted} interrupted, ${runs.waitingForUser} waiting for the user`,
    ],
    [
      "Plan time",
      `p50 ${seconds(planSeconds.p50)}, p90 ${seconds(planSeconds.p90)}`,
    ],
    [
      "Tool calls with the correct structure",
      `${percent(toolCalls.share)} (${toolCalls.correct} of ${toolCalls.judged} recorded; ${toolCalls.total} calls in all)`,
    ],
    [
      "Repair rounds",
      `${repairRounds.total}, in ${repairRounds.runsRepaired} runs`,
    ],
    [
      "Saves the validator refused",
      `${validator.refusedSaves} of ${validator.saves}`,
    ],
    [
      "Runs stopped by a limit",
      `${stopped.toolLimit} at 12 calls, ${stopped.timeLimit} at 90 seconds, ${stopped.repairLimit} at 2 repairs`,
    ],
    ["Runs stopped for another reason", String(stopped.other)],
    [
      "Model errors",
      `${model.errors} errors, ${model.timeouts} timeouts, ${model.refusedAnswers} answers refused by the schema, in ${model.calls} calls`,
    ],
    [
      "Model spend against our cap",
      `${model.billedVnd} ₫ billed of a ${model.capVnd} ₫ cap; ${usd(model.costUsd)} at list price (${model.promptTokens} tokens in, ${model.completionTokens} out)`,
    ],
    [
      "Free model requests, last 24 hours",
      `${model.requestsLastDay} of about ${model.freeRequestsPerDay} a day`,
    ],
  ];

  return (
    <>
      <h1>Operations</h1>
      <p className="subtitle">
        {loaderData.from.slice(0, 16)} to {loaderData.to.slice(0, 16)} UTC
      </p>

      <Form method="post" className="row">
        <label>
          Run id
          <input name="runId" type="number" min="1" required />
        </label>
        <button type="submit">Open its trace and logs</button>
      </Form>

      <h2>Service level objective</h2>
      <p className={slo.status === "breached" ? "warning" : undefined}>
        {STATUS[slo.status]}: {percent(slo.ratio)} of runs ({slo.good} of{" "}
        {slo.ended}) returned a plan within {slo.withinSeconds} seconds. The
        target is {percent(slo.target)}.
        {slo.lastMissAt && ` Last miss: ${slo.lastMissAt}.`}
      </p>
      <p>
        <a href={ALERTS}>Alert history</a>
      </p>

      <h2>Metrics</h2>
      <table>
        <tbody>
          {rows.map(([name, value]) => (
            <tr key={name}>
              <th scope="row">{name}</th>
              <td>{value}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {validator.refusedSaves > 0 && (
        <>
          <h3>Violations the validator blocked</h3>
          <ul>
            {Object.entries(validator.byCode).map(([code, count]) => (
              <li key={code}>
                {code}: {count}
              </li>
            ))}
          </ul>
        </>
      )}

      <h2>Plans per hour</h2>
      {loaderData.plansPerHour.length === 0 && <p>No plans in this time.</p>}
      <table>
        <tbody>
          {loaderData.plansPerHour.map(({ hour, plans }) => (
            <tr key={hour}>
              <th scope="row">{hour.slice(0, 16).replace("T", " ")}</th>
              <td>
                {plans} <meter max={busiest} value={plans} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>Latest runs</h2>
      <div className="wide">
        <table>
          <thead>
            <tr>
              <th>Run</th>
              <th>Started (UTC)</th>
              <th>Status</th>
              <th>Time</th>
              <th>Tools</th>
              <th>Repairs</th>
              <th>Warning</th>
              <th>List price</th>
            </tr>
          </thead>
          <tbody>
            {loaderData.recentRuns.map((run) => (
              <tr key={run.runId}>
                <td>
                  <Link to={`/runs/${run.runId}/trace`}>{run.runId}</Link>
                </td>
                <td>{run.startedAt.slice(0, 19).replace("T", " ")}</td>
                <td>{run.status}</td>
                <td>{run.seconds} s</td>
                <td>{run.toolCalls}</td>
                <td>{run.repairRounds}</td>
                <td>{run.warning ?? "–"}</td>
                <td>{usd(run.costUsd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
