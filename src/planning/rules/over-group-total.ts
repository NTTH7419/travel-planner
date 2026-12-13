// A group's spending, summed over every member, stays within its total. A
// personal trip has no group total; its amount is over-member-cap's.

import { knownSpending } from "../cost.js";
import { overGroupTotal } from "../violations.js";
import type { Rule } from "./rule.js";

export const overGroupTotalViolations: Rule = ({ stops, context, catalog }) => {
  const { budget } = context;
  if (budget.mode !== "group") return [];
  const groupTotal = BigInt(budget.totalBudgetVnd);
  const spending = knownSpending(stops, context, catalog);
  if (spending.total <= groupTotal) return [];
  return [overGroupTotal(spending.total, groupTotal)];
};
