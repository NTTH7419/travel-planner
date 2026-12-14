// weather.json from a data folder, for tests and the agent command. It is
// read on every load, so a run always sees the file as it is.

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { localDateSchema } from "../planning/plan.schema.js";
import {
  forecastFor,
  WeatherUnavailableError,
  type WeatherDays,
} from "./weather.forecast.js";
import type { WeatherSource } from "./weather.model.js";

const chance = z.number().min(0).max(100).nullable();

const weatherFileSchema = z.object({
  days: z.record(
    localDateSchema,
    z.object({
      holiday: z.string().nullable(),
      rain: z.array(chance).length(24),
    }),
  ),
});

export function fileWeather(dataDir: string): WeatherSource {
  const path = join(dataDir, "weather.json");
  return {
    load: async (asOf, dates) => {
      const days = await readWeatherFile(path);
      return forecastFor(days, asOf, dates);
    },
  };
}

async function readWeatherFile(path: string): Promise<WeatherDays> {
  const text = await readFile(path, "utf8");
  const json = parseJson(text);
  const parsed = weatherFileSchema.safeParse(json);
  if (!parsed.success)
    throw new WeatherUnavailableError(`${path} is not a valid weather file`);
  return parsed.data.days;
}

// Malformed JSON is an invalid file, like any other shape error.
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
