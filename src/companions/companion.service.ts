import type { ProfileStore } from "../profile/profile.store.js";
import { pageFrom, type ReadBody } from "../shared/input.js";
import { ProblemError } from "../shared/problem-error.js";
import {
  companionOf,
  interestsKeyOf,
  readReport,
  type Companion,
  type Person,
} from "./companion.model.js";
import type { CompanionStore } from "./companion.store.js";
import type { MatchScorer } from "./match-scorer.js";

// The model's free quota is shared with planning, so one person cannot use
// it up here.
const MODEL_CALLS_PER_DAY = 20;
const DAY_MS = 24 * 60 * 60 * 1_000;

export class CompanionService {
  constructor(
    private readonly companions: CompanionStore,
    private readonly profiles: Pick<ProfileStore, "roleOf">,
    private readonly scorer: MatchScorer,
    private readonly now: () => Date,
  ) {}

  async list(userId: number, query: unknown) {
    const page = pageFrom(query);
    const optedIn = await this.companions.isOptedIn(userId);
    const { items, total } = await this.companions.list(userId, page);
    const me = await this.companions.person(userId);
    const ids = items.map(({ id }) => id);
    const scores = await this.companions.scores(userId, ids);
    const companions = items.map((person) =>
      companionOf(me, person, scores.get(person.id)),
    );
    return { optedIn, items: companions, total, ...page };
  }

  optIn(userId: number) {
    return this.companions.optIn(userId, this.now());
  }

  optOut(userId: number) {
    return this.companions.optOut(userId);
  }

  // A kept score is returned as it is; only a missing one asks the model.
  async match(userId: number, otherId: number | undefined): Promise<Companion> {
    const other = await this.visible(userId, otherId);
    const me = await this.companions.person(userId);
    const scores = await this.companions.scores(userId, [other.id]);
    const companion = companionOf(me, other, scores.get(other.id));
    switch (companion.match.status) {
      case "scored":
        return companion;
      case "no-interests":
        throw new ProblemError(
          "interests-required",
          "Both people need at least one interest to be matched",
        );
      case "unscored":
        return this.askModel(me, other);
    }
  }

  async block(userId: number, otherId: number | undefined) {
    const other = await this.visible(userId, otherId);
    await this.companions.block(userId, other.id);
  }

  async unblock(userId: number, otherId: number | undefined) {
    if (otherId === undefined) throw noSuchCompanion();
    await this.companions.unblock(userId, otherId);
  }

  async blocked(userId: number) {
    return { items: await this.companions.blockedBy(userId) };
  }

  async report(
    userId: number,
    otherId: number | undefined,
    readBody: ReadBody,
  ) {
    const other = await this.visible(userId, otherId);
    const reason = readReport(readBody());
    return this.companions.report(userId, other.id, reason, this.now());
  }

  async reports(userId: number, query: unknown) {
    const role = await this.profiles.roleOf(userId);
    if (role !== "admin")
      throw new ProblemError("forbidden", "Only an admin can read reports");
    const page = pageFrom(query);
    const reports = await this.companions.reports(page);
    return { ...reports, ...page };
  }

  private async askModel(me: Person, other: Person): Promise<Companion> {
    await this.reserveModelCall(me.id);
    const scoring = await this.scorer.score(me.interests, other.interests);
    const { outcome, event } = scoring;
    await this.companions.recordEvent(event);
    if (!outcome.ok)
      throw new ProblemError(
        "model-unavailable",
        "There is no match score now. Try again later.",
      );
    const interestsKey = interestsKeyOf(me, other);
    const kept = { ...outcome.match, interestsKey, scoredAt: event.at };
    await this.companions.keepScore(me.id, other.id, kept);
    // The other person may have left or blocked the caller while the model
    // was answering.
    await this.visible(me.id, other.id);
    return companionOf(me, other, kept);
  }

  private async reserveModelCall(userId: number) {
    const now = this.now();
    const dayAgo = new Date(now.getTime() - DAY_MS);
    const reserved = await this.companions.reserveModelCall(
      userId,
      now,
      dayAgo,
      MODEL_CALLS_PER_DAY,
    );
    if (!reserved)
      throw new ProblemError(
        "match-quota-exceeded",
        `You can ask for ${MODEL_CALLS_PER_DAY} new match scores in 24 hours`,
      );
  }

  private async visible(userId: number, otherId: number | undefined) {
    if (otherId === undefined) throw noSuchCompanion();
    const person = await this.companions.find(userId, otherId);
    if (person === undefined) throw noSuchCompanion();
    return person;
  }
}

function noSuchCompanion(): ProblemError {
  return new ProblemError("not-found", "No such companion");
}
