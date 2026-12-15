// Turns weather days, from a file or Open-Meteo, into the forecast one run
// reads. Inside the 7-day window every requested date must be complete: a
// missing date or hour is a data failure, never dry weather.
// See docs/contract/eval.md, section 5 (Weather).

import { daysBetween } from "../planning/clock.js";
import type { WeatherForecast } from "./weather.model.js";

export interface WeatherDay {
  readonly holiday: string | null;
  readonly rain: readonly (number | null)[]; // percent, local hours 0 to 23
}

export type WeatherDays = Readonly<Record<string, WeatherDay>>; // by date

export const FORECAST_DAYS = 7; // asOf itself is the first

// The forecast cannot cover a run, so the run must not start.
export class WeatherUnavailableError extends Error {
  override readonly name = "WeatherUnavailableError";
}

export function forecastFor(
  days: WeatherDays,
  asOf: string,
  dates: readonly string[],
): WeatherForecast {
  const needed = dates.filter((date) => isInWindow(date, asOf));
  for (const date of needed) requireComplete(days, date);
  return {
    rainChance: (date, hour) => days[date]?.rain[hour] ?? null,
    holiday: (date) => days[date]?.holiday ?? null,
  };
}

// Whether a date has a forecast at all: asOf and the six days after it.
// Extra dates in a weather file do not widen the window.
export function isInWindow(date: string, asOf: string): boolean {
  const offset = daysBetween(asOf, date);
  return offset >= 0 && offset < FORECAST_DAYS;
}

function requireComplete(days: WeatherDays, date: string): void {
  const day = days[date];
  if (!day) throw new WeatherUnavailableError(`No forecast for ${date}`);
  const missing = day.rain.findIndex((chance) => chance === null);
  if (day.rain.length !== 24 || missing !== -1)
    throw new WeatherUnavailableError(`The forecast for ${date} is incomplete`);
}
