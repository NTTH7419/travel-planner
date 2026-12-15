// Storage behind groups. Every method is one transaction. The store keeps the
// data consistent; the service decides who may call it.

import type { Page, PageRequest } from "../shared/input.js";
import { pageOf } from "../shared/input.js";
import {
  isActive,
  memberOf,
  type Group,
  type GroupInput,
  type Invite,
} from "./group.model.js";

export interface NewInvite {
  readonly createdBy: number;
  readonly tokenHash: string;
  readonly createdAt: Date;
  readonly expiresAt: Date;
}

export interface Joined {
  readonly group: Group;
  readonly isNew: boolean; // false when the user was already a member
}

export interface GroupStore {
  // The creator becomes the owner and the first member, without a cap.
  create(ownerId: number, input: GroupInput, now: Date): Promise<Group>;
  find(groupId: number): Promise<Group | undefined>;
  listOf(userId: number, page: PageRequest): Promise<Page<Group>>;
  // The next two raise the revision only when a value really changes.
  update(groupId: number, change: Partial<GroupInput>): Promise<Group>;
  setCap(
    groupId: number,
    userId: number,
    capVnd: number | null,
  ): Promise<Group>;
  addInvite(groupId: number, invite: NewInvite): Promise<Invite>;
  // Keeps the first revocation time.
  revokeInvite(groupId: number, inviteId: number, now: Date): Promise<void>;
  // Undefined when the token is unknown, expired or revoked.
  join(
    tokenHash: string,
    userId: number,
    now: Date,
  ): Promise<Joined | undefined>;
}

export class MemoryGroupStore implements GroupStore {
  private readonly groups: Map<number, Group>;
  // token hash -> invitation
  private readonly tokens = new Map<string, Invite>();
  private nextInviteId = 1;

  constructor(
    groups: readonly Group[],
    private readonly nameOf: (userId: number) => string,
  ) {
    this.groups = new Map(groups.map((group) => [group.id, group]));
  }

  async create(ownerId: number, input: GroupInput, now: Date): Promise<Group> {
    const createdAt = now.toISOString();
    return this.put({
      id: Math.max(0, ...this.groups.keys()) + 1,
      ...input,
      ownerId,
      revision: 1,
      createdAt,
      members: [this.newMember(ownerId, createdAt)],
      invites: [],
    });
  }

  async find(groupId: number): Promise<Group | undefined> {
    const group = this.groups.get(groupId);
    return group && this.withNames(group);
  }

  async listOf(userId: number, page: PageRequest): Promise<Page<Group>> {
    const own = [...this.groups.values()]
      .filter((group) => memberOf(group, userId))
      .map((group) => this.withNames(group));
    return pageOf(own, page);
  }

  async update(groupId: number, change: Partial<GroupInput>): Promise<Group> {
    const group = this.get(groupId);
    const next = { ...group, ...change };
    const same =
      next.name === group.name && next.totalBudgetVnd === group.totalBudgetVnd;
    return same ? this.withNames(group) : this.put(raised(next));
  }

  async setCap(
    groupId: number,
    userId: number,
    capVnd: number | null,
  ): Promise<Group> {
    const group = this.get(groupId);
    if (memberOf(group, userId)?.capVnd === capVnd)
      return this.withNames(group);
    const members = group.members.map((member) =>
      member.userId === userId ? { ...member, capVnd } : member,
    );
    return this.put(raised({ ...group, members }));
  }

  async addInvite(groupId: number, input: NewInvite): Promise<Invite> {
    const group = this.get(groupId);
    const invite: Invite = {
      id: this.nextInviteId++,
      groupId,
      createdBy: input.createdBy,
      createdAt: input.createdAt.toISOString(),
      expiresAt: input.expiresAt.toISOString(),
      revokedAt: null,
    };
    this.tokens.set(input.tokenHash, invite);
    this.put({ ...group, invites: [...group.invites, invite] });
    return invite;
  }

  async revokeInvite(
    groupId: number,
    inviteId: number,
    now: Date,
  ): Promise<void> {
    const group = this.get(groupId);
    const invites = group.invites.map((invite) =>
      invite.id === inviteId && invite.revokedAt === null
        ? { ...invite, revokedAt: now.toISOString() }
        : invite,
    );
    this.put({ ...group, invites });
  }

  async join(
    tokenHash: string,
    userId: number,
    now: Date,
  ): Promise<Joined | undefined> {
    const known = this.tokens.get(tokenHash);
    if (!known) return undefined;
    const group = this.get(known.groupId);
    const invite = group.invites.find(({ id }) => id === known.id);
    if (!invite || !isActive(invite, now)) return undefined;
    if (memberOf(group, userId))
      return { group: this.withNames(group), isNew: false };
    const members = [
      ...group.members,
      this.newMember(userId, now.toISOString()),
    ].sort((left, right) => left.userId - right.userId);
    return { group: this.put(raised({ ...group, members })), isNew: true };
  }

  private get(groupId: number): Group {
    const group = this.groups.get(groupId);
    if (!group) throw new Error("The group does not exist");
    return group;
  }

  private put(group: Group): Group {
    this.groups.set(group.id, group);
    return this.withNames(group);
  }

  private newMember(userId: number, joinedAt: string) {
    return { userId, displayName: "", capVnd: null, joinedAt };
  }

  // Names belong to profiles, so a renamed member shows the new name.
  private withNames(group: Group): Group {
    const members = group.members.map((member) => ({
      ...member,
      displayName: this.nameOf(member.userId),
    }));
    return { ...group, members };
  }
}

function raised(group: Group): Group {
  return { ...group, revision: group.revision + 1 };
}

// docs/contract/groups.md, section 8.
export function seedGroups(
  nameOf: (userId: number) => string,
): MemoryGroupStore {
  const createdAt = "2026-11-20T08:00:00.000Z";
  return new MemoryGroupStore(
    [
      {
        id: 1,
        name: "PA2 test group",
        ownerId: 1,
        totalBudgetVnd: 2_000_000,
        revision: 1,
        createdAt,
        members: [
          { userId: 1, displayName: "", capVnd: 400_000, joinedAt: createdAt },
          { userId: 2, displayName: "", capVnd: 600_000, joinedAt: createdAt },
        ],
        invites: [],
      },
    ],
    nameOf,
  );
}
