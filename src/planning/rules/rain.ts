// No outdoor stop in an hour with a chance of rain above 60%; 60 passes. A
// stop touches the hours it covers from its start up to, not including, its
// end, so one ending at 13:00 does not touch the 13:00 hour. Dates beyond the
// 7-day forecast are not checked; every other rule still applies to them.

import { daysBetween, minuteOf } from "../clock.js";
import type { PlanStop } from "../plan.schema.js";
import { rain } from "../violations.js";
import type { WeatherForecast } from "../../weather/weather.model.js";
import type { Rule } from "./rule.js";

const RAIN_ABOVE = 60; // percent
const FORECAST_DAYS = 7; // asOf itself is the first

export const rainViolations: Rule = ({ stops, context, catalog, forecast }) =>
  stops.flatMap((stop, i) => {
    const place = catalog.place(stop.place);
    // An unknown place has its own fault, and no setting to check.
    if (place?.indoorOutdoor !== "outdoor") return [];
    if (!inForecast(stop.date, context.asOf)) return [];
    const wetHours = wetHoursOf(stop, forecast);
    if (wetHours.length === 0) return [];
    return [rain(i, place.id, wetHours)];
  });

function inForecast(date: string, asOf: string): boolean {
  const offset = daysBetween(asOf, date);
  return offset >= 0 && offset < FORECAST_DAYS;
}

// The hours from the stop's start up to its end: 12:30-13:30 touches 12 and 13.
function hoursTouched(stop: PlanStop): number[] {
  const startMinute = minuteOf(stop.start);
  const endMinute = minuteOf(stop.end);
  const first = Math.floor(startMinute / 60);
  const last = Math.ceil(endMinute / 60) - 1;
  const count = last - first + 1;
  return Array.from({ length: count }, (_, n) => first + n);
}

// The hours of the stop with a chance of rain above the limit.
function wetHoursOf(stop: PlanStop, forecast: WeatherForecast): number[] {
  const hours = hoursTouched(stop);
  return hours.filter((hour) => isWet(forecast, stop.date, hour));
}

// Inside the forecast window a missing hour is a data failure, never dry. The
// weather source refuses to load such a forecast, so this is a bug.
function isWet(forecast: WeatherForecast, date: string, hour: number): boolean {
  const chance = forecast.rainChance(date, hour);
  if (chance === null) throw new Error(`No forecast for ${date} ${hour}:00`);
  return chance > RAIN_ABOVE;
}
