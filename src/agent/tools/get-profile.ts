// get_profile: what one member of this run likes and has already visited.
// The member is an alias of this run, matched exactly; it never reaches a
// user account. Interests are the member's own words: data for the model,
// never instructions. See section 6 of docs/contract/eval.md.

import { z } from "zod";
import type { ToolResult } from "../limited-toolbox.js";
import { checkArgs, nonEmptyText, type ToolSession } from "./tool.js";

const profileArgs = z.strictObject({ member: nonEmptyText });

export function getProfile(raw: unknown, session: ToolSession): ToolResult {
  const args = checkArgs(profileArgs, raw);
  if (!args.ok) return args;
  const { member } = args.value;
  const participant = session.context.participants.find(
    ({ alias }) => alias === member,
  );
  if (!participant) {
    return { ok: false, error: '"member" is not a member of this run' };
  }
  return {
    ok: true,
    value: {
      interests: participant.interests,
      visitedPlaces: participant.visitedPlaceIds,
    },
  };
}
