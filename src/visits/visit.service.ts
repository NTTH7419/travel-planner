import type { CatalogPlace } from "../places/catalog.model.js";
import { parseVersionQuery } from "../places/place.query.js";
import type { PlaceService } from "../places/place.service.js";
import type { ReadBody } from "../shared/input.js";
import { ProblemError } from "../shared/problem-error.js";
import { readStars } from "./visit.model.js";
import type { VisitStore } from "./visit.store.js";

function mapPlace({ id, name, lat, lon }: CatalogPlace) {
  return { id, name, lat, lon };
}

export class VisitService {
  constructor(
    private readonly visits: VisitStore,
    private readonly places: PlaceService,
    private readonly now: () => Date,
  ) {}

  async list(userId: number, query: unknown) {
    const release = await this.places.resolve(parseVersionQuery(query));
    const datasetVersionId = release.version.id;
    const [bookmarks, checkIns] = await Promise.all([
      this.visits.bookmarks(userId, datasetVersionId),
      this.visits.checkIns(userId, datasetVersionId),
    ]);
    return {
      datasetVersionId,
      wantToGo: bookmarks.map((id) => mapPlace(release.byId.get(id)!)),
      checkIns: checkIns.map(({ placeId, checkedInAt }) => ({
        ...mapPlace(release.byId.get(placeId)!),
        checkedInAt,
      })),
    };
  }

  async activity(userId: number, placeId: string, query: unknown) {
    const key = await this.key(userId, placeId, query);
    return {
      datasetVersionId: key.datasetVersionId,
      ...(await this.visits.activity(key)),
    };
  }

  async bookmark(
    userId: number,
    placeId: string,
    query: unknown,
    saved: boolean,
  ) {
    await this.visits.setBookmark(
      await this.key(userId, placeId, query),
      saved,
    );
  }

  async checkIn(userId: number, placeId: string, query: unknown) {
    const key = await this.key(userId, placeId, query);
    return { checkedInAt: await this.visits.checkIn(key, this.now()) };
  }

  async review(
    userId: number,
    placeId: string,
    query: unknown,
    readBody: ReadBody,
  ) {
    const key = await this.key(userId, placeId, query);
    const stars = readStars(readBody());
    if (!(await this.visits.review(key, stars)))
      throw new ProblemError(
        "check-in-required",
        "Check in to this place before reviewing it.",
      );
    return { stars };
  }

  private async key(userId: number, placeId: string, query: unknown) {
    const release = await this.places.resolve(parseVersionQuery(query));
    if (!release.byId.has(placeId))
      throw new ProblemError("not-found", "No such place");
    return { userId, datasetVersionId: release.version.id, placeId };
  }
}
