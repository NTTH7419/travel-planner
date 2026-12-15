// Storage behind trip requests. Every method is one transaction.

import { pageOf, type Page, type PageRequest } from "../shared/input.js";
import { changesTrip, type Trip, type TripChange } from "./trip.model.js";

export type TripInput = Pick<
  Trip,
  "ownerId" | "groupId" | "datasetVersionId" | "amountVnd" | "days"
>;

export interface TripStore {
  create(input: TripInput, now: Date): Promise<Trip>;
  find(tripId: number): Promise<Trip | undefined>;
  listPersonal(ownerId: number, page: PageRequest): Promise<Page<Trip>>;
  listOfGroup(groupId: number, page: PageRequest): Promise<Page<Trip>>;
  // Raises the revision and updatedAt only when something really changes.
  update(tripId: number, change: TripChange, now: Date): Promise<Trip>;
}

export class MemoryTripStore implements TripStore {
  private readonly trips: Map<number, Trip>;

  constructor(trips: readonly Trip[]) {
    this.trips = new Map(trips.map((trip) => [trip.id, trip]));
  }

  async create(input: TripInput, now: Date): Promise<Trip> {
    const id = Math.max(0, ...this.trips.keys()) + 1;
    const createdAt = now.toISOString();
    const trip = { id, ...input, revision: 1, createdAt, updatedAt: createdAt };
    this.trips.set(id, trip);
    return trip;
  }

  async find(tripId: number): Promise<Trip | undefined> {
    return this.trips.get(tripId);
  }

  async listPersonal(ownerId: number, page: PageRequest): Promise<Page<Trip>> {
    return this.list(
      (trip) => trip.groupId === null && trip.ownerId === ownerId,
      page,
    );
  }

  async listOfGroup(groupId: number, page: PageRequest): Promise<Page<Trip>> {
    return this.list((trip) => trip.groupId === groupId, page);
  }

  async update(tripId: number, change: TripChange, now: Date): Promise<Trip> {
    const trip = this.trips.get(tripId);
    if (!trip) throw new Error("The trip does not exist");
    if (!changesTrip(trip, change)) return trip;
    const next = {
      ...trip,
      ...change,
      revision: trip.revision + 1,
      updatedAt: now.toISOString(),
    };
    this.trips.set(tripId, next);
    return next;
  }

  private list(
    belongs: (trip: Trip) => boolean,
    page: PageRequest,
  ): Page<Trip> {
    return pageOf([...this.trips.values()].filter(belongs), page);
  }
}

// docs/contract/trips.md, section 8.
export function seedTrips(): MemoryTripStore {
  const createdAt = "2026-12-09T03:00:00.000Z";
  const shared = {
    datasetVersionId: 1,
    days: [
      {
        date: "2026-12-12",
        startTime: "10:00",
        endTime: "18:00",
        startPlaceId: "p001",
      },
    ],
    revision: 1,
    createdAt,
    updatedAt: createdAt,
  };
  return new MemoryTripStore([
    { id: 100, ownerId: 1, groupId: 1, amountVnd: null, ...shared },
    { id: 101, ownerId: 3, groupId: null, amountVnd: 500_000, ...shared },
  ]);
}
