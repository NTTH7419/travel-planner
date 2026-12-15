import { describe, expect, it } from "vitest";
import { getWeather } from "../src/agent/tools/get-weather.js";
import type { WeatherForecast } from "../src/weather/weather.model.js";
import { expectArgsLikeEval, session } from "./tool-session.js";

// asOf is 2026-12-14, so the forecast covers 2026-12-14 to 2026-12-20.
const weather = (args: object, forecast = session.forecast) =>
  getWeather(args, { ...session, forecast });

// Rain at 61% from 15:00 to 16:59 on 2026-12-16, 60% at 14:00, and no
// number at all on 2026-12-17. 2026-12-18 is a holiday.
const fake: WeatherForecast = {
  rainChance: (date, hour) => {
    if (date === "2026-12-17") return null;
    if (date !== "2026-12-16") return 0;
    if (hour === 14) return 60;
    if (hour === 15 || hour === 16) return 61;
    return 0;
  },
  holiday: (date) => (date === "2026-12-18" ? "Test Day" : null),
};

describe("get_weather", () => {
  it("checks its arguments like the eval", () => {
    expectArgsLikeEval("get_weather", getWeather, {
      good: [
        { date: "2026-12-15" },
        { date: "2026-12-15", hour: 0 },
        { date: "2026-12-15", hour: 23 },
      ],
      bad: [
        {},
        { hour: 9 },
        { date: "2026-02-31" },
        { date: "15/12/2026" },
        { date: "2026-12-15", hour: 24 },
        { date: "2026-12-15", hour: -1 },
        { date: "2026-12-15", hour: 9.5 },
        { date: "2026-12-15", hour: "9" },
        { date: "2026-12-15", place: "p001" },
      ],
    });
  });

  it("gives every hour of a day from the published forecast", () => {
    const answer = weather({ date: "2026-12-14" });
    expect(answer).toMatchObject({
      ok: true,
      value: {
        date: "2026-12-14",
        holiday: null,
        forecast: "available",
        wetHours: [],
      },
    });
    const value = (answer as { value: { rain: number[] } }).value;
    expect(value.rain).toHaveLength(24);
    expect(value.rain[16]).toBe(59);
  });

  it("gives one hour", () => {
    expect(weather({ date: "2026-12-14", hour: 16 })).toEqual({
      ok: true,
      value: {
        date: "2026-12-14",
        hour: 16,
        holiday: null,
        forecast: "available",
        rainChance: 59,
        wet: false,
      },
    });
  });

  it("marks hours above 60% as wet, and 60% as dry", () => {
    expect(weather({ date: "2026-12-16" }, fake)).toMatchObject({
      value: { wetHours: [15, 16] },
    });
    expect(weather({ date: "2026-12-16", hour: 14 }, fake)).toMatchObject({
      value: { rainChance: 60, wet: false },
    });
    expect(weather({ date: "2026-12-16", hour: 15 }, fake)).toMatchObject({
      value: { rainChance: 61, wet: true },
    });
  });

  it("says unavailable outside the 7 days, even when the file has the day", () => {
    // weather.json has 2026-12-21 and 2026-12-22, which are outside.
    for (const date of ["2026-12-13", "2026-12-21", "2027-01-01"]) {
      for (const args of [{ date }, { date, hour: 9 }]) {
        expect(weather(args)).toMatchObject({
          ok: true,
          value: { date, forecast: "unavailable" },
        });
        expect(JSON.stringify(weather(args))).not.toMatch(/rain/i);
      }
    }
  });

  it("says unavailable where the source has no number", () => {
    for (const args of [
      { date: "2026-12-17" },
      { date: "2026-12-17", hour: 9 },
    ]) {
      const answer = weather(args, fake);
      expect(answer).toMatchObject({
        ok: true,
        value: { forecast: "unavailable" },
      });
      expect(JSON.stringify(answer)).not.toMatch(/"rain/);
    }
  });

  it("names the holiday", () => {
    expect(weather({ date: "2026-12-18" }, fake)).toMatchObject({
      value: { holiday: "Test Day", forecast: "available" },
    });
  });
});
