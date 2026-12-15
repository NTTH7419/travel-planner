// Groups, their members and invitations. Rules: docs/contract/groups.md.

import { createHash, randomBytes } from "node:crypto";
import {
  isMoney,
  MONEY_RULE,
  requireObject,
  SHORT_TEXT_RULE,
  shortText,
} from "../shared/input.js";
import { invalid } from "../shared/problem-error.js";
import type { FieldError } from "../shared/problems.js";

export interface GroupMember {
  readonly userId: number;
  readonly displayName: string;
  readonly capVnd: number | null; // null: no cap; 0 is a real cap
  readonly joinedAt: string;
}

export interface Invite {
  readonly id: number;
  readonly groupId: number;
  readonly createdBy: number;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly revokedAt: string | null;
}

export interface Group {
  readonly id: number;
  readonly name: string;
  readonly ownerId: number;
  readonly totalBudgetVnd: number;
  readonly revision: number;
  readonly createdAt: string;
  readonly members: readonly GroupMember[]; // by user ID
  readonly invites: readonly Invite[]; // by invitation ID
}

const INVITE_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

export function memberOf(
  group: Group,
  userId: number,
): GroupMember | undefined {
  return group.members.find((member) => member.userId === userId);
}

// The cap that binds every member, or null when nobody set one.
export function lowestCap(group: Group): number | null {
  const caps = group.members.flatMap(({ capVnd }) =>
    capVnd === null ? [] : [capVnd],
  );
  return caps.length === 0 ? null : Math.min(...caps);
}

export function groupSummary(group: Group, callerId: number) {
  return {
    id: group.id,
    name: group.name,
    ownerId: group.ownerId,
    totalBudgetVnd: group.totalBudgetVnd,
    memberCount: group.members.length,
    myCapVnd: memberOf(group, callerId)?.capVnd ?? null,
    lowestCapVnd: lowestCap(group),
    revision: group.revision,
    createdAt: group.createdAt,
  };
}

export function groupDetail(group: Group, callerId: number, now: Date) {
  return {
    ...groupSummary(group, callerId),
    members: group.members.map((member) => ({
      ...member,
      role: member.userId === group.ownerId ? "owner" : "member",
    })),
    invites: group.invites.map((invite) => inviteMetadata(invite, now)),
  };
}

export function isActive(
  invite: Pick<Invite, "expiresAt" | "revokedAt">,
  now: Date,
): boolean {
  return (
    invite.revokedAt === null && now.getTime() < Date.parse(invite.expiresAt)
  );
}

export function inviteMetadata(invite: Invite, now: Date) {
  const unavailable = invite.revokedAt === null ? "expired" : "revoked";
  return {
    ...invite,
    status: isActive(invite, now) ? "active" : unavailable,
  };
}

export function inviteExpiry(createdAt: Date): Date {
  return new Date(createdAt.getTime() + INVITE_LIFETIME_MS);
}

export function newInviteToken(): string {
  return randomBytes(32).toString("base64url");
}

// Only the hash is stored, so a copy of the database cannot open a group.
export function inviteTokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export interface GroupInput {
  readonly name: string;
  readonly totalBudgetVnd: number;
}

export function readNewGroup(body: unknown): GroupInput {
  const fields = requireObject(body);
  return readGroupFields({
    name: fields.name ?? null,
    totalBudgetVnd: fields.totalBudgetVnd ?? null,
  }) as GroupInput;
}

export function readGroupChange(body: unknown): Partial<GroupInput> {
  const { name, totalBudgetVnd } = requireObject(body);
  if (name === undefined && totalBudgetVnd === undefined)
    throw invalid([
      { pointer: "", detail: "must have name or totalBudgetVnd" },
    ]);
  return readGroupFields({ name, totalBudgetVnd });
}

// Checks the fields that are present and leaves out the others.
function readGroupFields(fields: {
  name: unknown;
  totalBudgetVnd: unknown;
}): Partial<GroupInput> {
  const errors: FieldError[] = [];
  const name = shortText(fields.name);
  if (fields.name !== undefined && name === undefined)
    errors.push({ pointer: "/name", detail: SHORT_TEXT_RULE });
  const total = fields.totalBudgetVnd;
  if (total !== undefined && !isMoney(total))
    errors.push({ pointer: "/totalBudgetVnd", detail: MONEY_RULE });
  if (errors.length > 0) throw invalid(errors);
  return {
    ...(name === undefined ? {} : { name }),
    ...(isMoney(total) ? { totalBudgetVnd: total } : {}),
  };
}

export function readCap(body: unknown): number | null {
  const { capVnd } = requireObject(body);
  if (capVnd === null || isMoney(capVnd)) return capVnd;
  throw invalid([{ pointer: "/capVnd", detail: `${MONEY_RULE}, or null` }]);
}

export function readInviteToken(body: unknown): string {
  const { token } = requireObject(body);
  if (typeof token === "string" && /^[A-Za-z0-9_-]{43}$/.test(token))
    return token;
  throw invalid([
    { pointer: "/token", detail: "must be the 43-character invitation token" },
  ]);
}
