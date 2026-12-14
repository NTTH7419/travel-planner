// get_weather: the chance of rain for a day or one hour of it, and whether
// the day is a public holiday. Outside the 7-day forecast, or where the
// source has no number, it says the forecast is unavailable; it never makes
// rain up. See section 6 of docs/contract/eval.md.
//
// A wet hour is one the rain rule refuses for an outdoor stop, so the model
// does not need to know the limit to avoid it.

import { z } from "zod";
import { localDateSchema } from "../../planning/plan.schema.js";
import { RAIN_ABOVE } from "../../planning/rules/rain.js";
import { isInWindow } from "../../weather/weather.forecast.js";
import type { WeatherForecast } from "../../weather/weather.model.js";
import type { ToolResult } from "../limited-toolbox.js";
import { checkArgs, type ToolSession } from "./tool.js";

const weatherArgs = z.strictObject({
  date: localDateSchema,
  hour: z.int().min(0).max(23).optional(),
});

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);

export function getWeather(raw: unknown, session: ToolSession): ToolResult {
  const args = checkArgs(weatherArgs, raw);
  if (!args.ok) return args;
  const { date, hour } = args.value;
  const { context, forecast } = session;
  const holiday = forecast.holiday(date);
  if (!isInWindow(date, context.asOf)) {
    return { ok: true, value: { date, holiday, ...outsideWindow } };
  }
  if (hour === undefined) {
    return {
      ok: true,
      value: { date, holiday, ...dayForecast(forecast, date) },
    };
  }
  const chance = forecast.rainChance(date, hour);
  return { ok: true, value: { date, hour, holiday, ...hourForecast(chance) } };
}

const outsideWindow = {
  forecast: "unavailable",
  reason: "the forecast covers only the 7 days from the trip's asOf date",
};

const missingNumbers = {
  forecast: "unavailable",
  reason: "the weather source has no forecast for this time",
};

function dayForecast(forecast: WeatherForecast, date: string) {
  const rain = HOURS.map((hour) => forecast.rainChance(date, hour));
  if (rain.includes(null)) return missingNumbers;
  const wetHours = HOURS.filter((hour) => rain[hour]! > RAIN_ABOVE);
  return { forecast: "available", rain, wetHours };
}

function hourForecast(chance: number | null) {
  if (chance === null) return missingNumbers;
  return {
    forecast: "available",
    rainChance: chance,
    wet: chance > RAIN_ABOVE,
  };
}
