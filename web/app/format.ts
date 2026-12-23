const dong = new Intl.NumberFormat("vi-VN");

export function money(amount: number | null): string {
  return amount === null ? "No cap" : `${dong.format(amount)} ₫`;
}

// Model prices are fractions of a cent.
export function usd(amount: number): string {
  return `$${amount.toFixed(4)}`;
}

export function percent(share: number | null): string {
  return share === null ? "No data" : `${Math.round(share * 1000) / 10}%`;
}

export function dates(trip: { startsOn: string; endsOn: string }): string {
  return trip.startsOn === trip.endsOn
    ? trip.startsOn
    : `${trip.startsOn} to ${trip.endsOn}`;
}

// An empty money field is not 0: the API then says what is missing.
export function amountFrom(value: FormDataEntryValue | null): number | null {
  const text = String(value ?? "").trim();
  return text === "" ? null : Number(text);
}

export const WEEKDAY_NAMES = {
  mon: "Monday",
  tue: "Tuesday",
  wed: "Wednesday",
  thu: "Thursday",
  fri: "Friday",
  sat: "Saturday",
  sun: "Sunday",
} as const;

export function priceLevel(level: number): string {
  return "₫".repeat(level);
}

// Opening hours may run past midnight: "26:00" is 02:00 the next day.
export function clock(time: string): string {
  const hours = Number(time.slice(0, 2));
  if (hours < 24) return time;
  return `${String(hours - 24).padStart(2, "0")}${time.slice(2)} (next day)`;
}

// The weekday and minute in Ho Chi Minh City now, whatever the browser's zone.
export function nowInSaigon(now = new Date()): {
  weekday: keyof typeof WEEKDAY_NAMES;
  minute: number;
} {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Ho_Chi_Minh",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const part = (type: string) =>
    parts.find((entry) => entry.type === type)?.value ?? "";
  return {
    weekday: part("weekday")
      .toLowerCase()
      .slice(0, 3) as keyof typeof WEEKDAY_NAMES,
    minute: Number(part("hour")) * 60 + Number(part("minute")),
  };
}

export function hhmm(minute: number): string {
  return `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
}
