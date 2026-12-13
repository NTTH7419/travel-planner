// When a limit ends a run, the user still gets the best draft the agent
// made: the one with the fewest violations, as a private draft with a
// warning. It is never shared. See docs/contract/eval.md, section 7.

import type { PlanStop } from "../planning/plan.schema.js";
import type { Violation } from "../planning/validator.js";

// A draft that passed the plan schema, with what the validator said.
export interface CheckedDraft {
  readonly stops: readonly PlanStop[];
  readonly violations: readonly Violation[];
}

// The draft with the fewest violations. On a tie the later one wins: it has
// been repaired the most. Null when the agent made no draft at all.
export function bestDraft(
  drafts: readonly CheckedDraft[],
): CheckedDraft | null {
  let best: CheckedDraft | null = null;
  for (const draft of drafts) {
    const fewer = !best || draft.violations.length <= best.violations.length;
    if (fewer) best = draft;
  }
  return best;
}
