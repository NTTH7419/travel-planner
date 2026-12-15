// Member names for the planning screens. Names stay in the browser: the
// API sends user ids, and the model never sees either.

import { load, type Group, type Profile, type Trip } from "./api";

export type NameOf = (userId: number) => string;

export async function memberNames(tripId: number): Promise<NameOf> {
  const [me, trip] = await Promise.all([
    load<Profile>("/v1/me"),
    load<Trip>(`/v1/trips/${tripId}`),
  ]);
  const names = new Map<number, string>([[me.id, me.displayName || "You"]]);
  if (trip.groupId !== null) {
    const group = await load<Group>(`/v1/groups/${trip.groupId}`);
    for (const member of group.members) {
      names.set(member.userId, member.displayName || `Member ${member.userId}`);
    }
  }
  return (userId) => names.get(userId) ?? `Member ${userId}`;
}
