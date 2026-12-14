const dong = new Intl.NumberFormat("vi-VN");

export function money(amount: number | null): string {
  return amount === null ? "No cap" : `${dong.format(amount)} ₫`;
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
