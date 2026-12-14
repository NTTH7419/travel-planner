// Groups in PostgreSQL. Every writer locks the group's row first, so a join,
// a cap, a new total and a revocation happen one after another. Save v2 must
// take the same lock before it reads the budget.

import {
  safeInteger,
  type Database,
  type SqlSession,
} from "../database/database.js";
import { pageOffset, type Page, type PageRequest } from "../shared/input.js";
import {
  isActive,
  memberOf,
  type Group,
  type GroupInput,
  type Invite,
} from "./group.model.js";
import type { GroupStore, Joined, NewInvite } from "./group.store.js";

export class PostgresGroupStore implements GroupStore {
  constructor(private readonly db: Database) {}

  create(ownerId: number, input: GroupInput, now: Date): Promise<Group> {
    return this.db.transaction(async (db) => {
      const { rows } = await db.query<{ id: number }>(
        `INSERT INTO travel_planner.groups (name, created_by, total_budget_vnd, created_at)
         VALUES ($1, $2, $3, $4) RETURNING id`,
        [input.name, ownerId, input.totalBudgetVnd, now],
      );
      const groupId = rows[0]!.id;
      await addMember(db, groupId, ownerId, now);
      return loadGroup(db, groupId);
    });
  }

  find(groupId: number): Promise<Group | undefined> {
    return this.db.use(async (db) => (await loadGroups(db, [groupId]))[0]);
  }

  listOf(userId: number, page: PageRequest): Promise<Page<Group>> {
    return this.db.use(async (db) => {
      const count = await db.query<{ total: unknown }>(
        "SELECT count(*) AS total FROM travel_planner.group_members WHERE user_id = $1",
        [userId],
      );
      const { rows } = await db.query<{ group_id: number }>(
        `SELECT group_id FROM travel_planner.group_members WHERE user_id = $1
         ORDER BY group_id LIMIT $2 OFFSET $3`,
        [userId, page.pageSize, pageOffset(page)],
      );
      const items = await loadGroups(
        db,
        rows.map((row) => row.group_id),
      );
      return { items, total: safeInteger(count.rows[0]!.total) };
    });
  }

  update(groupId: number, change: Partial<GroupInput>): Promise<Group> {
    return this.db.transaction(async (db) => {
      const group = await lockGroup(db, groupId);
      const next = { ...group, ...change };
      if (
        next.name === group.name &&
        next.totalBudgetVnd === group.totalBudgetVnd
      )
        return group;
      await db.query(
        `UPDATE travel_planner.groups
         SET name = $2, total_budget_vnd = $3, revision = revision + 1 WHERE id = $1`,
        [groupId, next.name, next.totalBudgetVnd],
      );
      return loadGroup(db, groupId);
    });
  }

  setCap(
    groupId: number,
    userId: number,
    capVnd: number | null,
  ): Promise<Group> {
    return this.db.transaction(async (db) => {
      const group = await lockGroup(db, groupId);
      if (memberOf(group, userId)?.capVnd === capVnd) return group;
      await db.query(
        "UPDATE travel_planner.group_members SET cap_vnd = $3 WHERE group_id = $1 AND user_id = $2",
        [groupId, userId, capVnd],
      );
      await raiseRevision(db, groupId);
      return loadGroup(db, groupId);
    });
  }

  addInvite(groupId: number, invite: NewInvite): Promise<Invite> {
    return this.db.use(async (db) => {
      const { rows } = await db.query<InviteRow>(
        `INSERT INTO travel_planner.group_invites (group_id, created_by, token_hash, created_at, expires_at)
         VALUES ($1, $2, $3, $4, $5) RETURNING ${INVITE_COLUMNS}`,
        [
          groupId,
          invite.createdBy,
          invite.tokenHash,
          invite.createdAt,
          invite.expiresAt,
        ],
      );
      return toInvite(rows[0]!);
    });
  }

  revokeInvite(groupId: number, inviteId: number, now: Date): Promise<void> {
    return this.db.transaction(async (db) => {
      await lockGroup(db, groupId);
      await db.query(
        `UPDATE travel_planner.group_invites SET revoked_at = $3
         WHERE group_id = $1 AND id = $2 AND revoked_at IS NULL`,
        [groupId, inviteId, now],
      );
    });
  }

  join(
    tokenHash: string,
    userId: number,
    now: Date,
  ): Promise<Joined | undefined> {
    return this.db.transaction(async (db) => {
      const { rows } = await db.query<{ id: number; group_id: number }>(
        "SELECT id, group_id FROM travel_planner.group_invites WHERE token_hash = $1",
        [tokenHash],
      );
      const found = rows[0];
      if (!found) return undefined;
      // Read the invitation again under the lock: it may just have been
      // revoked.
      const group = await lockGroup(db, found.group_id);
      const invite = group.invites.find(({ id }) => id === found.id);
      if (!invite || !isActive(invite, now)) return undefined;
      if (memberOf(group, userId)) return { group, isNew: false };
      await addMember(db, group.id, userId, now);
      await raiseRevision(db, group.id);
      return { group: await loadGroup(db, group.id), isNew: true };
    });
  }
}

async function addMember(
  db: SqlSession,
  groupId: number,
  userId: number,
  now: Date,
): Promise<void> {
  await db.query(
    "INSERT INTO travel_planner.group_members (group_id, user_id, joined_at) VALUES ($1, $2, $3)",
    [groupId, userId, now],
  );
}

async function raiseRevision(db: SqlSession, groupId: number): Promise<void> {
  await db.query(
    "UPDATE travel_planner.groups SET revision = revision + 1 WHERE id = $1",
    [groupId],
  );
}

async function lockGroup(db: SqlSession, groupId: number): Promise<Group> {
  await db.query(
    "SELECT id FROM travel_planner.groups WHERE id = $1 FOR UPDATE",
    [groupId],
  );
  return loadGroup(db, groupId);
}

async function loadGroup(db: SqlSession, groupId: number): Promise<Group> {
  const [group] = await loadGroups(db, [groupId]);
  if (!group) throw new Error("The group does not exist");
  return group;
}

const INVITE_COLUMNS =
  "id, group_id, created_by, created_at, expires_at, revoked_at";

interface InviteRow {
  id: number;
  group_id: number;
  created_by: number;
  created_at: Date;
  expires_at: Date;
  revoked_at: Date | null;
}

function toInvite(row: InviteRow): Invite {
  return {
    id: row.id,
    groupId: row.group_id,
    createdBy: row.created_by,
    createdAt: row.created_at.toISOString(),
    expiresAt: row.expires_at.toISOString(),
    revokedAt: row.revoked_at?.toISOString() ?? null,
  };
}

async function loadGroups(
  db: SqlSession,
  groupIds: readonly number[],
): Promise<Group[]> {
  if (groupIds.length === 0) return [];
  const groups = await db.query<{
    id: number;
    name: string;
    created_by: number;
    total_budget_vnd: unknown;
    revision: number;
    created_at: Date;
  }>(
    "SELECT * FROM travel_planner.groups WHERE id = ANY($1::int[]) ORDER BY id",
    [groupIds],
  );
  const members = await db.query<{
    group_id: number;
    user_id: number;
    display_name: string;
    cap_vnd: unknown;
    joined_at: Date;
  }>(
    `SELECT member.*, coalesce(users.display_name, 'User ' || users.id) AS display_name
     FROM travel_planner.group_members AS member
     JOIN travel_planner.users ON users.id = member.user_id
     WHERE group_id = ANY($1::int[]) ORDER BY user_id`,
    [groupIds],
  );
  const invites = await db.query<InviteRow>(
    `SELECT ${INVITE_COLUMNS} FROM travel_planner.group_invites
     WHERE group_id = ANY($1::int[]) ORDER BY id`,
    [groupIds],
  );

  return groups.rows.map((group) => ({
    id: group.id,
    name: group.name,
    ownerId: group.created_by,
    totalBudgetVnd: safeInteger(group.total_budget_vnd),
    revision: group.revision,
    createdAt: group.created_at.toISOString(),
    members: members.rows
      .filter((member) => member.group_id === group.id)
      .map((member) => ({
        userId: member.user_id,
        displayName: member.display_name,
        capVnd: member.cap_vnd === null ? null : safeInteger(member.cap_vnd),
        joinedAt: member.joined_at.toISOString(),
      })),
    invites: invites.rows
      .filter((invite) => invite.group_id === group.id)
      .map(toInvite),
  }));
}
