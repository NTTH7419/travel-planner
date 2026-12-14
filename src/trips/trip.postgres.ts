import {
  safeInteger,
  type Database,
  type SqlSession,
} from "../database/database.js";
import { minuteOf } from "../planning/clock.js";
import { pageOffset, type Page, type PageRequest } from "../shared/input.js";
import type { TripDay } from "./trip.context.js";
import { changesTrip, type Trip, type TripChange } from "./trip.model.js";
import type { TripInput, TripStore } from "./trip.store.js";

export class PostgresTripStore implements TripStore {
  constructor(private readonly db: Database) {}

  create(input: TripInput, now: Date): Promise<Trip> {
    return this.db.transaction(async (db) => {
      const { rows } = await db.query<{ id: number }>(
        `INSERT INTO travel_planner.trips
           (created_by, group_id, dataset_version_id, individual_budget_vnd, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $5) RETURNING id`,
        [
          input.ownerId,
          input.groupId,
          input.datasetVersionId,
          input.amountVnd,
          now,
        ],
      );
      const tripId = rows[0]!.id;
      await insertDays(db, tripId, input.datasetVersionId, input.days);
      return loadTrip(db, tripId);
    });
  }

  find(tripId: number): Promise<Trip | undefined> {
    return this.db.use(async (db) => (await loadTrips(db, [tripId]))[0]);
  }

  listPersonal(ownerId: number, page: PageRequest): Promise<Page<Trip>> {
    return this.list("group_id IS NULL AND created_by = $1", ownerId, page);
  }

  listOfGroup(groupId: number, page: PageRequest): Promise<Page<Trip>> {
    return this.list("group_id = $1", groupId, page);
  }

  update(tripId: number, change: TripChange, now: Date): Promise<Trip> {
    return this.db.transaction(async (db) => {
      await db.query(
        "SELECT id FROM travel_planner.trips WHERE id = $1 FOR UPDATE",
        [tripId],
      );
      const trip = await loadTrip(db, tripId);
      if (!changesTrip(trip, change)) return trip;
      await db.query(
        `UPDATE travel_planner.trips
         SET individual_budget_vnd = $2, revision = revision + 1, updated_at = $3 WHERE id = $1`,
        [tripId, change.amountVnd ?? trip.amountVnd, now],
      );
      if (change.days) {
        await db.query(
          "DELETE FROM travel_planner.trip_days WHERE trip_id = $1",
          [tripId],
        );
        await insertDays(db, tripId, trip.datasetVersionId, change.days);
      }
      return loadTrip(db, tripId);
    });
  }

  // The condition is one of the two above, never text from a request.
  private list(
    condition: string,
    id: number,
    page: PageRequest,
  ): Promise<Page<Trip>> {
    return this.db.use(async (db) => {
      const count = await db.query<{ total: unknown }>(
        `SELECT count(*) AS total FROM travel_planner.trips WHERE ${condition}`,
        [id],
      );
      const { rows } = await db.query<{ id: number }>(
        `SELECT id FROM travel_planner.trips WHERE ${condition} ORDER BY id LIMIT $2 OFFSET $3`,
        [id, page.pageSize, pageOffset(page)],
      );
      const items = await loadTrips(
        db,
        rows.map((row) => row.id),
      );
      return { items, total: safeInteger(count.rows[0]!.total) };
    });
  }
}

async function insertDays(
  db: SqlSession,
  tripId: number,
  datasetVersionId: number,
  days: readonly TripDay[],
): Promise<void> {
  await db.query(
    `INSERT INTO travel_planner.trip_days
       (trip_id, dataset_version_id, local_date, starts_minute, ends_minute, start_place_id)
     SELECT $1, $2, sent.* FROM unnest($3::date[], $4::int[], $5::int[], $6::text[]) AS sent`,
    [
      tripId,
      datasetVersionId,
      days.map((day) => day.date),
      days.map((day) => minuteOf(day.startTime)),
      days.map((day) => minuteOf(day.endTime)),
      days.map((day) => day.startPlaceId),
    ],
  );
}

async function loadTrip(db: SqlSession, tripId: number): Promise<Trip> {
  const [trip] = await loadTrips(db, [tripId]);
  if (!trip) throw new Error("The trip does not exist");
  return trip;
}

async function loadTrips(
  db: SqlSession,
  tripIds: readonly number[],
): Promise<Trip[]> {
  if (tripIds.length === 0) return [];
  const trips = await db.query<{
    id: number;
    created_by: number;
    group_id: number | null;
    dataset_version_id: number;
    individual_budget_vnd: unknown;
    revision: number;
    created_at: Date;
    updated_at: Date;
  }>(
    "SELECT * FROM travel_planner.trips WHERE id = ANY($1::int[]) ORDER BY id",
    [tripIds],
  );
  // As text, so the driver's time zone cannot move the date.
  const days = await db.query<{
    trip_id: number;
    date: string;
    starts_minute: number;
    ends_minute: number;
    start_place_id: string;
  }>(
    `SELECT trip_id, to_char(local_date, 'YYYY-MM-DD') AS date, starts_minute, ends_minute, start_place_id
     FROM travel_planner.trip_days WHERE trip_id = ANY($1::int[]) ORDER BY local_date`,
    [tripIds],
  );

  return trips.rows.map((trip) => ({
    id: trip.id,
    ownerId: trip.created_by,
    groupId: trip.group_id,
    datasetVersionId: trip.dataset_version_id,
    amountVnd:
      trip.individual_budget_vnd === null
        ? null
        : safeInteger(trip.individual_budget_vnd),
    days: days.rows
      .filter((day) => day.trip_id === trip.id)
      .map((day) => ({
        date: day.date,
        startTime: clockTime(day.starts_minute),
        endTime: clockTime(day.ends_minute),
        startPlaceId: day.start_place_id,
      })),
    revision: trip.revision,
    createdAt: trip.created_at.toISOString(),
    updatedAt: trip.updated_at.toISOString(),
  }));
}

function clockTime(minute: number): string {
  const two = (value: number) => String(value).padStart(2, "0");
  return `${two(Math.floor(minute / 60))}:${two(minute % 60)}`;
}
