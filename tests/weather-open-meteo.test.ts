import { describe, expect, it } from "vitest";
import { addDays } from "../src/planning/clock.js";
import { WeatherUnavailableError } from "../src/weather/weather.forecast.js";
import { openMeteoWeather } from "../src/weather/weather.open-meteo.js";

// An Open-Meteo answer for `days` days from `start`, where the chance of rain
// at each hour equals the hour, so 13:00 is 13%.
function answer(start: string, days = 7) {
  const time: string[] = [];
  const precipitation_probability: (number | null)[] = [];
  for (let day = 0; day < days; day += 1)
    for (let hour = 0; hour < 24; hour += 1) {
      const date = addDays(start, day);
      time.push(`${date}T${String(hour).padStart(2, "0")}:00`);
      precipitation_probability.push(hour);
    }
  return { hourly: { time, precipitation_probability } };
}

// A fetch that records the URL it was asked for and answers with `reply`.
function fakeFetch(reply: () => Promise<Response>) {
  const urls: string[] = [];
  const fetchFn = ((url: string) => {
    urls.push(url);
    return reply();
  }) as typeof fetch;
  return { fetchFn, urls };
}

const json =
  (body: unknown, status = 200) =>
  () =>
    Promise.resolve(new Response(JSON.stringify(body), { status }));

const unavailable = (promise: Promise<unknown>) =>
  expect(promise).rejects.toBeInstanceOf(WeatherUnavailableError);

describe("openMeteoWeather", () => {
  it("asks for 7 days of hourly rain in local time", async () => {
    const { fetchFn, urls } = fakeFetch(json(answer("2026-12-14")));
    await openMeteoWeather(fetchFn).load("2026-12-14", ["2026-12-14"]);
    const params = new URL(urls[0]!).searchParams;
    expect(params.get("hourly")).toBe("precipitation_probability");
    expect(params.get("timezone")).toBe("Asia/Ho_Chi_Minh");
    expect(params.get("start_date")).toBe("2026-12-14");
    expect(params.get("end_date")).toBe("2026-12-20");
  });

  it("reads each local hour of each date", async () => {
    const { fetchFn } = fakeFetch(json(answer("2026-12-14")));
    const forecast = await openMeteoWeather(fetchFn).load("2026-12-14", [
      "2026-12-14",
      "2026-12-20",
    ]);
    expect(forecast.rainChance("2026-12-14", 13)).toBe(13);
    expect(forecast.rainChance("2026-12-20", 0)).toBe(0);
    expect(forecast.holiday("2026-12-14")).toBeNull();
  });

  it("marks a fixed public holiday", async () => {
    const { fetchFn } = fakeFetch(json(answer("2026-12-29")));
    const forecast = await openMeteoWeather(fetchFn).load("2026-12-29", [
      "2027-01-01",
    ]);
    expect(forecast.holiday("2027-01-01")).toBe("New Year's Day");
  });

  it("knows a holiday before the 7-day forecast reaches it", async () => {
    const { fetchFn } = fakeFetch(json(answer("2026-12-23")));
    const forecast = await openMeteoWeather(fetchFn).load("2026-12-23", [
      "2027-01-01",
    ]);
    expect(forecast.holiday("2027-01-01")).toBe("New Year's Day");
    expect(forecast.rainChance("2027-01-01", 9)).toBeNull();
  });

  it("refuses an answer that stops before a requested date", async () => {
    const { fetchFn } = fakeFetch(json(answer("2026-12-14", 6)));
    const source = openMeteoWeather(fetchFn);
    await unavailable(source.load("2026-12-14", ["2026-12-20"]));
  });

  it("refuses an hour with no chance of rain", async () => {
    const body = answer("2026-12-14");
    body.hourly.precipitation_probability[9] = null;
    const source = openMeteoWeather(fakeFetch(json(body)).fetchFn);
    await unavailable(source.load("2026-12-14", ["2026-12-14"]));
  });

  it("refuses an error status", async () => {
    const source = openMeteoWeather(fakeFetch(json({}, 503)).fetchFn);
    await unavailable(source.load("2026-12-14", ["2026-12-14"]));
  });

  it("refuses an answer of the wrong shape", async () => {
    const source = openMeteoWeather(fakeFetch(json({ hourly: {} })).fetchFn);
    await unavailable(source.load("2026-12-14", ["2026-12-14"]));
  });

  it("refuses when the network fails", async () => {
    const down = () => Promise.reject(new TypeError("fetch failed"));
    const source = openMeteoWeather(fakeFetch(down).fetchFn);
    await unavailable(source.load("2026-12-14", ["2026-12-14"]));
  });
});
