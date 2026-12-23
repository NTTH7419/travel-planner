// The live forecast for the deployment, from Open-Meteo: the hourly chance of
// rain in Ho Chi Minh City, in local time, for the 7 days from asOf. fetch is
// injected, so tests never use the network.

import { z } from "zod";
import { addDays } from "../planning/clock.js";
import { fixedHoliday } from "./holidays.js";
import {
  FORECAST_DAYS,
  forecastFor,
  WeatherUnavailableError,
  type WeatherDays,
} from "./weather.forecast.js";
import type { WeatherSource } from "./weather.model.js";

const ENDPOINT = "https://api.open-meteo.com/v1/forecast";
const HO_CHI_MINH_CITY = { latitude: 10.7769, longitude: 106.7009 };
const TIMEOUT_MS = 10_000;

const responseSchema = z.object({
  hourly: z.object({
    time: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:00$/)),
    precipitation_probability: z.array(z.number().min(0).max(100).nullable()),
  }),
});
type Hourly = z.infer<typeof responseSchema>["hourly"];

export function openMeteoWeather(fetchFn: typeof fetch = fetch): WeatherSource {
  return {
    load: async (asOf, dates) => {
      const url = forecastUrl(asOf);
      const hourly = await fetchHourly(fetchFn, url);
      const days = toDays(hourly);
      const forecast = forecastFor(days, asOf, dates);
      // A holiday is known long before the 7-day forecast reaches it.
      return { ...forecast, holiday: fixedHoliday };
    },
  };
}

function forecastUrl(asOf: string): string {
  const params = new URLSearchParams({
    latitude: String(HO_CHI_MINH_CITY.latitude),
    longitude: String(HO_CHI_MINH_CITY.longitude),
    hourly: "precipitation_probability",
    timezone: "Asia/Ho_Chi_Minh",
    start_date: asOf,
    end_date: addDays(asOf, FORECAST_DAYS - 1),
  });
  return `${ENDPOINT}?${params}`;
}

// Any failure to get a usable answer is the same to a run: no forecast.
async function fetchHourly(
  fetchFn: typeof fetch,
  url: string,
): Promise<Hourly> {
  let response: Response;
  try {
    const signal = AbortSignal.timeout(TIMEOUT_MS);
    response = await fetchFn(url, { signal });
  } catch {
    throw new WeatherUnavailableError("Open-Meteo could not be reached");
  }
  if (!response.ok)
    throw new WeatherUnavailableError(`Open-Meteo answered ${response.status}`);
  const json: unknown = await response.json().catch(() => undefined);
  const parsed = responseSchema.safeParse(json);
  if (!parsed.success)
    throw new WeatherUnavailableError("Open-Meteo sent an unexpected answer");
  return parsed.data.hourly;
}

// "2026-12-14T13:00" becomes hour 13 of 14 December. Hours the answer does
// not cover stay null, so forecastFor refuses an incomplete day.
function toDays(hourly: Hourly): WeatherDays {
  const days: Record<
    string,
    { holiday: string | null; rain: (number | null)[] }
  > = {};
  hourly.time.forEach((time, n) => {
    const date = time.slice(0, 10);
    const hour = Number(time.slice(11, 13));
    days[date] ??= { holiday: fixedHoliday(date), rain: Array(24).fill(null) };
    days[date].rain[hour] = hourly.precipitation_probability[n] ?? null;
  });
  return days;
}
