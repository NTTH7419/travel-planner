// Trip use cases. Each one checks in the order of docs/contract/trips.md,
// section 5.

import { visibleGroup } from "../groups/group.service.js";
import type { GroupStore } from "../groups/group.store.js";
import type { ReleaseStore } from "../places/release.store.js";
import type { ProfileStore } from "../profile/profile.store.js";
import { pageFrom, type ReadBody } from "../shared/input.js";
import { invalid, ProblemError } from "../shared/problem-error.js";
import {
  bindParticipants,
  type RunIdentity,
  type TripContext,
  type TripDay,
  type TripParticipant,
} from "./trip.context.js";
import {
  localDate,
  readNewTrip,
  readTripChange,
  tripDetail,
  tripSummary,
  UNKNOWN_PLACE,
  type Trip,
} from "./trip.model.js";
import type { TripStore } from "./trip.store.js";

export interface TripServiceDeps {
  trips: TripStore;
  groups: GroupStore;
  profiles: ProfileStore;
  releases: ReleaseStore;
  now: () => Date;
}

// What a planning run starts from. Only the context may reach the agent.
export interface RunInput {
  readonly identity: RunIdentity;
  readonly context: TripContext;
}

export class TripService {
  constructor(private readonly deps: TripServiceDeps) {}

  async create(userId: number, readBody: ReadBody) {
    const input = readNewTrip(readBody());
    if (input.groupId !== null) {
      const group = await visibleGroup(this.deps.groups, input.groupId, userId);
      if (group.ownerId !== userId)
        throw new ProblemError(
          "forbidden",
          "Only the group's owner can create a trip for it",
        );
    }
    const datasetVersionId = await this.release(input.datasetVersionId);
    await this.requireKnownDepartures(datasetVersionId, input.days);
    const trip = await this.deps.trips.create(
      { ...input, ownerId: userId, datasetVersionId },
      this.deps.now(),
    );
    return tripDetail(trip);
  }

  async listPersonal(userId: number, query: unknown) {
    const page = pageFrom(query);
    const { items, total } = await this.deps.trips.listPersonal(userId, page);
    return { items: items.map(tripSummary), ...page, total };
  }

  async listOfGroup(
    userId: number,
    groupId: number | undefined,
    query: unknown,
  ) {
    const group = await visibleGroup(this.deps.groups, groupId, userId);
    const page = pageFrom(query);
    const { items, total } = await this.deps.trips.listOfGroup(group.id, page);
    return { items: items.map(tripSummary), ...page, total };
  }

  async get(userId: number, tripId: number | undefined) {
    return tripDetail(await this.visibleTrip(userId, tripId));
  }

  async update(userId: number, tripId: number | undefined, readBody: ReadBody) {
    const trip = await this.visibleTrip(userId, tripId);
    if (trip.ownerId !== userId)
      throw new ProblemError(
        "forbidden",
        "Only the trip's creator can edit it",
      );
    const change = readTripChange(readBody(), trip);
    if (change.days)
      await this.requireKnownDepartures(trip.datasetVersionId, change.days);
    const now = this.deps.now();
    return tripDetail(await this.deps.trips.update(trip.id, change, now));
  }

  // Everything comes from the session and the stores. The caller becomes the
  // owner of the run, who need not be the trip's creator.
  async runInput(
    userId: number,
    tripId: number | undefined,
  ): Promise<RunInput> {
    const trip = await this.visibleTrip(userId, tripId);
    const group =
      trip.groupId === null
        ? undefined
        : await visibleGroup(this.deps.groups, trip.groupId, userId);
    const caps = new Map(
      group
        ? group.members.map((member) => [member.userId, member.capVnd])
        : [[userId, null]],
    );
    const bindings = bindParticipants(group ? "group" : "individual", [
      ...caps.keys(),
    ]);

    const participants = await Promise.all(
      bindings.map(async (binding): Promise<TripParticipant> => {
        const profile = await this.deps.profiles.find(
          binding.userId,
          trip.datasetVersionId,
        );
        // No name here: the context goes to the model.
        return {
          alias: binding.alias,
          capVnd: caps.get(binding.userId) ?? null,
          interests: profile?.interests ?? [],
          visitedPlaceIds: profile?.visitedPlaceIds ?? [],
        };
      }),
    );

    return {
      identity: {
        ownerId: userId,
        tripId: trip.id,
        tripRevision: trip.revision,
        groupId: trip.groupId,
        datasetVersionId: trip.datasetVersionId,
        participants: bindings,
      },
      context: {
        asOf: localDate(this.deps.now()),
        days: trip.days,
        participants,
        budget: group
          ? { mode: "group", totalBudgetVnd: group.totalBudgetVnd }
          : { mode: "individual", amountVnd: trip.amountVnd! },
      },
    };
  }

  // The same answer for a trip that does not exist and one the caller may not
  // see.
  private async visibleTrip(
    userId: number,
    tripId: number | undefined,
  ): Promise<Trip> {
    const trip =
      tripId === undefined ? undefined : await this.deps.trips.find(tripId);
    if (trip && (await this.canSee(userId, trip))) return trip;
    throw new ProblemError("not-found", "No such trip");
  }

  private async canSee(userId: number, trip: Trip): Promise<boolean> {
    if (trip.groupId === null) return trip.ownerId === userId;
    const group = await this.deps.groups.find(trip.groupId);
    return group?.members.some((member) => member.userId === userId) ?? false;
  }

  private async release(requested: number | undefined): Promise<number> {
    if (requested === undefined) {
      const active = await this.deps.releases.active();
      if (active === undefined) throw new Error("No catalog release is active");
      return active;
    }
    if (await this.deps.releases.isReady(requested)) return requested;
    throw new ProblemError("not-found", "No such dataset version");
  }

  private async requireKnownDepartures(
    releaseId: number,
    days: readonly TripDay[],
  ): Promise<void> {
    const placeIds = days.map((day) => day.startPlaceId);
    const known = await this.deps.releases.knownPlaces(releaseId, placeIds);
    const errors = placeIds.flatMap((placeId, index) =>
      known.has(placeId)
        ? []
        : [{ pointer: `/days/${index}/startPlaceId`, detail: UNKNOWN_PLACE }],
    );
    if (errors.length > 0) throw invalid(errors);
  }
}
