import { useState } from "react";
import { Form, useNavigation } from "react-router";
import places from "virtual:place-names";
import type { FormProblem, Trip, TripDay } from "../api";
import { amountFrom } from "../format";
import { Problem } from "./problem";

const NEW_DAY: TripDay = {
  date: "",
  startTime: "09:00",
  endTime: "18:00",
  startPlaceId: "",
};

// The form posts its days as one JSON field, because a day is a small object.
export function tripBody(form: FormData) {
  const isGroup = form.get("mode") === "group";
  return {
    budget: isGroup
      ? { mode: "group" }
      : { mode: "individual", amountVnd: amountFrom(form.get("amountVnd")) },
    days: JSON.parse(String(form.get("days"))) as TripDay[],
  };
}

export function TripForm({
  mode,
  trip,
  problem,
  action,
}: {
  mode: "individual" | "group";
  trip?: Trip;
  problem: FormProblem | undefined;
  action: string;
}) {
  const [days, setDays] = useState<TripDay[]>(
    () =>
      trip?.days.map(({ date, startTime, endTime, startPlaceId }) => ({
        date,
        startTime,
        endTime,
        startPlaceId,
      })) ?? [NEW_DAY],
  );
  const busy = useNavigation().state !== "idle";
  const change = (index: number, part: Partial<TripDay>) =>
    setDays(days.map((day, i) => (i === index ? { ...day, ...part } : day)));

  return (
    <Form method="post" className="stack">
      <input type="hidden" name="mode" value={mode} />
      <input type="hidden" name="days" value={JSON.stringify(days)} />
      {mode === "individual" && (
        <label>
          Budget for the whole trip (₫)
          <input
            name="amountVnd"
            type="number"
            min="0"
            step="1"
            required
            defaultValue={
              trip?.budget.mode === "individual" ? trip.budget.amountVnd : ""
            }
          />
        </label>
      )}
      {days.map((day, index) => (
        <fieldset key={index} className="row">
          <legend>Day {index + 1}</legend>
          <label>
            Date
            <input
              type="date"
              required
              value={day.date}
              onChange={(event) => change(index, { date: event.target.value })}
            />
          </label>
          <label>
            From
            <input
              type="time"
              required
              value={day.startTime}
              onChange={(event) =>
                change(index, { startTime: event.target.value })
              }
            />
          </label>
          <label>
            To
            {/* A time input cannot show 24:00, so midnight shows as 00:00. */}
            <input
              type="time"
              required
              value={day.endTime === "24:00" ? "00:00" : day.endTime}
              onChange={(event) =>
                change(index, {
                  endTime:
                    event.target.value === "00:00"
                      ? "24:00"
                      : event.target.value,
                })
              }
            />
          </label>
          <label>
            Starting point
            <select
              required
              value={day.startPlaceId}
              onChange={(event) =>
                change(index, { startPlaceId: event.target.value })
              }
            >
              <option value="">Choose a place</option>
              {places.map((place) => (
                <option key={place.id} value={place.id}>
                  {place.name} ({place.district})
                </option>
              ))}
            </select>
          </label>
          {days.length > 1 && (
            <button
              type="button"
              onClick={() => setDays(days.filter((_, i) => i !== index))}
            >
              Remove day {index + 1}
            </button>
          )}
        </fieldset>
      ))}
      <div className="row">
        <button
          type="button"
          onClick={() => setDays([...days, { ...days.at(-1)!, date: "" }])}
        >
          Add a day
        </button>
        <button type="submit" className="primary" disabled={busy}>
          {action}
        </button>
      </div>
      <Problem problem={problem} />
    </Form>
  );
}
