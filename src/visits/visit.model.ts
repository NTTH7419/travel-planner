import { requireObject } from "../shared/input.js";
import { invalid } from "../shared/problem-error.js";

export interface VisitKey {
  readonly userId: number;
  readonly datasetVersionId: number;
  readonly placeId: string;
}

export interface CheckIn {
  readonly placeId: string;
  readonly checkedInAt: string;
}

export interface PlaceActivity {
  readonly wantToGo: boolean;
  readonly checkedInAt: string | null;
  readonly myStars: number | null;
  readonly rating: {
    readonly count: number;
    readonly averageStars: number | null;
  };
}

export function readStars(body: unknown): number {
  const { stars } = requireObject(body);
  if (
    typeof stars !== "number" ||
    !Number.isInteger(stars) ||
    stars < 1 ||
    stars > 5
  )
    throw invalid([
      { pointer: "/stars", detail: "must be an integer from 1 to 5" },
    ]);
  return stars;
}
