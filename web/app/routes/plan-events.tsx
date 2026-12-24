// What our server recorded about a plan, from opening the request to Save:
// the times that docs/manual-vs-agent.md is worked out from.

import { Link } from "react-router";
import { load, type PlanEvent } from "../api";
import type { Route } from "./+types/plan-events";

export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  const { items } = await load<{ items: PlanEvent[] }>(
    `/v2/plans/${params.planId}/events`,
  );
  return { planId: params.planId, events: items };
}

export default function PlanEventsPage({ loaderData }: Route.ComponentProps) {
  const { planId, events } = loaderData;
  const opened = events.find(({ type }) => type === "request-opened");
  const saved = events.find(({ type }) => type === "save-accepted");
  const seconds =
    opened && saved
      ? (Date.parse(saved.at) - Date.parse(opened.at)) / 1000
      : undefined;
  const runId = events.find((event) => event.runId !== null)?.runId;
  return (
    <>
      <h1>Events of plan {planId}</h1>
      <p>
        <Link to={`/plans/${planId}`}>Back to the plan</Link>
        {runId && (
          <>
            {" · "}
            <Link to={`/runs/${runId}/trace`}>Trace of run {runId}</Link>
          </>
        )}
      </p>
      {seconds !== undefined && (
        <p>
          From opening the request to the first Save:{" "}
          <strong>{seconds.toFixed(1)} seconds</strong>.
        </p>
      )}
      {events.length === 0 && (
        <p>This plan was made before its events were recorded.</p>
      )}
      <pre className="log">
        {events.map((event) => JSON.stringify(event)).join("\n")}
      </pre>
    </>
  );
}
