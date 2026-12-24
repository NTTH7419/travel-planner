// Reads of the run log: the trace and lines of one run, the dashboard and the
// SLO. Who may read what is in docs/contract/observability.md, section 2.

import type { CompanionStore } from "../companions/companion.store.js";
import type { PlanningRun, RunOutcome } from "../plans/planning.model.js";
import type { PlanningService } from "../plans/planning.service.js";
import type { PlanningStore } from "../plans/planning.store.js";
import { idFrom } from "../shared/input.js";
import { invalid, ProblemError } from "../shared/problem-error.js";
import { dashboardOf } from "./dashboard.js";
import { readEvent, readMatchEvent } from "./run-events.js";
import { ShortCache } from "./short-cache.js";
import { SLO_SECONDS, sloOf, WINDOW_DAYS } from "./slo.js";
import { logLinesOf, traceOf } from "./trace.js";

export interface ObservabilityDeps {
  readonly planning: PlanningStore;
  readonly planningService: PlanningService;
  readonly companions: Pick<CompanionStore, "eventsSince">;
  readonly opsViewerIds: ReadonlySet<number>;
  readonly now: () => Date;
}

interface RecentRuns {
  readonly from: Date;
  readonly to: Date;
  readonly runs: readonly RunOutcome[];
}

export class ObservabilityService {
  // Anyone may ask for these two, so they are not read afresh each time.
  private readonly cachedRuns = new ShortCache(() => this.readRecentRuns());
  private readonly cachedDashboard = new ShortCache(() => this.readDashboard());

  constructor(private readonly deps: ObservabilityDeps) {}

  async trace(userId: number, runId: number | undefined) {
    const run = await this.visibleRun(userId, runId);
    return traceOf(run, await this.eventsOf(run.id));
  }

  async logs(userId: number, runId: number | undefined) {
    const run = await this.visibleRun(userId, runId);
    return { items: logLinesOf(run, await this.eventsOf(run.id)) };
  }

  dashboard() {
    return this.cachedDashboard.read(this.deps.now());
  }

  async slo(query: unknown) {
    const withinSeconds = secondsFrom(query);
    const { to, runs } = await this.cachedRuns.read(this.deps.now());
    return sloOf(runs, to, withinSeconds);
  }

  private async readDashboard() {
    const { from, to, runs } = await this.readRecentRuns();
    // By their own time: a run started earlier may have been built today.
    const stored = await this.deps.planning.eventsSince(from.toISOString());
    const matches = await this.deps.companions.eventsSince(from);
    const events = [
      ...stored.map(readEvent),
      ...matches.flatMap(readMatchEvent),
    ];
    return dashboardOf(runs, events, from, to);
  }

  private async readRecentRuns(): Promise<RecentRuns> {
    const to = this.deps.now();
    const from = new Date(to.getTime() - WINDOW_DAYS * 86_400_000);
    const runs = await this.deps.planning.outcomesSince(from.toISOString());
    return { from, to, runs };
  }

  private async eventsOf(runId: number) {
    const events = await this.deps.planning.eventsOf(runId);
    return events.map(readEvent);
  }

  private async visibleRun(
    userId: number,
    runId: number | undefined,
  ): Promise<PlanningRun> {
    const { planning, planningService, opsViewerIds } = this.deps;
    const run = runId === undefined ? undefined : await planning.getRun(runId);
    if (!run) throw noSuchRun();
    const visible =
      opsViewerIds.has(userId) ||
      (await planningService.canSeeRun(userId, run));
    if (!visible) throw noSuchRun();
    const outcome = await planning.outcomeOf(run.id);
    return { ...run, ...outcome };
  }
}

function noSuchRun(): ProblemError {
  return new ProblemError("not-found", "No such run");
}

function secondsFrom(query: unknown): number {
  const value = (query as Record<string, unknown>).withinSeconds;
  if (value === undefined) return SLO_SECONDS;
  const seconds = typeof value === "string" ? idFrom(value) : undefined;
  if (seconds !== undefined && seconds <= SLO_SECONDS) return seconds;
  const pointer = "/query/withinSeconds";
  const detail = `must be a whole number from 1 to ${SLO_SECONDS}`;
  throw invalid([{ pointer, detail }]);
}

// The ids in OPS_VIEWER_IDS, such as "6,7". Anything else in it is ignored,
// so a typing mistake never opens the dashboard to more people.
export function viewerIdsFrom(setting: string | undefined): Set<number> {
  const ids = (setting ?? "").split(",").map((text) => idFrom(text.trim()));
  return new Set(ids.filter((id) => id !== undefined));
}
