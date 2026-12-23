// Keeps one answer for 15 seconds, so however often a public page is asked
// for, one server reads the database for it at most 4 times a minute.

const KEPT_MS = 15_000;

export class ShortCache<T> {
  private kept: { readonly at: number; readonly value: Promise<T> } | undefined;

  constructor(private readonly load: () => Promise<T>) {}

  // A failed read is not kept: the next caller tries again.
  read(now: Date): Promise<T> {
    const at = now.getTime();
    if (this.kept && at - this.kept.at < KEPT_MS) return this.kept.value;
    const entry = { at, value: this.load() };
    this.kept = entry;
    entry.value.catch(() => {
      if (this.kept === entry) this.kept = undefined;
    });
    return entry.value;
  }
}
