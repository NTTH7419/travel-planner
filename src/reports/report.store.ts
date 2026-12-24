// Storage behind problem reports: the interface, and the in-memory store for
// createApp(), tests and local work. It does not decide who may see a report.

import { pageOf, type Page, type PageRequest } from "../shared/input.js";
import type { NewReport, Report } from "./report.model.js";

export interface ReportStore {
  // The group is the plan's, or null for a personal plan.
  add(report: NewReport, groupId: number | null): Promise<Report>;
  // Both newest first.
  ofPlan(planId: number, page: PageRequest): Promise<Page<Report>>;
  ofGroup(groupId: number, page: PageRequest): Promise<Page<Report>>;
}

export class MemoryReportStore implements ReportStore {
  private readonly rows: { report: Report; groupId: number | null }[] = [];

  async add(report: NewReport, groupId: number | null): Promise<Report> {
    const stored = { id: this.rows.length + 1, ...report };
    this.rows.unshift({ report: stored, groupId });
    return stored;
  }

  async ofPlan(planId: number, page: PageRequest): Promise<Page<Report>> {
    const rows = this.rows.filter(({ report }) => report.planId === planId);
    return pageOf(
      rows.map(({ report }) => report),
      page,
    );
  }

  async ofGroup(groupId: number, page: PageRequest): Promise<Page<Report>> {
    const rows = this.rows.filter((row) => row.groupId === groupId);
    return pageOf(
      rows.map(({ report }) => report),
      page,
    );
  }
}
