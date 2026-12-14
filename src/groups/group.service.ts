// Group use cases. Each one checks in the order of docs/contract/groups.md,
// section 5: the group, then the caller's right, then the body.

import { pageFrom, requireObject, type ReadBody } from "../shared/input.js";
import { ProblemError } from "../shared/problem-error.js";
import {
  groupDetail,
  groupSummary,
  inviteExpiry,
  inviteMetadata,
  inviteTokenHash,
  memberOf,
  newInviteToken,
  readCap,
  readGroupChange,
  readInviteToken,
  readNewGroup,
  type Group,
} from "./group.model.js";
import type { GroupStore } from "./group.store.js";

export interface GroupServiceDeps {
  groups: GroupStore;
  now: () => Date;
  publicOrigin: string; // for invitation links; never the Host header
}

// The same answer for a group that does not exist and one the caller is not
// in. Trips use it too.
export async function visibleGroup(
  groups: GroupStore,
  groupId: number | undefined,
  userId: number,
): Promise<Group> {
  const group = groupId === undefined ? undefined : await groups.find(groupId);
  if (group && memberOf(group, userId)) return group;
  throw new ProblemError("not-found", "No such group");
}

export class GroupService {
  constructor(private readonly deps: GroupServiceDeps) {}

  async create(userId: number, readBody: ReadBody) {
    const input = readNewGroup(readBody());
    const now = this.deps.now();
    const group = await this.deps.groups.create(userId, input, now);
    return groupDetail(group, userId, now);
  }

  async list(userId: number, query: unknown) {
    const page = pageFrom(query);
    const { items, total } = await this.deps.groups.listOf(userId, page);
    return {
      items: items.map((group) => groupSummary(group, userId)),
      ...page,
      total,
    };
  }

  async get(userId: number, groupId: number | undefined) {
    const group = await visibleGroup(this.deps.groups, groupId, userId);
    return groupDetail(group, userId, this.deps.now());
  }

  async update(
    userId: number,
    groupId: number | undefined,
    readBody: ReadBody,
  ) {
    const { id } = await this.ownedGroup(groupId, userId);
    const change = readGroupChange(readBody());
    const group = await this.deps.groups.update(id, change);
    return groupDetail(group, userId, this.deps.now());
  }

  // Members set only their own cap. Not even the owner sets another's.
  async setCap(
    userId: number,
    groupId: number | undefined,
    memberId: number | undefined,
    readBody: ReadBody,
  ) {
    const group = await visibleGroup(this.deps.groups, groupId, userId);
    if (memberId === undefined || !memberOf(group, memberId))
      throw new ProblemError("not-found", "No such member");
    if (memberId !== userId)
      throw new ProblemError("forbidden", "You can only change your own cap");
    const capVnd = readCap(readBody());
    const updated = await this.deps.groups.setCap(group.id, userId, capVnd);
    return groupDetail(updated, userId, this.deps.now());
  }

  async invite(
    userId: number,
    groupId: number | undefined,
    readBody: ReadBody,
  ) {
    const { id } = await this.ownedGroup(groupId, userId);
    requireObject(readBody());
    const token = newInviteToken();
    const now = this.deps.now();
    const invite = await this.deps.groups.addInvite(id, {
      createdBy: userId,
      tokenHash: inviteTokenHash(token),
      createdAt: now,
      expiresAt: inviteExpiry(now),
    });
    // After "#", so the browser never sends the token in a page request.
    const inviteUrl = new URL(`/join#token=${token}`, this.deps.publicOrigin);
    return {
      ...inviteMetadata(invite, now),
      token,
      inviteUrl: inviteUrl.href,
    };
  }

  async revokeInvite(
    userId: number,
    groupId: number | undefined,
    inviteId: number | undefined,
  ): Promise<void> {
    const group = await this.ownedGroup(groupId, userId);
    const invite = group.invites.find(({ id }) => id === inviteId);
    if (!invite) throw new ProblemError("not-found", "No such invitation");
    await this.deps.groups.revokeInvite(group.id, invite.id, this.deps.now());
  }

  async join(userId: number, readBody: ReadBody) {
    const tokenHash = inviteTokenHash(readInviteToken(readBody()));
    const now = this.deps.now();
    const joined = await this.deps.groups.join(tokenHash, userId, now);
    if (!joined)
      throw new ProblemError("not-found", "Invitation is not available");
    return {
      isNew: joined.isNew,
      group: groupDetail(joined.group, userId, now),
    };
  }

  private async ownedGroup(
    groupId: number | undefined,
    userId: number,
  ): Promise<Group> {
    const group = await visibleGroup(this.deps.groups, groupId, userId);
    if (group.ownerId === userId) return group;
    throw new ProblemError("forbidden", "Only the group's owner can do this");
  }
}
