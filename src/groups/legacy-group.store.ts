// Group membership for Save v1 and its PA#2 fixtures: which users and which
// trips belong to which group. Everything else uses group.store.ts.

export class LegacyGroupStore {
  constructor(
    // user id -> group id (users in no group are absent)
    private readonly userGroup: ReadonlyMap<number, number>,
    // trip id -> group id
    private readonly tripGroup: ReadonlyMap<number, number>,
  ) {}

  isMemberOfTripGroup(userId: number, tripId: number): boolean {
    const group = this.tripGroup.get(tripId);
    return group !== undefined && this.userGroup.get(userId) === group;
  }
}

export function seedLegacyGroups(): LegacyGroupStore {
  return new LegacyGroupStore(
    new Map([
      [1, 1],
      [2, 1],
    ]),
    new Map([[1, 1]]),
  );
}
