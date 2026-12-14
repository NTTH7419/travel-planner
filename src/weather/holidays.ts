// Vietnam's public holidays on fixed solar dates. Tết and the Hùng Kings'
// Commemoration follow the lunar calendar, and the government sets the exact
// days off each year, so they are not listed rather than guessed. Only the
// deployment uses this table: weather.json carries its own holidays.

const FIXED: Readonly<Record<string, string>> = {
  "01-01": "New Year's Day",
  "04-30": "Reunification Day",
  "05-01": "International Labour Day",
  "09-02": "National Day",
};

export function fixedHoliday(date: string): string | null {
  const monthDay = date.slice(5);
  return FIXED[monthDay] ?? null;
}
