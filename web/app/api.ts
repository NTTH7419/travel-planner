// Calls our API as the signed-in user and reads its problem details.

import { data } from "react-router";
import { accessToken, signOut, toSignIn } from "./session";

export interface Profile {
  id: number;
  displayName: string;
  interests: string[];
  visitedPlaceIds: string[];
}

export interface GroupSummary {
  id: number;
  name: string;
  ownerId: number;
  totalBudgetVnd: number;
  memberCount: number;
  myCapVnd: number | null;
  lowestCapVnd: number | null;
}

export interface Invite {
  id: number;
  expiresAt: string;
  status: "active" | "expired" | "revoked";
}

export interface Group extends GroupSummary {
  members: {
    userId: number;
    displayName: string;
    role: "owner" | "member";
    capVnd: number | null;
  }[];
  invites: Invite[];
}

export interface TripDay {
  date: string;
  startTime: string;
  endTime: string;
  startPlaceId: string;
}

export interface TripSummary {
  id: number;
  ownerId: number;
  groupId: number | null;
  budget: { mode: "individual"; amountVnd: number } | { mode: "group" };
  startsOn: string;
  endsOn: string;
  dayCount: number;
}

export interface Trip extends TripSummary {
  days: TripDay[];
}

export interface Listed<T> {
  items: T[];
  total: number;
}

export interface FormProblem {
  message: string;
  fields: { pointer: string; detail: string }[];
}

class ApiProblem extends Error {
  constructor(
    readonly status: number,
    readonly problem: FormProblem,
  ) {
    super(problem.message);
  }
}

export async function api<T>(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const token = await accessToken();
  const here = window.location.pathname + window.location.search;
  if (!token) throw toSignIn(here);

  const response = await fetch(path, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (response.status === 401) {
    await signOut();
    throw toSignIn(here);
  }
  if (response.status === 204) return undefined as T;
  const answer = (await response.json().catch(() => ({}))) as {
    detail?: string;
    errors?: FormProblem["fields"];
  };
  if (response.ok) return answer as T;
  throw new ApiProblem(response.status, {
    message: answer.detail ?? "The server did not answer as expected.",
    fields: answer.errors ?? [],
  });
}

// For loaders: a problem becomes the page's error view.
export async function load<T>(path: string): Promise<T> {
  try {
    return await api<T>(path);
  } catch (error) {
    if (error instanceof ApiProblem)
      throw data(error.problem.message, { status: error.status });
    throw error;
  }
}

// For forms: a problem stays on the page, next to what the user typed.
export async function submit<T>(
  request: () => Promise<T>,
): Promise<{ ok: true; value: T } | { ok: false; problem: FormProblem }> {
  try {
    return { ok: true, value: await request() };
  } catch (error) {
    if (error instanceof ApiProblem)
      return { ok: false, problem: error.problem };
    throw error;
  }
}

// Places, from docs/contract/places.md.

export interface DatasetVersion {
  id: number;
  label: string;
  publisherVersion: string | null;
  checkedAt: string;
}

export interface Photo {
  url: string;
  attribution: string;
  license: string;
}

export interface PlaceSummary {
  id: string;
  name: string;
  nameEn: string | null;
  category: string;
  categoryVi: string;
  district: string;
  address: string;
  lat: number;
  lon: number;
  coordPrecision: "poi" | "street";
  indoorOutdoor: "indoor" | "outdoor";
  ticketPriceVnd: number;
  priceLevel: number;
  typicalDurationMin: number;
  menuItemCount: number;
  thumbnail: Photo | null;
}

export type Weekday = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";

export interface PlaceDetail extends PlaceSummary {
  datasetVersion: DatasetVersion;
  description: string;
  openingHours: Record<Weekday, [string, string][]>;
  openingHoursNote: string | null;
  interests: string[];
  sources: { url: string; covers: string[] }[];
  photos: Photo[];
  menu: { itemId: string; name: string; kind: string; priceVnd: number }[];
}

export interface PlacePage {
  items: PlaceSummary[];
  page: number;
  pageSize: number;
  total: number;
  datasetVersion: DatasetVersion;
}

export interface PlaceFilters {
  datasetVersion: DatasetVersion;
  categories: { value: string; label: string }[];
  districts: string[];
  priceLevels: number[];
  weekdays: Weekday[];
}
