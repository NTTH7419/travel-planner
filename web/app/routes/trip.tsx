import { Form, Link, redirect } from "react-router";
import places from "virtual:place-names";
import {
  api,
  load,
  loadForecast,
  submit,
  type Plan,
  type Profile,
  type Proposal,
  type Trip,
} from "../api";
import { DayConditions } from "../components/day-conditions";
import { Problem } from "../components/problem";
import { tripBody, TripForm } from "../components/trip-form";
import { dates, money } from "../format";
import type { Route } from "./+types/trip";

export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  const forecast = loadForecast(params.tripId);
  const [me, trip] = await Promise.all([
    load<Profile>("/v1/me"),
    load<Trip>(`/v1/trips/${params.tripId}`),
  ]);
  return { me, trip, forecast };
}

export async function clientAction({
  request,
  params,
}: Route.ClientActionArgs) {
  const form = await request.formData();
  if (form.get("intent") === "plan") {
    // The request stays open while the agent proposes places.
    const started = await submit(() =>
      api<{ proposal: Proposal }>(`/v1/trips/${params.tripId}/runs`, "POST"),
    );
    if (started.ok) return redirect(`/proposals/${started.value.proposal.id}`);
    return { ...started, intent: "plan" as const };
  }
  if (form.get("intent") === "manual") {
    const created = await submit(() =>
      api<Plan>(`/v2/trips/${params.tripId}/plans`, "POST"),
    );
    if (created.ok) return redirect(`/plans/${created.value.id}`);
    return { ...created, intent: "manual" as const };
  }
  const body = tripBody(form);
  const saved = await submit(() =>
    api<Trip>(`/v1/trips/${params.tripId}`, "PATCH", body),
  );
  return { ...saved, intent: "edit" as const };
}

export default function TripPage({
  loaderData,
  actionData,
}: Route.ComponentProps) {
  const { me, trip, forecast } = loaderData;
  const nameOf = (id: string) =>
    places.find((place) => place.id === id)?.name ?? id;

  return (
    <>
      <h1>Trip on {dates(trip)}</h1>
      {trip.budget.mode === "group" ? (
        <p>
          A <Link to={`/groups/${trip.groupId}`}>group</Link> trip, within the
          group's total.
        </p>
      ) : (
        <p>A personal trip with {money(trip.budget.amountVnd)}.</p>
      )}
      <ul>
        {trip.days.map((day) => (
          <li key={day.date}>
            {day.date}, {day.startTime} to {day.endTime}, from{" "}
            {nameOf(day.startPlaceId)}
          </li>
        ))}
      </ul>
      <h2>Weather and holidays</h2>
      <DayConditions forecast={forecast} />
      <section>
        <h2>Plan with the agent</h2>
        <p>
          The agent proposes 8 to 12 places. You choose which to keep, then
          review the schedule. Nothing reaches the group until you press Save.
        </p>
        <Form method="post">
          <input type="hidden" name="intent" value="plan" />
          <button type="submit" className="primary">
            Propose places
          </button>
        </Form>
        {actionData?.intent === "plan" && actionData.ok === false && (
          <Problem problem={actionData.problem} />
        )}
      </section>
      <section>
        <h2>Plan it yourself</h2>
        <p>
          Start from an empty schedule and choose the places, times and items.
          Save applies the same rules, and it stays private until then.
        </p>
        <Form method="post">
          <input type="hidden" name="intent" value="manual" />
          <button type="submit">Plan it yourself</button>
        </Form>
        {actionData?.intent === "manual" && actionData.ok === false && (
          <Problem problem={actionData.problem} />
        )}
      </section>
      {trip.ownerId === me.id && (
        <section>
          <h2>Edit the trip</h2>
          <TripForm
            key={trip.id}
            mode={trip.budget.mode}
            trip={trip}
            problem={
              actionData?.intent === "edit" && actionData.ok === false
                ? actionData.problem
                : undefined
            }
            action="Save trip"
          />
          {actionData?.intent === "edit" && actionData.ok && (
            <p role="status">Trip saved.</p>
          )}
        </section>
      )}
    </>
  );
}
