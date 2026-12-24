// Calls our API as the signed-in user and reads its problem details.

import { data } from "react-router";
import type { Forecast } from "./components/day-conditions";
import { accessToken, signOut, toSignIn } from "./session";

export interface Profile {
  id: number;
  displayName: string;
  interests: string[];
  visitedPlaceIds: string[];
}

export interface VisitedPlace {
  id: string;
  name: string;
  lat: number;
  lon: number;
}

export interface YourPlaces {
  datasetVersionId: number;
  wantToGo: VisitedPlace[];
  checkIns: (VisitedPlace & { checkedInAt: string })[];
}

export interface PlaceActivity {
  datasetVersionId: number;
  wantToGo: boolean;
  checkedInAt: string | null;
  myStars: number | null;
  rating: { count: number; averageStars: number | null };
}

export function yourPlacePath(
  placeId: string,
  version: string | number,
  action?: "want-to-go" | "check-in" | "review",
) {
  const query = new URLSearchParams({ datasetVersionId: String(version) });
  return `/v1/me/places/${encodeURIComponent(placeId)}${action ? `/${action}` : ""}?${query}`;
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
  type?: string; // the problem type, when the server sent one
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
  extraHeaders: Record<string, string> = {},
): Promise<T> {
  const token = await accessToken();
  const here = window.location.pathname + window.location.search;
  if (!token) throw toSignIn(here);

  const response = await fetch(path, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...extraHeaders,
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
    type?: string;
    detail?: string;
    errors?: FormProblem["fields"];
  };
  if (response.ok) return answer as T;
  throw new ApiProblem(response.status, {
    type: answer.type,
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

// Pages show this once it arrives and never wait for it; without a forecast
// they say so. Any real problem with the trip shows through its own request.
export function loadForecast(tripId: number | string) {
  return api<Forecast>(`/v1/trips/${tripId}/forecast`).catch(() => null);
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

// Planning, from docs/contract/planning.md and save-plan-v2.md.

export interface Warning {
  code: "repair-limit" | "tool-limit" | "time-limit" | "interrupted";
  detail: string;
}

export interface Run {
  id: number;
  tripId: number;
  status: "proposing" | "proposed" | "building" | "finished" | "interrupted";
  toolCalls: number;
  repairRounds: number;
  seconds: number;
  proposalId: number | null;
  planId: number | null;
  warning: Warning | null;
}

export type Selection = "keep" | "pin" | "remove";

export interface Proposal {
  id: number;
  runId: number;
  tripId: number;
  status: "proposed" | "confirmed";
  places: {
    placeId: string;
    selection: Selection;
    scores: { userId: number; score: number; reason: string }[];
  }[];
  dayFrame: {
    date: string;
    blocks: { start: string; end: string; activity: string }[];
  }[];
  warning: Warning | null;
}

export interface PlanLine {
  itemId: string;
  qty: number;
  forUserIds: number[];
  priceVnd: number;
}

export interface PlanStop {
  placeId: string;
  startsAt: string;
  endsAt: string;
  items: PlanLine[];
}

export interface Plan {
  id: number;
  tripId: number;
  ownerId: number;
  mode: "agent" | "manual";
  proposalId: number | null;
  status: "draft" | "saved";
  revision: number;
  savedAt: string | null;
  updatedBy: number | null;
  stops: PlanStop[];
  memberCosts: { userId: number; costVnd: number }[];
  totalVnd: number;
  warning: Warning | null;
}

// From docs/contract/schedules.md.

export interface PlanEvent {
  at: string;
  level: "info" | "warn";
  service: string;
  type: string;
  runId: number | null;
  planId: number | null;
  payload: Record<string, unknown>;
}

export interface Report {
  id: number;
  planId: number;
  planRevision: number;
  stop: number;
  placeId: string;
  startsAt: string;
  reason: "closed" | "wrong-price" | "too-far" | "not-a-fit";
  note: string | null;
  reporterId: number;
  createdAt: string;
  runId: number | null;
}
