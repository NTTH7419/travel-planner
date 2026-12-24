// Report a problem with a stop of a saved schedule, and see what others
// reported. Whoever sees the schedule may do both.

import { Form, Link, useNavigation } from "react-router";
import places from "virtual:place-names";
import { api, load, submit, type Listed, type Plan, type Report } from "../api";
import { Problem } from "../components/problem";
import { REASONS, ReportList } from "../components/report-list";
import { memberNames } from "../members";
import { localOf } from "../schedule";
import type { Route } from "./+types/plan-reports";

export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  const url = `/v2/plans/${params.planId}`;
  const [plan, reports] = await Promise.all([
    load<Plan>(url),
    load<Listed<Report>>(`${url}/reports?pageSize=50`),
  ]);
  return { plan, reports, nameOf: await memberNames(plan.tripId) };
}

export async function clientAction({
  request,
  params,
}: Route.ClientActionArgs) {
  const form = await request.formData();
  const note = String(form.get("note") ?? "").trim();
  return submit(() =>
    api<Report>(`/v2/plans/${params.planId}/reports`, "POST", {
      revision: Number(form.get("revision")),
      stop: Number(form.get("stop")),
      reason: form.get("reason"),
      note: note === "" ? null : note,
    }),
  );
}

export default function PlanReportsPage({
  loaderData,
  actionData,
}: Route.ComponentProps) {
  const { plan, reports, nameOf } = loaderData;
  const busy = useNavigation().state !== "idle";
  return (
    <>
      <h1>Problems with schedule {plan.id}</h1>
      <p>
        <Link to={`/plans/${plan.id}`}>Back to the schedule</Link>
      </p>
      {plan.status === "saved" ? (
        <section>
          <h2>Report a problem</h2>
          {/* A new key empties the form after a report, not after an error. */}
          <Form
            method="post"
            className="stack narrow"
            key={`${plan.revision}-${reports.total}`}
          >
            <input type="hidden" name="revision" value={plan.revision} />
            <label>
              Stop
              <select name="stop">
                {plan.stops.map((stop, index) => (
                  <option key={index} value={index}>
                    {localOf(stop.startsAt).slice(0, 16).replace("T", " ")}{" "}
                    {places.find(({ id }) => id === stop.placeId)?.name ??
                      stop.placeId}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Problem
              <select name="reason">
                {Object.entries(REASONS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Note, if you like
              <textarea name="note" maxLength={500} rows={3} />
            </label>
            <button type="submit" className="primary" disabled={busy}>
              Send report
            </button>
          </Form>
          {actionData?.ok && <p role="status">Your report is in the list.</p>}
          <Problem
            problem={actionData?.ok === false ? actionData.problem : undefined}
          />
        </section>
      ) : (
        <p>Save the schedule before reporting a problem with it.</p>
      )}
      <h2>Reported problems</h2>
      <ReportList reports={reports.items} nameOf={nameOf} />
    </>
  );
}
