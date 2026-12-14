import { Link } from "react-router";
import places from "virtual:place-names";
import { api, load, submit, type Profile, type Trip } from "../api";
import { tripBody, TripForm } from "../components/trip-form";
import { dates, money } from "../format";
import type { Route } from "./+types/trip";

export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  const [me, trip] = await Promise.all([
    load<Profile>("/v1/me"),
    load<Trip>(`/v1/trips/${params.tripId}`),
  ]);
  return { me, trip };
}

export async function clientAction({
  request,
  params,
}: Route.ClientActionArgs) {
  const body = tripBody(await request.formData());
  return submit(() => api<Trip>(`/v1/trips/${params.tripId}`, "PATCH", body));
}

export default function TripPage({
  loaderData,
  actionData,
}: Route.ComponentProps) {
  const { me, trip } = loaderData;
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
      {trip.ownerId === me.id && (
        <section>
          <h2>Edit the trip</h2>
          <TripForm
            key={trip.id}
            mode={trip.budget.mode}
            trip={trip}
            problem={actionData?.ok === false ? actionData.problem : undefined}
            action="Save trip"
          />
          {actionData?.ok && <p role="status">Trip saved.</p>}
        </section>
      )}
    </>
  );
}
