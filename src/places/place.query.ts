// Query parameters of the Places API, section 4 of docs/contract/places.md.
// Every problem is collected, then reported at once with /query pointers.

import { ProblemError } from "../shared/problem-error.js";
import type { FieldError } from "../shared/problems.js";
import { MAX_ID } from "../shared/input.js";
import {
  CATEGORIES,
  WEEKDAYS,
  type Category,
  type Weekday,
} from "./catalog.model.js";

export interface PriceRange {
  readonly min?: number;
  readonly max?: number;
}

export interface OpeningQuery {
  readonly weekday: Weekday;
  readonly from: number;
  // Minutes after the weekday's midnight; past 1440 for an overnight query.
  readonly to: number;
}

export interface SearchQuery {
  readonly datasetVersionId?: number;
  readonly q?: string;
  readonly category?: Category;
  readonly district?: string;
  readonly priceLevel?: number;
  readonly ticketPrice: PriceRange;
  readonly menuPrice: PriceRange;
  readonly open?: OpeningQuery;
  readonly page: number;
  readonly pageSize: number;
}

const CANONICAL = /^(0|[1-9]\d*)$/;
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

class QueryReader {
  readonly errors: FieldError[] = [];
  private readonly values: Record<string, unknown>;

  constructor(query: unknown) {
    this.values =
      typeof query === "object" && query !== null
        ? (query as Record<string, unknown>)
        : {};
  }

  fail(name: string, detail: string): undefined {
    this.errors.push({ pointer: `/query/${name}`, detail });
    return undefined;
  }

  has(name: string): boolean {
    return Object.hasOwn(this.values, name);
  }

  // The single raw value, or undefined when absent or already reported.
  raw(name: string): string | undefined {
    if (!this.has(name)) return undefined;
    const value = this.values[name];
    if (typeof value !== "string")
      return this.fail(name, "must appear only once");
    return value;
  }

  integer(
    name: string,
    min: number,
    max: number,
    rule: string,
  ): number | undefined {
    const text = this.raw(name);
    if (text === undefined) return undefined;
    if (!CANONICAL.test(text) || text.length > 10) return this.fail(name, rule);
    const number = Number(text);
    return number >= min && number <= max ? number : this.fail(name, rule);
  }

  // Trimmed NFC text of at most max code points; empty is allowed or not.
  text(name: string, max: number, allowEmpty: boolean): string | undefined {
    const value = this.raw(name);
    if (value === undefined) return undefined;
    const rule = allowEmpty
      ? `must be at most ${max} characters`
      : `must be text of 1 to ${max} characters`;
    if (/[\0\p{Cs}]/u.test(value)) return this.fail(name, rule);
    const text = value.trim().normalize("NFC");
    const length = [...text].length;
    if (length > max || (!allowEmpty && length === 0))
      return this.fail(name, rule);
    return text;
  }

  oneOf<T extends string>(name: string, choices: readonly T[]): T | undefined {
    const value = this.raw(name);
    if (value === undefined) return undefined;
    return (choices as readonly string[]).includes(value)
      ? (value as T)
      : this.fail(name, `must be one of ${choices.join(", ")}`);
  }

  clock(name: string, allowMidnightEnd: boolean): number | undefined {
    const value = this.raw(name);
    if (value === undefined) return undefined;
    if (allowMidnightEnd && value === "24:00") return 1440;
    if (!CLOCK.test(value))
      return this.fail(
        name,
        allowMidnightEnd
          ? "must be HH:MM from 00:00 to 23:59, or 24:00"
          : "must be HH:MM from 00:00 to 23:59",
      );
    return Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
  }

  finish(): void {
    if (this.errors.length === 0) return;
    const count =
      this.errors.length === 1 ? "1 problem" : `${this.errors.length} problems`;
    throw new ProblemError("validation", `The query has ${count}`, this.errors);
  }
}

const VERSION_RULE = `must be an integer from 1 to ${MAX_ID}`;
const PRICE_RULE = `must be an integer from 0 to ${MAX_ID}`;

function readVersion(reader: QueryReader): number | undefined {
  return reader.integer("datasetVersionId", 1, MAX_ID, VERSION_RULE);
}

function readRange(
  reader: QueryReader,
  minName: string,
  maxName: string,
): PriceRange {
  const before = reader.errors.length;
  const min = reader.integer(minName, 0, MAX_ID, PRICE_RULE);
  const max = reader.integer(maxName, 0, MAX_ID, PRICE_RULE);
  const bothValid = reader.errors.length === before;
  if (bothValid && min !== undefined && max !== undefined && min > max)
    reader.fail(maxName, `must not be less than ${minName}`);
  return { min, max };
}

function readOpening(reader: QueryReader): OpeningQuery | undefined {
  const names = ["openWeekday", "openFrom", "openTo"] as const;
  const present = names.filter((name) => reader.has(name));
  if (present.length === 0) return undefined;
  const before = reader.errors.length;
  const weekday = reader.oneOf("openWeekday", WEEKDAYS);
  const from = reader.clock("openFrom", false);
  const to = reader.clock("openTo", true);
  for (const name of names)
    if (!reader.has(name))
      reader.fail(name, "is required with the other opening-time fields");
  if (reader.errors.length > before) return undefined;
  if (from === to) {
    reader.fail("openTo", "must differ from openFrom");
    return undefined;
  }
  return {
    weekday: weekday!,
    from: from!,
    to: to! < from! ? to! + 1440 : to!,
  };
}

export function parseSearchQuery(query: unknown): SearchQuery {
  const reader = new QueryReader(query);
  const datasetVersionId = readVersion(reader);
  const q = reader.text("q", 200, true);
  const category = reader.oneOf("category", CATEGORIES);
  const district = reader.text("district", 100, false);
  const priceLevel = reader.integer(
    "priceLevel",
    1,
    4,
    "must be an integer from 1 to 4",
  );
  const ticketPrice = readRange(
    reader,
    "minTicketPriceVnd",
    "maxTicketPriceVnd",
  );
  const menuPrice = readRange(reader, "minMenuPriceVnd", "maxMenuPriceVnd");
  const open = readOpening(reader);
  const page = reader.integer("page", 1, MAX_ID, VERSION_RULE) ?? 1;
  const pageSize =
    reader.integer("pageSize", 1, 50, "must be an integer from 1 to 50") ?? 20;
  reader.finish();
  return {
    datasetVersionId,
    q: q === "" ? undefined : q,
    category,
    district,
    priceLevel,
    ticketPrice,
    menuPrice,
    open,
    page,
    pageSize,
  };
}

// For /filters and details: datasetVersionId is the only recognized field.
export function parseVersionQuery(query: unknown): number | undefined {
  const reader = new QueryReader(query);
  const version = readVersion(reader);
  reader.finish();
  return version;
}
