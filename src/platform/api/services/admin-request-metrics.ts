/**
 * One definition of a "request" for every admin count.
 *
 * A request is a client project. When CS sends an AI session to the studio a
 * second (studio) project is created for the same brand + service; the pair is
 * ONE request, routed Hybrid. Status comes from the request's designer task
 * when there is one (studio project status is never updated), else from the
 * project status (AI sessions keep it current). An open staff escalation on a
 * not-yet-finished request makes it "escalated".
 *
 * Used by the dashboard analytics and the organization list/detail so the same
 * request is counted the same way everywhere.
 */
import mongoose from "mongoose";
import Projects from "../../../models/projects.model";
import Tasks from "../../../models/tasks.model";
import Escalations, { OPEN_ESCALATION_STATUSES } from "../../../models/escalations.model";
import {
  isDemoCustomerUserId,
  isDemoOrganizationId,
  isDemoTitle,
  loadAdminDemoExclusions,
} from "./admin-demo-filter";

export type RequestRoute = "ai" | "hybrid" | "human";
export type RequestBucket =
  | "in_progress"
  | "pending_review"
  | "with_client"
  | "escalated"
  | "completed";

export const REQUEST_BUCKET_LABEL: Record<RequestBucket, string> = {
  in_progress: "In Progress",
  pending_review: "Pending Review",
  with_client: "With Client",
  escalated: "Escalated",
  completed: "Completed",
};

export const REQUEST_BUCKET_COLOR: Record<RequestBucket, string> = {
  completed: "#10b981",
  in_progress: "#ff0056",
  pending_review: "#f59e0b",
  with_client: "#06b6d4",
  escalated: "#ef4444",
};

/** SLA limits agreed for each route (human uses the task deadline when set). */
export const SLA_LIMIT_MS: Record<RequestRoute, number> = {
  ai: 2 * 60 * 60 * 1000,
  hybrid: 48 * 60 * 60 * 1000,
  human: 72 * 60 * 60 * 1000,
};

/** Exact task status → bucket (tasks.model enum). */
export function taskStatusBucket(status?: string | null): Exclude<RequestBucket, "escalated"> {
  switch (String(status ?? "").toLowerCase().trim()) {
    case "approved":
    case "completed":
      return "completed";
    case "submitted":
    case "admin_qc":
      return "pending_review";
    case "client_review":
      return "with_client";
    // todo, progress, revision, feedback (client asked for changes → designer works)
    default:
      return "in_progress";
  }
}

/** Exact project status → bucket (projects.model enum). */
export function projectStatusBucket(status?: string | null): Exclude<RequestBucket, "escalated"> {
  switch (String(status ?? "").toLowerCase().trim()) {
    case "approved":
    case "delivered":
    case "closed":
      return "completed";
    // planning, initiated, revision (client refining), on-hold
    default:
      return "in_progress";
  }
}

export type RequestProject = {
  _id: unknown;
  userId?: unknown;
  orgId?: unknown;
  title?: string | null;
  status?: string | null;
  origin?: string | null;
  executionId?: string | null;
  creationMode?: string | null;
  brandId?: unknown;
  productPath?: string | null;
  createdAt?: Date | string | null;
  updatedAt?: Date | string | null;
  approvedAt?: Date | string | null;
};

export type RequestTask = {
  _id?: unknown;
  project?: unknown;
  status?: string | null;
  deadline?: Date | string | null;
  completionDate?: Date | string | null;
  createdAt?: Date | string | null;
  updatedAt?: Date | string | null;
};

/** Project made by the client's AI/hybrid creative session (not studio work). */
export function isAiSessionProject(project: {
  origin?: string | null;
  executionId?: string | null;
}): boolean {
  return (
    String(project.origin ?? "").toLowerCase() === "ai_creative" ||
    Boolean(String(project.executionId ?? "").trim())
  );
}

export function collabScopeKey(brandId?: unknown, productPath?: string | null): string | null {
  const brand = brandId ? String(brandId).trim() : "";
  const path = String(productPath ?? "").trim();
  if (!brand || !path || path === "unspecified") return null;
  return `${brand}|${path}`;
}

export function projectRouteOf(project: {
  origin?: string | null;
  executionId?: string | null;
  creationMode?: string | null;
}): RequestRoute {
  const mode = String(project.creationMode ?? "").toLowerCase();
  if (mode.includes("hybrid")) return "hybrid";
  if (mode === "ai" || mode === "ai_only" || mode === "ai_creative") return "ai";
  if (isAiSessionProject(project)) return "ai";
  return "human";
}

function toTime(value: unknown): number {
  if (!value) return 0;
  const t = new Date(value as string).getTime();
  return Number.isFinite(t) ? t : 0;
}

/**
 * Pair each studio project with the latest earlier AI session of the same
 * brand + service (same rule the org detail page always used).
 * Input order is preserved; indexes refer to `projects`.
 */
export function pairStudioWithAiSessions(projects: RequestProject[]): {
  studioSourceIndex: Map<number, number>;
  consumedAiIndexes: Set<number>;
} {
  const studioSourceIndex = new Map<number, number>();
  const consumedAiIndexes = new Set<number>();
  const studios = projects
    .map((project, index) => ({ project, index }))
    .filter(({ project }) => !isAiSessionProject(project))
    .sort((a, b) => toTime(a.project.createdAt) - toTime(b.project.createdAt));
  for (const { project: studio, index: studioIndex } of studios) {
    const scope = collabScopeKey(studio.brandId, studio.productPath);
    if (!scope) continue;
    const studioAt = toTime(studio.createdAt);
    let best = -1;
    let bestAt = -Infinity;
    projects.forEach((candidate, index) => {
      if (consumedAiIndexes.has(index) || !isAiSessionProject(candidate)) return;
      if (collabScopeKey(candidate.brandId, candidate.productPath) !== scope) return;
      const at = toTime(candidate.createdAt);
      if (at <= studioAt && at > bestAt) {
        best = index;
        bestAt = at;
      }
    });
    if (best >= 0) {
      studioSourceIndex.set(studioIndex, best);
      consumedAiIndexes.add(best);
    }
  }
  return { studioSourceIndex, consumedAiIndexes };
}

export type RequestRow = {
  /** The project shown for this request (studio project for a hybrid pair). */
  projectId: string;
  /** Every project id that belongs to this request. */
  projectIds: string[];
  orgKey: string;
  customerUserId: string;
  route: RequestRoute;
  bucket: RequestBucket;
  /** Work bucket ignoring escalation. */
  workBucket: Exclude<RequestBucket, "escalated">;
  createdAt: Date | null;
  completedAt: Date | null;
  deadline: Date | null;
  hasTask: boolean;
  openEscalations: number;
};

function latestTask(tasks: RequestTask[] | undefined): RequestTask | undefined {
  if (!tasks?.length) return undefined;
  return [...tasks].sort(
    (a, b) => toTime(b.updatedAt ?? b.createdAt) - toTime(a.updatedAt ?? a.createdAt)
  )[0];
}

function orgKeyOf(project: RequestProject): string {
  return project.orgId ? String(project.orgId) : project.userId ? `user:${String(project.userId)}` : "";
}

/**
 * Turn one set of projects into request rows. Pairing is done per org so a
 * studio project only absorbs AI sessions of the same client.
 */
export function buildRequestRows(input: {
  projects: RequestProject[];
  tasksByProject: Map<string, RequestTask[]>;
  openEscalationsByProject: Map<string, number>;
  /** All projects already belong to one org (org detail): pair across them. */
  singleOrg?: boolean;
}): RequestRow[] {
  const byOrg = new Map<string, RequestProject[]>();
  for (const project of input.projects) {
    const key = input.singleOrg ? "org" : orgKeyOf(project);
    const list = byOrg.get(key) ?? [];
    list.push(project);
    byOrg.set(key, list);
  }

  const rows: RequestRow[] = [];
  for (const [orgKey, projects] of byOrg) {
    const { studioSourceIndex, consumedAiIndexes } = pairStudioWithAiSessions(projects);
    projects.forEach((project, index) => {
      if (consumedAiIndexes.has(index)) return;
      const sourceIndex = studioSourceIndex.get(index);
      const source = sourceIndex != null ? projects[sourceIndex] : undefined;
      const projectId = String(project._id);
      const projectIds = source ? [projectId, String(source._id)] : [projectId];

      const tasks = projectIds.flatMap((id) => input.tasksByProject.get(id) ?? []);
      const task = latestTask(tasks);
      const workBucket = task ? taskStatusBucket(task.status) : projectStatusBucket(project.status);
      const openEscalations = projectIds.reduce(
        (sum, id) => sum + (input.openEscalationsByProject.get(id) ?? 0),
        0
      );
      const bucket: RequestBucket =
        workBucket !== "completed" && openEscalations > 0 ? "escalated" : workBucket;

      const createdAtMs = toTime(source?.createdAt ?? project.createdAt);
      let completedAt: Date | null = null;
      if (workBucket === "completed") {
        const ms = task
          ? toTime(task.completionDate) || toTime(project.approvedAt) || toTime(task.updatedAt)
          : toTime(project.approvedAt) || toTime(project.updatedAt);
        completedAt = ms ? new Date(ms) : null;
      }
      const deadlineMs = toTime(task?.deadline);

      rows.push({
        projectId,
        projectIds,
        orgKey,
        customerUserId: project.userId ? String(project.userId) : "",
        route: source ? "hybrid" : projectRouteOf(project),
        bucket,
        workBucket,
        createdAt: createdAtMs ? new Date(createdAtMs) : null,
        completedAt,
        deadline: deadlineMs ? new Date(deadlineMs) : null,
        hasTask: Boolean(task),
        openEscalations,
      });
    });
  }
  return rows;
}

export type SlaOutcome = "met" | "missed" | "pending";

/**
 * AI 2 h, Hybrid 48 h, Human 72 h (or the designer task deadline when set),
 * measured from the client's request to approval. Open requests already past
 * their limit count as missed.
 */
export function slaOutcome(row: RequestRow, now = new Date()): SlaOutcome {
  if (!row.createdAt) return "pending";
  const due =
    row.route === "human" && row.deadline
      ? row.deadline.getTime()
      : row.createdAt.getTime() + SLA_LIMIT_MS[row.route];
  if (row.workBucket === "completed") {
    if (!row.completedAt) return "pending";
    return row.completedAt.getTime() <= due ? "met" : "missed";
  }
  return now.getTime() > due ? "missed" : "pending";
}

export function slaCompliance(rows: RequestRow[], now = new Date()): {
  rate?: number;
  met: number;
  missed: number;
} {
  let met = 0;
  let missed = 0;
  for (const row of rows) {
    const outcome = slaOutcome(row, now);
    if (outcome === "met") met += 1;
    else if (outcome === "missed") missed += 1;
  }
  const total = met + missed;
  return { rate: total ? met / total : undefined, met, missed };
}

/** Load every non-demo request (optionally one org), with tasks + open escalations. */
export async function loadRequestRows(filter: {
  crossTenant: boolean;
  organizationId?: string;
}): Promise<RequestRow[]> {
  const exclusions = await loadAdminDemoExclusions();
  const query: Record<string, unknown> = {};
  if (!filter.crossTenant && filter.organizationId) {
    if (!mongoose.isValidObjectId(filter.organizationId)) return [];
    const orgId = new mongoose.Types.ObjectId(filter.organizationId);
    const { default: Organizations } = await import("../../../models/organization.model");
    const org = await Organizations.findById(orgId).select("owner").lean();
    query.$or = [{ orgId }, ...(org?.owner ? [{ userId: org.owner }] : [])];
  } else if (!filter.crossTenant) {
    return [];
  }

  const projects = (await Projects.find(query)
    .select(
      "_id userId orgId title status origin executionId creationMode brandId productPath createdAt updatedAt approvedAt"
    )
    .lean()) as RequestProject[];

  const live = projects.filter(
    (p) =>
      !isDemoTitle(p.title) &&
      !isDemoOrganizationId(p.orgId ? String(p.orgId) : "", exclusions) &&
      !isDemoCustomerUserId(p.userId ? String(p.userId) : "", exclusions)
  );
  const groups = new Map<string, RequestProject[]>();
  for (const project of live) {
    const key = orgKeyOf(project);
    const list = groups.get(key) ?? [];
    list.push(project);
    groups.set(key, list);
  }
  const byGroup = await buildRowsForProjectGroups(groups);
  return [...byGroup.values()].flat();
}

/** Request rows for one org's projects (org detail). */
export async function buildRowsForProjects(projects: RequestProject[]): Promise<RequestRow[]> {
  const out = await buildRowsForProjectGroups(new Map([["org", projects]]));
  return out.get("org") ?? [];
}

/**
 * Tasks + open escalations for every project in one query each, then request
 * rows per group (each group = one client org).
 */
export async function buildRowsForProjectGroups(
  groups: Map<string, RequestProject[]>
): Promise<Map<string, RequestRow[]>> {
  const all = new Map<string, RequestProject>();
  for (const list of groups.values()) for (const p of list) all.set(String(p._id), p);
  const projectIds = [...all.values()].map((p) => p._id);
  const [tasks, escalations] = projectIds.length
    ? await Promise.all([
        Tasks.find({ project: { $in: projectIds } })
          .select("project status deadline completionDate createdAt updatedAt")
          .lean(),
        Escalations.find({
          project: { $in: projectIds },
          status: { $in: OPEN_ESCALATION_STATUSES },
        })
          .select("project")
          .lean(),
      ])
    : [[], []];
  const tasksByProject = new Map<string, RequestTask[]>();
  for (const task of tasks as unknown as RequestTask[]) {
    const key = String(task.project);
    const list = tasksByProject.get(key) ?? [];
    list.push(task);
    tasksByProject.set(key, list);
  }
  const openEscalationsByProject = new Map<string, number>();
  for (const esc of escalations as Array<{ project?: unknown }>) {
    const key = String(esc.project);
    openEscalationsByProject.set(key, (openEscalationsByProject.get(key) ?? 0) + 1);
  }
  const out = new Map<string, RequestRow[]>();
  for (const [key, projects] of groups) {
    out.set(
      key,
      buildRequestRows({ projects, tasksByProject, openEscalationsByProject, singleOrg: true })
    );
  }
  return out;
}

/** Open (unresolved) staff escalations, optionally for one org. */
export async function countOpenEscalations(filter: {
  crossTenant: boolean;
  organizationId?: string;
}): Promise<number> {
  const query: Record<string, unknown> = { status: { $in: OPEN_ESCALATION_STATUSES } };
  if (!filter.crossTenant) {
    if (!filter.organizationId || !mongoose.isValidObjectId(filter.organizationId)) return 0;
    query.orgId = new mongoose.Types.ObjectId(filter.organizationId);
  }
  try {
    const exclusions = await loadAdminDemoExclusions();
    const demoOrgIds = [...exclusions.organizationIds]
      .filter((id) => mongoose.isValidObjectId(id))
      .map((id) => new mongoose.Types.ObjectId(id));
    if (filter.crossTenant && demoOrgIds.length) query.orgId = { $nin: demoOrgIds };
    return await Escalations.countDocuments(query);
  } catch {
    return 0;
  }
}
