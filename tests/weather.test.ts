import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { WeatherUnavailableError } from "../src/weather/weather.forecast.js";
import { fileWeather } from "../src/weather/weather.file.js";
import { publishedData } from "./eval-runner.js";

// The published weather covers 14 to 22 December 2026.
const published = JSON.parse(
  readFileSync(join(publishedData, "weather.json"), "utf8"),
) as { days: Record<string, { holiday: string | null; rain: unknown[] }> };

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

// A data folder holding only the given weather.json text.
function folderWith(weather: unknown): string {
  const dir = mkdtempSync(join(tmpdir(), "travel-weather-"));
  dirs.push(dir);
  const text = typeof weather === "string" ? weather : JSON.stringify(weather);
  writeFileSync(join(dir, "weather.json"), text);
  return dir;
}

const unavailable = (promise: Promise<unknown>) =>
  expect(promise).rejects.toBeInstanceOf(WeatherUnavailableError);

describe("fileWeather", () => {
  it("reads the published weather.json", async () => {
    const forecast = await fileWeather(publishedData).load("2026-12-14", [
      "2026-12-14",
      "2026-12-15",
    ]);
    const expected = published.days["2026-12-14"]!.rain[13];
    expect(forecast.rainChance("2026-12-14", 13)).toBe(expected);
    expect(forecast.holiday("2026-12-14")).toBeNull();
  });

  it("refuses a requested date inside the window that is missing", async () => {
    // asOf 20 December: the 23rd is day 4 of the window, and not in the file.
    const source = fileWeather(publishedData);
    await unavailable(source.load("2026-12-20", ["2026-12-23"]));
  });

  it("accepts a missing date beyond the window", async () => {
    // The 25th is 11 days after asOf: no forecast is expected.
    const forecast = await fileWeather(publishedData).load("2026-12-14", [
      "2026-12-25",
    ]);
    expect(forecast.rainChance("2026-12-25", 9)).toBeNull();
  });

  it("refuses a missing hour inside the window", async () => {
    const gap = structuredClone(published);
    gap.days["2026-12-14"]!.rain[9] = null;
    const source = fileWeather(folderWith(gap));
    await unavailable(source.load("2026-12-14", ["2026-12-14"]));
  });

  it("refuses a day without 24 hours", async () => {
    const short = structuredClone(published);
    short.days["2026-12-14"]!.rain.pop();
    const source = fileWeather(folderWith(short));
    await unavailable(source.load("2026-12-14", ["2026-12-14"]));
  });

  it("refuses a chance outside 0 to 100", async () => {
    const odd = structuredClone(published);
    odd.days["2026-12-14"]!.rain[9] = 101;
    const source = fileWeather(folderWith(odd));
    await unavailable(source.load("2026-12-14", ["2026-12-14"]));
  });

  it("refuses a file that is not JSON", async () => {
    const source = fileWeather(folderWith("{ not json"));
    await unavailable(source.load("2026-12-14", ["2026-12-14"]));
  });

  it("reads a holiday", async () => {
    const holiday = structuredClone(published);
    holiday.days["2026-12-14"]!.holiday = "Test holiday";
    const forecast = await fileWeather(folderWith(holiday)).load("2026-12-14", [
      "2026-12-14",
    ]);
    expect(forecast.holiday("2026-12-14")).toBe("Test holiday");
  });
});
