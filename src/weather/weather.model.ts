// Weather and public holidays for one run. A forecast is loaded once, before
// any validation, so the rules stay synchronous and a Save never waits for the
// network inside a transaction.

export interface WeatherForecast {
  // Chance of rain in percent for the local hour 0 to 23. Null means there is
  // no forecast. Inside the 7-day window that is a data failure, never dry.
  rainChance(date: string, hour: number): number | null;
  // The name of the public holiday, or null.
  holiday(date: string): string | null;
}

// A fixed weather.json for tests and the CLI, Open-Meteo on the deployment.
// The choice is made at startup, never by the model.
export interface WeatherSource {
  // Rejects when a date inside [asOf, asOf + 6] cannot be covered.
  load(asOf: string, dates: readonly string[]): Promise<WeatherForecast>;
}
