// Plan dates and times as numbers. Plan times are local to Vietnam and never
// cross midnight; the plan schema allows HH:MM from 00:00 to 24:00.

import { WEEKDAYS, type Weekday } from "../places/catalog.model.js";

// Minutes since midnight, 0 to 1440.
export function minuteOf(time: string): number {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
}

// Reading the date as UTC keeps the weekday independent of the server's zone.
export function weekdayOf(date: string): Weekday {
  const sundayFirst = new Date(`${date}T00:00:00Z`).getUTCDay();
  return WEEKDAYS[(sundayFirst + 6) % 7]!;
}

// Whole days from one date to another; negative when `to` comes first.
export function daysBetween(from: string, to: string): number {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  return (end - start) / 86_400_000;
}
