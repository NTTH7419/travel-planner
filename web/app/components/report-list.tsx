// Reported stops, each with the log of what made the plan: the agent run's
// trace, or the plan's own events when it was made by hand.

import { Link } from "react-router";
import places from "virtual:place-names";
import type { Report } from "../api";
import type { NameOf } from "../members";
import { localOf } from "../schedule";

export const REASONS: Record<Report["reason"], string> = {
  closed: "It was closed",
  "wrong-price": "The price is wrong",
  "too-far": "It is too far",
  "not-a-fit": "It does not suit us",
};

const localTime = (utc: string) => localOf(utc).slice(0, 16).replace("T", " ");

export function ReportList({
  reports,
  nameOf,
}: {
  reports: Report[];
  nameOf: NameOf;
}) {
  if (reports.length === 0) return <p>No problem has been reported.</p>;
  return (
    <div className="wide">
      <table>
        <thead>
          <tr>
            <th>Reported</th>
            <th>Schedule</th>
            <th>Stop</th>
            <th>Problem</th>
            <th>By</th>
            <th>Log</th>
          </tr>
        </thead>
        <tbody>
          {reports.map((report) => (
            <tr key={report.id}>
              <td>{localTime(report.createdAt)}</td>
              <td>
                <Link to={`/plans/${report.planId}`}>
                  Schedule {report.planId}
                </Link>
                , revision {report.planRevision}
              </td>
              <td>
                {places.find(({ id }) => id === report.placeId)?.name ??
                  report.placeId}
                , {localTime(report.startsAt)}
              </td>
              <td className="detail">
                {REASONS[report.reason]}
                {report.note !== null && <div>{report.note}</div>}
              </td>
              <td>{nameOf(report.reporterId)}</td>
              <td>
                {report.runId === null ? (
                  <Link to={`/plans/${report.planId}/events`}>
                    Made by hand: its events
                  </Link>
                ) : (
                  <Link to={`/runs/${report.runId}/trace`}>
                    Log of run {report.runId}
                  </Link>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
