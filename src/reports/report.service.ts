// Report use cases. Whoever sees a saved plan may report a stop and read the
// plan's reports; the planning service decides who sees a plan.

import { visibleGroup } from "../groups/group.service.js";
import type { GroupStore } from "../groups/group.store.js";
import {
  revisionConflict,
  type PlanningService,
} from "../plans/planning.service.js";
import { pageFrom, type ReadBody } from "../shared/input.js";
import { invalid, ProblemError } from "../shared/problem-error.js";
import { readReport, unknownStop, type Report } from "./report.model.js";
import type { ReportStore } from "./report.store.js";

export interface ReportServiceDeps {
  readonly reports: ReportStore;
  readonly plans: PlanningService;
  readonly groups: GroupStore;
  readonly now: () => Date;
}

export class ReportService {
  constructor(private readonly deps: ReportServiceDeps) {}

  // In the order of docs/contract/schedules.md, section 4.
  async create(
    userId: number,
    planId: number | undefined,
    readBody: ReadBody,
  ): Promise<Report> {
    const { plans, reports } = this.deps;
    const body = readBody();
    const plan = await plans.getPlan(userId, planId);
    if (plan.status !== "saved") {
      throw new ProblemError(
        "plan-not-saved",
        "Save the plan before reporting a problem with it",
      );
    }
    const { revision, stop: index, reason, note } = readReport(body);
    if (revision !== plan.revision) throw revisionConflict();
    const stop = plan.stops[index];
    if (!stop) throw invalid([unknownStop()]);

    const { groupId, runId } = await plans.originOf(plan);
    const report = await reports.add(
      {
        planId: plan.id,
        planRevision: plan.revision,
        stop: index,
        placeId: stop.placeId,
        startsAt: stop.startsAt,
        reason,
        note,
        reporterId: userId,
        createdAt: this.deps.now().toISOString(),
        runId,
      },
      groupId,
    );
    await plans.noteReport(plan, { reportId: report.id, ...report });
    return report;
  }

  async ofPlan(userId: number, planId: number | undefined, query: unknown) {
    const plan = await this.deps.plans.getPlan(userId, planId);
    const page = pageFrom(query);
    const { items, total } = await this.deps.reports.ofPlan(plan.id, page);
    return { items, ...page, total };
  }

  async ofGroup(userId: number, groupId: number | undefined, query: unknown) {
    const group = await visibleGroup(this.deps.groups, groupId, userId);
    const page = pageFrom(query);
    const { items, total } = await this.deps.reports.ofGroup(group.id, page);
    return { items, ...page, total };
  }
}
