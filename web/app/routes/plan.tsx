// Confirmation 2: the owner reviews the schedule and each member's spending,
// may change times, remove stops or change items, and presses Save. Only
// Save shares the plan; the backend validates whatever is sent, every time.

import { useState } from "react";
import { Link, useNavigation, useSubmit } from "react-router";
import places from "virtual:place-names";
import {
  api,
  load,
  loadForecast,
  submit,
  type Plan,
  type PlaceDetail,
  type Proposal,
} from "../api";
import { DayConditions, type Forecast } from "../components/day-conditions";
import { Problem } from "../components/problem";
import { money } from "../format";
import { memberNames } from "../members";
import type { Route } from "./+types/plan";

export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  const plan = await load<Plan>(`/v2/plans/${params.planId}`);
  const placeIds = [...new Set(plan.stops.map(({ placeId }) => placeId))];
  const forecast = forecastOf(plan);
  const [nameOf, runId, details] = await Promise.all([
    memberNames(plan.tripId),
    runIdOf(plan),
    Promise.all(
      placeIds.map((id) =>
        load<PlaceDetail>(`/v1/places/${encodeURIComponent(id)}`),
      ),
    ),
  ]);
  const menus = Object.fromEntries(
    details.map((place) => [place.id, place.menu]),
  );
  return { plan, nameOf, menus, forecast, runId };
}

// Only the plan's own days: the trip may have moved since.
async function forecastOf(plan: Plan): Promise<Forecast | null> {
  const forecast = await loadForecast(plan.tripId);
  const dates = new Set(
    plan.stops.map(({ startsAt }) => localOf(startsAt).slice(0, 10)),
  );
  const days = forecast?.days.filter(({ date }) => dates.has(date)) ?? [];
  if (days.length === 0) return null;
  return { days };
}

// The run behind the plan, for the link to its trace. Only the owner may open
// the proposal that names it; anyone else sees no link.
function runIdOf(plan: Plan): Promise<number | null> {
  return api<Proposal>(`/v1/proposals/${plan.proposalId}`).then(
    ({ runId }) => runId,
    () => null,
  );
}

interface SaveRequest {
  key: string;
  stops: unknown[];
}

export async function clientAction({
  request,
  params,
}: Route.ClientActionArgs) {
  const { key, stops } = (await request.json()) as SaveRequest;
  return submit(() =>
    api<Plan>(
      `/v2/plans/${params.planId}/save`,
      "POST",
      { stops },
      {
        "Idempotency-Key": key,
      },
    ),
  );
}

// Times are shown and edited in Ho Chi Minh City time, sent in UTC.
const OFFSET_MS = 7 * 60 * 60 * 1000;
const localOf = (utc: string) =>
  new Date(Date.parse(utc) + OFFSET_MS).toISOString();
const utcOf = (date: string, time: string) =>
  new Date(Date.parse(`${date}T${time}:00.000Z`) - OFFSET_MS).toISOString();

// Types, not interfaces: useSubmit takes them as JSON values.
type EditLine = {
  itemId: string;
  qty: number;
  forUserIds: number[];
};

interface EditStop {
  placeId: string;
  date: string;
  start: string;
  end: string;
  items: EditLine[];
}

function editable(plan: Plan): EditStop[] {
  return plan.stops.map((stop) => {
    const start = localOf(stop.startsAt);
    const end = localOf(stop.endsAt);
    return {
      placeId: stop.placeId,
      date: start.slice(0, 10),
      start: start.slice(11, 16),
      end:
        end.slice(0, 10) === start.slice(0, 10) ? end.slice(11, 16) : "24:00",
      items: stop.items.map(({ itemId, qty, forUserIds }) => ({
        itemId,
        qty,
        forUserIds,
      })),
    };
  });
}

function body(stops: EditStop[]) {
  return stops.map((stop) => ({
    placeId: stop.placeId,
    startsAt: utcOf(stop.date, stop.start),
    // 24:00 is the next midnight.
    endsAt:
      stop.end === "24:00"
        ? new Date(
            Date.parse(utcOf(stop.date, "00:00")) + 86_400_000,
          ).toISOString()
        : utcOf(stop.date, stop.end),
    items: stop.items,
  }));
}

export default function PlanPage({
  loaderData,
  actionData,
}: Route.ComponentProps) {
  const { nameOf, menus, forecast, runId } = loaderData;
  const plan = actionData?.ok ? actionData.value : loaderData.plan;
  const [stops, setStops] = useState(() => editable(loaderData.plan));
  // One key per content: pressing Save twice replays the same request.
  const [key, setKey] = useState(() => crypto.randomUUID());
  const submitJson = useSubmit();
  const busy = useNavigation().state !== "idle";
  const placeName = (id: string) =>
    places.find((place) => place.id === id)?.name ?? id;
  const itemName = (placeId: string, itemId: string) =>
    menus[placeId]?.find((item) => item.itemId === itemId)?.name ?? itemId;

  const change = (next: EditStop[]) => {
    setStops(next);
    setKey(crypto.randomUUID());
  };
  const changeStop = (index: number, patch: Partial<EditStop>) =>
    change(
      stops.map((stop, at) => (at === index ? { ...stop, ...patch } : stop)),
    );
  const changeLine = (index: number, line: number, patch: Partial<EditLine>) =>
    changeStop(index, {
      items: stops[index]!.items.map((entry, at) =>
        at === line ? { ...entry, ...patch } : entry,
      ),
    });

  const save = () =>
    submitJson(
      { key, stops: body(stops) },
      { method: "post", encType: "application/json" },
    );

  return (
    <>
      <h1>
        {plan.status === "saved" ? "The group's plan" : "Review the schedule"}
      </h1>
      {plan.status === "draft" ? (
        <p>
          This is a private draft. The group sees nothing until you press Save,
          and Save checks the whole schedule again.
        </p>
      ) : (
        <p role="status">
          Saved and shared with the group (revision {plan.revision}).
        </p>
      )}
      {plan.warning && (
        <p className="warning" role="alert">
          {plan.warning.detail} The plan is still a private draft until you
          press Save.
        </p>
      )}

      {runId !== null && (
        <p className="subtitle">
          <Link to={`/runs/${runId}/trace`}>Trace of run {runId}</Link>
        </p>
      )}

      <h2>Weather and holidays</h2>
      <DayConditions forecast={forecast} />

      <h2>Spending</h2>
      <table>
        <thead>
          <tr>
            <th>Member</th>
            <th>Spends</th>
          </tr>
        </thead>
        <tbody>
          {plan.memberCosts.map(({ userId, costVnd }) => (
            <tr key={userId}>
              <td>{nameOf(userId)}</td>
              <td>{money(costVnd)}</td>
            </tr>
          ))}
          <tr>
            <th>Total</th>
            <th>{money(plan.totalVnd)}</th>
          </tr>
        </tbody>
      </table>
      <p className="subtitle">
        Worked out by the server from the menu prices of the last saved or built
        schedule. Edits are costed again when you press Save.
      </p>

      <h2>Schedule</h2>
      <p className="subtitle">
        The agent plans with the normal adult ticket. If everyone may use a
        cheaper one, such as a student ticket, choose it in the stop&apos;s
        list.
      </p>
      <ol className="stack">
        {stops.map((stop, index) => (
          <li key={`${stop.placeId}-${index}`}>
            <h3>
              <Link to={`/places/${stop.placeId}`}>
                {placeName(stop.placeId)}
              </Link>
            </h3>
            <div className="row">
              <label>
                {stop.date} from{" "}
                <input
                  type="time"
                  value={stop.start}
                  onChange={(event) =>
                    changeStop(index, { start: event.target.value })
                  }
                />
              </label>
              <label>
                to{" "}
                <input
                  type="time"
                  value={stop.end === "24:00" ? "23:59" : stop.end}
                  onChange={(event) =>
                    changeStop(index, { end: event.target.value })
                  }
                />
              </label>
              <button
                type="button"
                onClick={() => change(stops.filter((_, at) => at !== index))}
              >
                Remove stop
              </button>
            </div>
            <ul>
              {stop.items.map((line, at) => (
                <li key={at} className="row">
                  <select
                    value={line.itemId}
                    onChange={(event) =>
                      changeLine(index, at, { itemId: event.target.value })
                    }
                  >
                    {(menus[stop.placeId] ?? []).map((item) => (
                      <option key={item.itemId} value={item.itemId}>
                        {item.name} ({money(item.priceVnd)})
                      </option>
                    ))}
                    {!menus[stop.placeId]?.some(
                      (item) => item.itemId === line.itemId,
                    ) && (
                      <option value={line.itemId}>
                        {itemName(stop.placeId, line.itemId)}
                      </option>
                    )}
                  </select>
                  <label>
                    ×{" "}
                    <input
                      type="number"
                      min={1}
                      value={line.qty}
                      onChange={(event) =>
                        changeLine(index, at, {
                          qty: Number(event.target.value),
                        })
                      }
                    />
                  </label>
                  <span>
                    each, for {line.forUserIds.map(nameOf).join(", ")}
                  </span>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>

      <Problem
        problem={actionData?.ok === false ? actionData.problem : undefined}
      />
      <div className="row">
        <button
          type="button"
          className="primary"
          disabled={busy}
          onClick={save}
        >
          {busy
            ? "Checking…"
            : plan.status === "saved"
              ? "Save changes"
              : "Save and share"}
        </button>
      </div>
    </>
  );
}
