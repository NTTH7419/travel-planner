import { describe, expect, it } from "vitest";
import { chooseWeather } from "../src/weather/weather.source.js";
import { publishedData } from "./eval-runner.js";

describe("chooseWeather", () => {
  it("reads the file for a file configuration", async () => {
    const source = chooseWeather({ source: "file", dataDir: publishedData });
    const forecast = await source.load("2026-12-14", ["2026-12-14"]);
    expect(forecast.rainChance("2026-12-14", 0)).not.toBeNull();
  });

  it("asks Open-Meteo for an Open-Meteo configuration", async () => {
    const urls: string[] = [];
    const fetchFn = ((url: string) => {
      urls.push(url);
      return Promise.resolve(new Response("{}"));
    }) as typeof fetch;
    const source = chooseWeather({ source: "open-meteo", fetch: fetchFn });
    await source.load("2026-12-14", ["2026-12-14"]).catch(() => undefined);
    expect(urls[0]).toMatch(/^https:\/\/api\.open-meteo\.com\//);
  });
});
