// The only way the agent reaches a tool. Every call is counted by RunLimits
// before it starts, written to the tool log with its raw arguments, and run
// against the deadline. See docs/contract/eval.md, section 7.

import type { PlanWarning } from "../plans/planning.model.js";
import type { RunLimits } from "./limits.js";

// A call as the model made it. Arguments stay raw: malformed JSON is kept as
// the string the model sent.
export interface ToolCall {
  readonly tool: string;
  readonly args: unknown;
}

// Bad arguments are an answer to the model, not the end of the run.
export type ToolResult =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly error: string };

export type ToolRunner = (
  call: ToolCall,
  signal: AbortSignal,
) => Promise<ToolResult>;

// One line of tool-log.jsonl, without the request id the agent command adds.
export interface ToolLogLine {
  readonly seq: number; // from 1, across propose and build
  readonly tool: string;
  readonly args: unknown;
}

export type Called =
  | { readonly ok: true; readonly result: ToolResult }
  | { readonly ok: false; readonly warning: PlanWarning };

export class LimitedTools {
  // Calls refused at a limit. They never ran, so they are not tool-log
  // lines; they are kept for the run's diagnostics instead of being hidden.
  readonly refused: ToolCall[] = [];

  // `log` holds the lines of earlier phases; build passes propose's.
  constructor(
    private readonly runner: ToolRunner,
    private readonly limits: RunLimits,
    readonly log: ToolLogLine[] = [],
  ) {}

  async call(call: ToolCall): Promise<Called> {
    const stop = this.limits.startToolCall();
    if (stop) {
      this.refused.push(call);
      return { ok: false, warning: stop };
    }
    const seq = this.log.length + 1;
    this.log.push({ seq, tool: call.tool, args: call.args });
    const timed = await this.limits.withinDeadline((signal) =>
      this.runner(call, signal),
    );
    if (!timed.ok) return timed;
    return { ok: true, result: timed.value };
  }
}
