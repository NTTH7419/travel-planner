// Picks the weather source once, at startup, from configuration: the file
// for tests and the agent command, Open-Meteo on the deployment. The model
// never chooses, and a run never switches source.

import { fileWeather } from "./weather.file.js";
import type { WeatherSource } from "./weather.model.js";
import { openMeteoWeather } from "./weather.open-meteo.js";

export type WeatherConfig =
  | { readonly source: "file"; readonly dataDir: string }
  | { readonly source: "open-meteo"; readonly fetch?: typeof fetch };

export function chooseWeather(config: WeatherConfig): WeatherSource {
  if (config.source === "file") return fileWeather(config.dataDir);
  return openMeteoWeather(config.fetch);
}
