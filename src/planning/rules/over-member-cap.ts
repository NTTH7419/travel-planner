// No member spends more than they may: the personal amount on a personal
// trip, or in a group the lowest cap any member set. That cap binds every
// member, including those with no cap or a larger one. A group where nobody
// set a cap is bound only by its total (over-group-total).

import type { TripContext } from "../../trips/trip.context.js";
import { knownSpending } from "../cost.js";
import { overMemberCap } from "../violations.js";
import type { Rule } from "./rule.js";

// What every member may spend, and how to name it in a message.
interface MemberLimit {
  readonly vnd: bigint;
  readonly name: string;
}

export const overMemberCapViolations: Rule = ({ stops, context, catalog }) => {
  const limit = memberLimit(context);
  if (!limit) return [];
  const spending = knownSpending(stops, context, catalog);
  const spentByMember = [...spending.perMember];
  const overspenders = spentByMember.filter(([, vnd]) => vnd > limit.vnd);
  return overspenders.map(([alias, vnd]) =>
    overMemberCap(alias, vnd, limit.name),
  );
};

function memberLimit({
  budget,
  participants,
}: TripContext): MemberLimit | null {
  if (budget.mode === "individual")
    return { vnd: BigInt(budget.amountVnd), name: "the personal amount" };
  const caps = participants.flatMap(({ capVnd }) =>
    capVnd === null ? [] : [capVnd],
  );
  if (caps.length === 0) return null;
  const lowest = Math.min(...caps);
  return { vnd: BigInt(lowest), name: "the lowest cap in the group" };
}
