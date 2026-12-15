// The model sketches each day as blocks of time, such as a museum in the
// morning. A block that sticks out of the day's hours is cut to fit when
// enough of it is left to mean the same thing; otherwise it is dropped.
// The sketch is only a suggestion, so fixing it here is cheaper than asking
// the model again.

import { minuteOf } from "../planning/clock.js";
import type { TripDay } from "../trips/trip.context.js";

// A day of the trip and its hours. The start place is not needed here.
export type DayHours = Pick<TripDay, "date" | "startTime" | "endTime">;

export interface FrameBlock {
  readonly start: string;
  readonly end: string;
  readonly activity: string;
}

// A short block, such as a meal, still makes sense with half of it left. A
// longer one must keep three quarters, or it is a different plan.
const SHORT_BLOCK_MINUTES = 120;
const SHORT_BLOCK_SHARE = 1 / 2;
const LONG_BLOCK_SHARE = 3 / 4;

export function fitBlocks(
  blocks: readonly FrameBlock[],
  hours: DayHours,
): FrameBlock[] {
  return blocks.flatMap((block) => {
    const fitted = fittedBlock(block, hours);
    if (!fitted) return [];
    return [fitted];
  });
}

// Times are zero-padded HH:MM, so the later of two is the larger text.
function fittedBlock(block: FrameBlock, hours: DayHours): FrameBlock | null {
  const start = later(block.start, hours.startTime);
  const end = earlier(block.end, hours.endTime);
  const length = minutesBetween(block.start, block.end);
  const inside = minutesBetween(start, end);
  if (inside <= 0) return null;
  const share = shareToKeep(length);
  if (inside < length * share) return null;
  return { ...block, start, end };
}

function shareToKeep(length: number): number {
  if (length <= SHORT_BLOCK_MINUTES) return SHORT_BLOCK_SHARE;
  return LONG_BLOCK_SHARE;
}

function minutesBetween(start: string, end: string): number {
  return minuteOf(end) - minuteOf(start);
}

function later(left: string, right: string): string {
  if (left > right) return left;
  return right;
}

function earlier(left: string, right: string): string {
  if (left < right) return left;
  return right;
}
