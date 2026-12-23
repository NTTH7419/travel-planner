// The public holidays and rainy hours of a trip's days, and what the planner
// does about them. Shown before planning and next to the proposal.

import { Suspense } from "react";
import { Await } from "react-router";
import { hhmm } from "../format";

export interface Forecast {
  days: {
    date: string;
    holiday: string | null;
    inForecast: boolean;
    rainyHours: number[];
  }[];
}

export function DayConditions({
  forecast,
}: {
  forecast: Promise<Forecast | null>;
}) {
  return (
    <Suspense fallback={<p className="note">Loading the forecast…</p>}>
      <Await resolve={forecast}>{(loaded) => <Days forecast={loaded} />}</Await>
    </Suspense>
  );
}

function Days({ forecast }: { forecast: Forecast | null }) {
  if (!forecast)
    return <p className="note">The forecast cannot be loaded right now.</p>;
  return (
    <ul>
      {forecast.days.map((day) => (
        <li key={day.date}>
          {day.date}: {day.holiday && <strong>{day.holiday}. </strong>}
          {day.holiday &&
            "A public holiday: the agent looks for places that suit it, and opening hours may differ. "}
          {rain(day)}
        </li>
      ))}
    </ul>
  );
}

function rain(day: Forecast["days"][number]): string {
  if (!day.inForecast) return "No rain forecast yet: it covers 7 days.";
  if (day.rainyHours.length === 0)
    return "No hour with more than a 60% chance of rain.";
  const hours = day.rainyHours
    .map((hour) => `${hhmm(hour * 60)}–${hhmm((hour + 1) * 60)}`)
    .join(", ");
  return `More than a 60% chance of rain at ${hours}: no outdoor stop is planned then.`;
}
