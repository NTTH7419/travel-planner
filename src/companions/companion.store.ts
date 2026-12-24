// Storage behind travel companions, with the in-memory version for tests.

import { pageOf, type Page, type PageRequest } from "../shared/input.js";
import {
  pairOf,
  type CompanionReport,
  type KeptScore,
  type Person,
  type PersonName,
} from "./companion.model.js";
import type { MatchEvent } from "./match-scorer.js";

export interface CompanionStore {
  isOptedIn(userId: number): Promise<boolean>;
  optIn(userId: number, at: Date): Promise<void>;
  optOut(userId: number): Promise<void>;
  // Anyone by ID, visible or not: only for the caller themself.
  person(userId: number): Promise<Person>;
  // Only people the viewer may see: both opted in, neither blocked the other.
  list(viewerId: number, page: PageRequest): Promise<Page<Person>>;
  find(viewerId: number, userId: number): Promise<Person | undefined>;
  // The kept scores between the user and each of the others, by the other's ID.
  scores(
    userId: number,
    otherIds: readonly number[],
  ): Promise<ReadonlyMap<number, KeptScore>>;
  keepScore(oneId: number, otherId: number, score: KeptScore): Promise<void>;
  block(blockerId: number, blockedId: number): Promise<void>;
  unblock(blockerId: number, blockedId: number): Promise<void>;
  blockedBy(blockerId: number): Promise<readonly PersonName[]>;
  report(
    reporterId: number,
    reportedId: number,
    reason: string,
    at: Date,
  ): Promise<{ id: number; createdAt: string }>;
  reports(page: PageRequest): Promise<Page<CompanionReport>>;
  // Counts one more model call by the caller, or answers false when they made
  // `max` since that time. Two requests at once cannot both take the last one.
  reserveModelCall(
    callerId: number,
    at: Date,
    since: Date,
    max: number,
  ): Promise<boolean>;
  recordEvent(event: MatchEvent): Promise<void>;
  eventsSince(since: Date): Promise<readonly MatchEvent[]>;
}

interface ReportEntry {
  id: number;
  reporterId: number;
  reportedId: number;
  reason: string;
  createdAt: string;
}

export class MemoryCompanionStore implements CompanionStore {
  private readonly optedIn = new Set<number>();
  private readonly keptScores = new Map<string, KeptScore>();
  private readonly blocks = new Set<string>();
  private readonly reportEntries: ReportEntry[] = [];
  private readonly modelCalls: { callerId: number; at: Date }[] = [];
  private readonly events: MatchEvent[] = [];

  constructor(private readonly personOf: (id: number) => Promise<Person>) {}

  isOptedIn(userId: number): Promise<boolean> {
    return Promise.resolve(this.optedIn.has(userId));
  }

  optIn(userId: number): Promise<void> {
    this.optedIn.add(userId);
    return Promise.resolve();
  }

  optOut(userId: number): Promise<void> {
    this.optedIn.delete(userId);
    return Promise.resolve();
  }

  person(userId: number): Promise<Person> {
    return this.personOf(userId);
  }

  async list(viewerId: number, page: PageRequest): Promise<Page<Person>> {
    const ids = [...this.optedIn].sort((a, b) => a - b);
    const visibleIds = ids.filter((id) => this.visible(viewerId, id));
    const { items, total } = pageOf(visibleIds, page);
    const people = await Promise.all(items.map(this.personOf));
    return { items: people, total };
  }

  async find(viewerId: number, userId: number): Promise<Person | undefined> {
    if (!this.visible(viewerId, userId)) return undefined;
    return this.personOf(userId);
  }

  scores(userId: number, otherIds: readonly number[]) {
    const found = new Map<number, KeptScore>();
    for (const otherId of otherIds) {
      const kept = this.keptScores.get(pairKey(userId, otherId));
      if (kept) found.set(otherId, kept);
    }
    return Promise.resolve(found);
  }

  keepScore(oneId: number, otherId: number, score: KeptScore): Promise<void> {
    this.keptScores.set(pairKey(oneId, otherId), score);
    return Promise.resolve();
  }

  block(blockerId: number, blockedId: number): Promise<void> {
    this.blocks.add(`${blockerId}:${blockedId}`);
    return Promise.resolve();
  }

  unblock(blockerId: number, blockedId: number): Promise<void> {
    this.blocks.delete(`${blockerId}:${blockedId}`);
    return Promise.resolve();
  }

  async blockedBy(blockerId: number): Promise<readonly PersonName[]> {
    const pairs = [...this.blocks].map((key) => key.split(":").map(Number));
    const mine = pairs.filter(([blocker]) => blocker === blockerId);
    const ids = mine.map(([, blocked]) => blocked!).sort((a, b) => a - b);
    return Promise.all(ids.map((id) => this.nameOf(id)));
  }

  report(reporterId: number, reportedId: number, reason: string, at: Date) {
    const id = this.reportEntries.length + 1;
    const createdAt = at.toISOString();
    const entry = { id, reporterId, reportedId, reason, createdAt };
    this.reportEntries.push(entry);
    return Promise.resolve({ id, createdAt });
  }

  async reports(page: PageRequest): Promise<Page<CompanionReport>> {
    const newestFirst = [...this.reportEntries].reverse();
    const { items, total } = pageOf(newestFirst, page);
    const reports = await Promise.all(
      items.map(async ({ id, reporterId, reportedId, reason, createdAt }) => {
        const reporter = await this.nameOf(reporterId);
        const reported = await this.nameOf(reportedId);
        return { id, reporter, reported, reason, createdAt };
      }),
    );
    return { items: reports, total };
  }

  reserveModelCall(callerId: number, at: Date, since: Date, max: number) {
    const recent = this.modelCalls.filter(
      (call) => call.callerId === callerId && call.at > since,
    );
    if (recent.length >= max) return Promise.resolve(false);
    this.modelCalls.push({ callerId, at });
    return Promise.resolve(true);
  }

  recordEvent(event: MatchEvent): Promise<void> {
    this.events.push(event);
    return Promise.resolve();
  }

  eventsSince(since: Date): Promise<readonly MatchEvent[]> {
    const from = since.toISOString();
    return Promise.resolve(this.events.filter(({ at }) => at >= from));
  }

  private visible(viewerId: number, userId: number): boolean {
    if (viewerId === userId) return false;
    if (!this.optedIn.has(viewerId) || !this.optedIn.has(userId)) return false;
    const blockedThem = this.blocks.has(`${viewerId}:${userId}`);
    const blockedMe = this.blocks.has(`${userId}:${viewerId}`);
    return !blockedThem && !blockedMe;
  }

  private async nameOf(userId: number): Promise<PersonName> {
    const { id, displayName } = await this.personOf(userId);
    return { id, displayName };
  }
}

function pairKey(oneId: number, otherId: number): string {
  const { lowId, highId } = pairOf(oneId, otherId);
  return `${lowId}:${highId}`;
}
