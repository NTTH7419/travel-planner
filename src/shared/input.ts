// Rules for request input that several contracts share.

import { invalid, ProblemError } from "./problem-error.js";
import type { FieldError } from "./problems.js";

export const MAX_ID = 2_147_483_647;

// Reads a body only when it is called, so a service can check permissions
// first and never answer an outsider about their JSON.
export type ReadBody = () => unknown;

export function jsonBody(rawBody: unknown): ReadBody {
  return () => {
    try {
      return JSON.parse(typeof rawBody === "string" ? rawBody : "") as unknown;
    } catch {
      throw new ProblemError(
        "invalid-json",
        "The request body is not valid JSON",
      );
    }
  };
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function requireObject(body: unknown): Record<string, unknown> {
  if (isObject(body)) return body;
  throw invalid([{ pointer: "", detail: "must be a JSON object" }]);
}

// An ID from a path or query: canonical decimal, without leading zeros.
export function idFrom(text: string): number | undefined {
  if (!/^[1-9]\d{0,9}$/.test(text)) return undefined;
  const id = Number(text);
  return id <= MAX_ID ? id : undefined;
}

export function isId(value: unknown): value is number {
  return (
    Number.isInteger(value) && Number(value) >= 1 && Number(value) <= MAX_ID
  );
}

export function isMoney(value: unknown): value is number {
  return Number.isSafeInteger(value) && Number(value) >= 0;
}

export const MONEY_RULE = "must be a whole number of dong, 0 or more";

// Trimmed NFC text of 1 to `max` code points, or undefined. PostgreSQL cannot
// store U+0000 or an unpaired surrogate.
export function shortText(value: unknown, max = 100): string | undefined {
  if (typeof value !== "string" || /[\0\p{Cs}]/u.test(value)) return undefined;
  const text = value.trim().normalize("NFC");
  const length = [...text].length;
  return length >= 1 && length <= max ? text : undefined;
}

export const SHORT_TEXT_RULE = "must be text of 1 to 100 characters";

export interface PageRequest {
  readonly page: number;
  readonly pageSize: number;
}

export interface Page<T> {
  readonly items: readonly T[];
  readonly total: number;
}

const MAX_PAGE_SIZE = 50;

export function pageFrom(query: unknown): PageRequest {
  const values = query as Record<string, unknown>;
  const errors: FieldError[] = [];

  const read = (name: string, fallback: number, max: number): number => {
    const value = values[name];
    if (value === undefined) return fallback;
    const number = typeof value === "string" ? idFrom(value) : undefined;
    if (number !== undefined && number <= max) return number;
    errors.push({
      pointer: `/query/${name}`,
      detail: `must be a whole number from 1 to ${max}`,
    });
    return fallback;
  };

  const page = read("page", 1, MAX_ID);
  const pageSize = read("pageSize", 20, MAX_PAGE_SIZE);
  if (errors.length > 0) throw invalid(errors);
  return { page, pageSize };
}

export function pageOffset({ page, pageSize }: PageRequest): number {
  return (page - 1) * pageSize;
}

export function pageOf<T>(all: readonly T[], request: PageRequest): Page<T> {
  const start = pageOffset(request);
  return {
    items: all.slice(start, start + request.pageSize),
    total: all.length,
  };
}
