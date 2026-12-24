import { ordinal } from "../places/place.model.js";
import type { CheckIn, PlaceActivity, VisitKey } from "./visit.model.js";

export interface VisitStore {
  bookmarks(userId: number, datasetVersionId: number): Promise<string[]>;
  checkIns(userId: number, datasetVersionId: number): Promise<CheckIn[]>;
  activity(key: VisitKey): Promise<PlaceActivity>;
  setBookmark(key: VisitKey, saved: boolean): Promise<void>;
  checkIn(key: VisitKey, at: Date): Promise<string>;
  review(key: VisitKey, stars: number): Promise<boolean>;
}

interface MemoryVisit extends VisitKey {
  wantToGo: boolean;
  checkedInAt: string | null;
  stars: number | null;
}

const indexOf = (key: VisitKey) =>
  JSON.stringify([key.userId, key.datasetVersionId, key.placeId]);

export class MemoryVisitStore implements VisitStore {
  private readonly rows = new Map<string, MemoryVisit>();

  private row(key: VisitKey): MemoryVisit {
    const index = indexOf(key);
    const existing = this.rows.get(index);
    if (existing) return existing;
    const row = { ...key, wantToGo: false, checkedInAt: null, stars: null };
    this.rows.set(index, row);
    return row;
  }

  private own(userId: number, datasetVersionId: number) {
    return [...this.rows.values()]
      .filter(
        (row) =>
          row.userId === userId && row.datasetVersionId === datasetVersionId,
      )
      .sort((left, right) => ordinal(left.placeId, right.placeId));
  }

  bookmarks(userId: number, datasetVersionId: number): Promise<string[]> {
    return Promise.resolve(
      this.own(userId, datasetVersionId)
        .filter((row) => row.wantToGo)
        .map((row) => row.placeId),
    );
  }

  checkIns(userId: number, datasetVersionId: number): Promise<CheckIn[]> {
    return Promise.resolve(
      this.own(userId, datasetVersionId).flatMap(({ placeId, checkedInAt }) =>
        checkedInAt === null ? [] : [{ placeId, checkedInAt }],
      ),
    );
  }

  activity(key: VisitKey): Promise<PlaceActivity> {
    const row = this.rows.get(indexOf(key));
    let count = 0;
    let total = 0;
    for (const row of this.rows.values()) {
      if (
        row.datasetVersionId === key.datasetVersionId &&
        row.placeId === key.placeId &&
        row.stars !== null
      ) {
        count += 1;
        total += row.stars;
      }
    }
    return Promise.resolve({
      wantToGo: row?.wantToGo ?? false,
      checkedInAt: row?.checkedInAt ?? null,
      myStars: row?.stars ?? null,
      rating: { count, averageStars: count ? total / count : null },
    });
  }

  setBookmark(key: VisitKey, saved: boolean): Promise<void> {
    this.row(key).wantToGo = saved;
    return Promise.resolve();
  }

  checkIn(key: VisitKey, at: Date): Promise<string> {
    const row = this.row(key);
    row.checkedInAt ??= at.toISOString();
    return Promise.resolve(row.checkedInAt);
  }

  review(key: VisitKey, stars: number): Promise<boolean> {
    const row = this.rows.get(indexOf(key));
    if (!row?.checkedInAt) return Promise.resolve(false);
    row.stars = stars;
    return Promise.resolve(true);
  }
}
