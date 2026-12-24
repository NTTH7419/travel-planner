// One schedule, made by the agent or by hand. Confirmation 2: the owner
// reviews it and each member's spending, edits it and presses Save. Only Save
// shares it; from then on any member may edit it here too. The backend
// validates whatever is sent, every time.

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
  type PlanEvent,
  type Proposal,
  type Trip,
} from "../api";
import { DayConditions, type Forecast } from "../components/day-conditions";
import { Problem } from "../components/problem";
import { SaveConflict } from "../components/save-conflict";
import { ScheduleEditor, type Menus } from "../components/schedule-editor";
import { money } from "../format";
import { memberNames } from "../members";
import { editable, localOf, requestStops, type EditStop } from "../schedule";
import type { Route } from "./+types/plan";

export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  const plan = await load<Plan>(`/v2/plans/${params.planId}`);
  const forecast = forecastOf(plan);
  const [trip, nameOf, runId, menus] = await Promise.all([
    load<Trip>(`/v1/trips/${plan.tripId}`),
    memberNames(plan.tripId),
    runIdOf(plan),
    menusOf(plan),
  ]);
  return { plan, trip, nameOf, menus, forecast, runId };
}

async function menusOf(plan: Plan): Promise<Menus> {
  const placeIds = [...new Set(plan.stops.map(({ placeId }) => placeId))];
  const details = await Promise.all(
    placeIds.map((id) =>
      load<PlaceDetail>(`/v1/places/${encodeURIComponent(id)}`),
    ),
  );
  return Object.fromEntries(details.map((place) => [place.id, place.menu]));
}

// Only the plan's own days: the trip may have moved since. An empty plan has
// none yet, so it shows the trip's.
async function forecastOf(plan: Plan): Promise<Forecast | null> {
  const forecast = await loadForecast(plan.tripId);
  if (plan.stops.length === 0) return forecast;
  const dates = new Set(
    plan.stops.map(({ startsAt }) => localOf(startsAt).slice(0, 10)),
  );
  const days = forecast?.days.filter(({ date }) => dates.has(date)) ?? [];
  if (days.length === 0) return null;
  return { days };
}

// The run behind the plan, for the link to its trace: whoever sees the plan
// may open it. Plans older than the events name it only to their owner.
async function runIdOf(plan: Plan): Promise<number | null> {
  if (plan.proposalId === null) return null;
  const events = await api<{ items: PlanEvent[] }>(
    `/v2/plans/${plan.id}/events`,
  ).catch(() => ({ items: [] }));
  const known = events.items.find(({ runId }) => runId !== null)?.runId;
  if (known) return known;
  return api<Proposal>(`/v1/proposals/${plan.proposalId}`).then(
    ({ runId }) => runId,
    () => null,
  );
}

interface SaveRequest {
  key: string;
  revision: number;
  stops: unknown[];
}

export async function clientAction({
  request,
  params,
}: Route.ClientActionArgs) {
  const { key, revision, stops } = (await request.json()) as SaveRequest;
  const url = `/v2/plans/${params.planId}`;
  const result = await submit(() =>
    api<Plan>(
      `${url}/save`,
      "POST",
      { revision, stops },
      { "Idempotency-Key": key },
    ),
  );
  if (result.ok || !result.problem.type?.endsWith("/revision-conflict")) {
    return result;
  }
  const current = await load<Plan>(url);
  return { ...result, conflict: { current, menus: await menusOf(current) } };
}

export default function PlanPage({
  loaderData,
  actionData,
}: Route.ComponentProps) {
  const { trip, nameOf, forecast, runId } = loaderData;
  // The version being edited. It changes only on Save or when the user takes
  // another version, never because the page loaded newer data by itself:
  // that would hide a conflict.
  const [plan, setPlan] = useState(loaderData.plan);
  const [stops, setStops] = useState(() => editable(loaderData.plan.stops));
  const [menus, setMenus] = useState(loaderData.menus);
  const [conflict, setConflict] = useState<Plan>();
  // One key per content: sending the same Save again replays it.
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [answered, setAnswered] = useState<typeof actionData>();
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
  const take = (version: Plan) => {
    setPlan(version);
    change(editable(version.stops));
    setConflict(undefined);
  };

  if (actionData !== answered) {
    setAnswered(actionData);
    if (actionData?.ok) {
      take(actionData.value);
    } else if (actionData && "conflict" in actionData) {
      const { current, menus: theirs } = actionData.conflict;
      setMenus((known) => ({ ...known, ...theirs }));
      setConflict(current);
    }
  }

  const send = (revision: number, withKey: string) =>
    submitJson(
      { key: withKey, revision, stops: requestStops(stops) },
      { method: "post", encType: "application/json" },
    );
  const saveMine = (current: Plan) => {
    const fresh = crypto.randomUUID();
    setPlan(current);
    setKey(fresh);
    setConflict(undefined);
    void send(current.revision, fresh);
  };

  const saved = plan.status === "saved";
  const unchanged =
    JSON.stringify(stops) === JSON.stringify(editable(plan.stops));
  const audience = trip.groupId === null ? "you" : "the group";

  return (
    <>
      <h1>
        {saved
          ? trip.groupId === null
            ? "Your plan"
            : "The group's plan"
          : plan.mode === "manual"
            ? "Plan it yourself"
            : "Review the schedule"}
      </h1>
      {saved ? (
        <p role="status">
          Saved for {audience} (revision {plan.revision}
          {plan.updatedBy !== null && `, by ${nameOf(plan.updatedBy)}`}).
          {trip.groupId !== null && " Any member may edit it."}
        </p>
      ) : (
        <p>
          This is a private draft. The group sees nothing until you press Save,
          and Save checks the whole schedule again.
        </p>
      )}
      {plan.warning && (
        <p className="warning" role="alert">
          {plan.warning.detail}{" "}
          {!saved && "The plan is still a private draft until you press Save."}
        </p>
      )}

      <p className="subtitle">
        {runId !== null && (
          <>
            <Link to={`/runs/${runId}/trace`}>Trace of run {runId}</Link>
            {" · "}
          </>
        )}
        <Link to={`/plans/${plan.id}/events`}>Events of this plan</Link>
        {saved && (
          <>
            {" · "}
            <Link to={`/plans/${plan.id}/reports`}>
              Report a problem with a stop
            </Link>
          </>
        )}
      </p>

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
      <ul>
        {trip.days.map((day) => (
          <li key={day.date}>
            {day.date}: {day.startTime} to {day.endTime}, from{" "}
            {placeName(day.startPlaceId)}
          </li>
        ))}
      </ul>
      {plan.mode === "agent" && (
        <p className="subtitle">
          The agent plans with the normal adult ticket. If everyone may use a
          cheaper one, such as a student ticket, choose it in the stop&apos;s
          list.
        </p>
      )}
      <ScheduleEditor
        stops={stops}
        onChange={change}
        menus={menus}
        onMenu={(placeId, menu) =>
          setMenus((known) => ({ ...known, [placeId]: menu }))
        }
        days={trip.days}
        userIds={plan.memberCosts.map(({ userId }) => userId)}
        nameOf={nameOf}
        placeName={placeName}
      />

      {conflict ? (
        <SaveConflict
          current={conflict}
          mine={stops}
          nameOf={nameOf}
          placeName={placeName}
          itemName={itemName}
          busy={busy}
          onTakeTheirs={() => take(conflict)}
          onSaveMine={() => saveMine(conflict)}
        />
      ) : (
        <>
          <Problem
            problem={
              actionData?.ok === false && !("conflict" in actionData)
                ? actionData.problem
                : undefined
            }
          />
          <div className="row">
            <button
              type="button"
              className="primary"
              disabled={busy || (saved && unchanged)}
              onClick={() => void send(plan.revision, key)}
            >
              {busy
                ? "Checking…"
                : !saved
                  ? "Save and share"
                  : unchanged
                    ? "Saved"
                    : "Save changes"}
            </button>
          </div>
        </>
      )}
    </>
  );
}
