/**
 * Every 15 minutes: time- and threshold-based staff notifications.
 * Thresholds (agreed Dec 11 2026, env-overridable):
 *   escalations attention ≥ 3, critical ≥ 6 · QC backlog > 10 · QC item waiting > 24 h
 *   resource high load > 5 active tasks · unassigned requests > 5 · SLA target 90 %
 *   platform overdue tasks critical ≥ 10
 * Dedupe keys include the date, so each state notifies at most once a day.
 */
import cron from "node-cron";
import Tasks from "../../models/tasks.model";
import Users from "../../models/users.model";
import Requirement from "../../models/requestProject.model";
import Escalations, { OPEN_ESCALATION_STATUSES } from "../../models/escalations.model";
import Notifications from "../../models/notification.model";
import {
  loadStaffContext,
  notifyStaff,
  staffToUserId,
  staffUserIdsWithRole,
} from "./staff-notification-service";

const num = (key: string, fallback: number) => {
  const v = Number(process.env[key]);
  return Number.isFinite(v) && v > 0 ? v : fallback;
};
export const STAFF_THRESHOLDS = {
  escalationAttention: num("STAFF_NOTIFY_ESC_ATTENTION", 3),
  escalationCritical: num("STAFF_NOTIFY_ESC_CRITICAL", 6),
  qcBacklog: num("STAFF_NOTIFY_QC_BACKLOG", 10),
  qcOverdueHours: num("STAFF_NOTIFY_QC_OVERDUE_HOURS", 24),
  resourceHighLoad: num("STAFF_NOTIFY_RESOURCE_HIGH_LOAD", 5),
  unassigned: num("STAFF_NOTIFY_UNASSIGNED", 5),
  slaTarget: num("STAFF_NOTIFY_SLA_TARGET", 0.9),
  overdueCritical: num("STAFF_NOTIFY_OVERDUE_CRITICAL", 10),
};

const ACTIVE = ["todo", "progress", "feedback", "revision"];
const today = () => new Date().toISOString().slice(0, 10);

async function deadlines(): Promise<void> {
  const now = new Date();
  const in24h = new Date(now.getTime() + 24 * 3600 * 1000);
  const endOfDay = new Date(now);
  endOfDay.setHours(23, 59, 59, 999);
  const tasks = await Tasks.find({ status: { $in: ACTIVE }, deadline: { $lte: in24h } })
    .select("_id deadline status")
    .lean();
  for (const task of tasks) {
    const taskId = String(task._id);
    const due = new Date(task.deadline as unknown as string);
    if (due < now) {
      const ctx = await loadStaffContext({ taskId });
      const common = { vars: ctx.vars, ref: ctx.ref, dedupeKey: `${taskId}:overdue` };
      await notifyStaff({ role: "resource", row: 34, userIds: ctx.resourceUserIds, ...common });
      await notifyStaff({ role: "cs", row: 56, userIds: ctx.csUserIds, ...common });
      await notifyStaff({ role: "admin", row: 53, userIds: await staffUserIdsWithRole("admin"), ...common });
      await notifyStaff({
        role: "superadmin",
        row: 47,
        userIds: await staffUserIdsWithRole("superadmin"),
        ...common,
      });
      continue;
    }
    const ctx = await loadStaffContext({ taskId });
    if (due <= endOfDay) {
      await notifyStaff({
        role: "resource",
        row: 33,
        userIds: ctx.resourceUserIds,
        vars: ctx.vars,
        ref: ctx.ref,
        dedupeKey: `${taskId}:due:${today()}`,
      });
    } else {
      const draftSent = await Notifications.exists({
        eventKey: { $in: ["STAFF_RESOURCE_50", "STAFF_RESOURCE_52"] },
        "metadata.ref.taskId": taskId,
      });
      await notifyStaff({
        role: "resource",
        row: draftSent ? 32 : 31,
        userIds: ctx.resourceUserIds,
        vars: ctx.vars,
        ref: ctx.ref,
        dedupeKey: `${taskId}:approaching`,
      });
      if (!draftSent) {
        await notifyStaff({
          role: "admin",
          row: 54,
          userIds: await staffUserIdsWithRole("admin"),
          vars: ctx.vars,
          ref: ctx.ref,
          dedupeKey: `${taskId}:first-draft-risk`,
        });
      }
    }
  }

  const overdueCount = await Tasks.countDocuments({ status: { $in: ACTIVE }, deadline: { $lt: now } });
  if (overdueCount >= STAFF_THRESHOLDS.overdueCritical) {
    await notifyStaff({
      role: "superadmin",
      row: 4,
      userIds: await staffUserIdsWithRole("superadmin"),
      vars: { "Overdue Count": overdueCount },
      dedupeKey: `overdue-load:${today()}`,
    });
  }
}

async function escalationLoad(): Promise<void> {
  const open = await Escalations.find({ status: { $in: OPEN_ESCALATION_STATUSES } })
    .select("task customerUserId")
    .lean();
  const level = (count: number) =>
    count >= STAFF_THRESHOLDS.escalationCritical
      ? "critical"
      : count >= STAFF_THRESHOLDS.escalationAttention
        ? "attention"
        : null;

  const global = level(open.length);
  if (global) {
    const vars = { "Active Escalation Count": open.length };
    const key = `esc-load:${global}:${today()}`;
    await notifyStaff({
      role: "admin",
      row: global === "critical" ? 8 : 7,
      userIds: await staffUserIdsWithRole("admin"),
      vars,
      dedupeKey: key,
    });
    await notifyStaff({
      role: "superadmin",
      row: global === "critical" ? 6 : 5,
      userIds: await staffUserIdsWithRole("superadmin"),
      vars,
      dedupeKey: key,
    });
  }

  // Per CS (task creator or client's CS owner) and per resource (task assignee).
  const perCs = new Map<string, number>();
  const perResource = new Map<string, number>();
  const taskIds = open.map((e) => e.task).filter(Boolean);
  const tasks = await Tasks.find({ _id: { $in: taskIds } }).select("assignedTo assignedBy").lean();
  const taskById = new Map(tasks.map((t) => [String(t._id), t]));
  for (const esc of open) {
    const cs = new Set<string>();
    const task = esc.task ? taskById.get(String(esc.task)) : undefined;
    if (task) {
      const [r, c] = await Promise.all([staffToUserId(task.assignedTo), staffToUserId(task.assignedBy)]);
      if (r) perResource.set(r, (perResource.get(r) ?? 0) + 1);
      if (c) cs.add(c);
    }
    if (esc.customerUserId) {
      const customer = await Users.findById(esc.customerUserId).select("relationship_manager").lean();
      const rm = await staffToUserId(customer?.relationship_manager);
      if (rm) cs.add(rm);
    }
    for (const id of cs) perCs.set(id, (perCs.get(id) ?? 0) + 1);
  }
  for (const [userId, count] of perCs) {
    const l = level(count);
    if (!l) continue;
    await notifyStaff({
      role: "cs",
      row: l === "critical" ? 99 : 98,
      userIds: [userId],
      vars: { "Active Escalation Count": count },
      dedupeKey: `esc-load:${l}:${today()}`,
    });
  }
  for (const [userId, count] of perResource) {
    const l = level(count);
    if (!l) continue;
    await notifyStaff({
      role: "resource",
      row: l === "critical" ? 114 : 113,
      userIds: [userId],
      vars: { "Active Escalation Count": count, "Critical Escalation Count": count },
      dedupeKey: `esc-load:${l}:${today()}`,
    });
  }
}

async function qcQueue(): Promise<void> {
  const inQc = await Tasks.find({ status: "admin_qc" }).select("_id updatedAt").lean();
  if (inQc.length > STAFF_THRESHOLDS.qcBacklog) {
    const vars = { "QC Queue Count": inQc.length };
    await notifyStaff({
      role: "admin",
      row: 39,
      userIds: await staffUserIdsWithRole("admin"),
      vars,
      dedupeKey: `qc-backlog:${today()}`,
    });
    await notifyStaff({
      role: "superadmin",
      row: 53,
      userIds: await staffUserIdsWithRole("superadmin"),
      vars,
      dedupeKey: `qc-backlog:${today()}`,
    });
  }
  const cutoff = Date.now() - STAFF_THRESHOLDS.qcOverdueHours * 3600 * 1000;
  for (const task of inQc) {
    if (new Date((task as { updatedAt?: Date }).updatedAt ?? 0).getTime() > cutoff) continue;
    const ctx = await loadStaffContext({ taskId: String(task._id) });
    const common = { vars: ctx.vars, ref: ctx.ref, dedupeKey: `${task._id}:qc-overdue` };
    await notifyStaff({ role: "admin", row: 40, userIds: await staffUserIdsWithRole("admin"), ...common });
    await notifyStaff({
      role: "superadmin",
      row: 64,
      userIds: await staffUserIdsWithRole("superadmin"),
      ...common,
    });
  }
}

async function resourceLoad(): Promise<void> {
  const rows = await Tasks.aggregate<{ _id: unknown; count: number }>([
    { $match: { status: { $in: [...ACTIVE, "submitted"] } } },
    { $group: { _id: "$assignedTo", count: { $sum: 1 } } },
  ]);
  const admins = await staffUserIdsWithRole("admin");
  const supers = await staffUserIdsWithRole("superadmin");
  for (const row of rows) {
    const userId = await staffToUserId(row._id);
    if (!userId) continue;
    const user = await Users.findById(userId).select("name").lean();
    const vars = {
      "Resource Name": user?.name ?? "",
      "Active Tasks": `${row.count} active tasks`,
      Utilisation: `${row.count} active tasks`,
      "Capacity %": `${row.count} active tasks`,
    };
    const lastHigh = await Notifications.findOne({ userId, eventKey: "STAFF_RESOURCE_110" })
      .sort({ createdAt: -1 })
      .select("createdAt")
      .lean();
    const lastRecovered = await Notifications.findOne({ userId, eventKey: "STAFF_RESOURCE_112" })
      .sort({ createdAt: -1 })
      .select("createdAt")
      .lean();
    const flaggedHigh =
      lastHigh && (!lastRecovered || (lastRecovered as any).createdAt < (lastHigh as any).createdAt);

    if (row.count > STAFF_THRESHOLDS.resourceHighLoad) {
      const key = `high-load:${today()}`;
      await notifyStaff({ role: "resource", row: 110, userIds: [userId], vars, dedupeKey: key });
      await notifyStaff({ role: "admin", row: 32, userIds: admins, vars, dedupeKey: `${userId}:${key}` });
      await notifyStaff({ role: "superadmin", row: 42, userIds: supers, vars, dedupeKey: `${userId}:${key}` });
    } else if (flaggedHigh) {
      const key = `recovered:${Date.now()}`;
      await notifyStaff({ role: "resource", row: 112, userIds: [userId], vars, dedupeKey: key });
      await notifyStaff({ role: "admin", row: 59, userIds: admins, vars, dedupeKey: `${userId}:${key}` });
    }
  }
}

async function unassignedWork(): Promise<void> {
  const count = await Requirement.countDocuments({
    creationMode: { $in: ["human", "hybrid"] },
    status: { $nin: ["closed", "cancelled", "rejected", "approved", "delivered"] },
    awaitingClientMessage: { $ne: true },
    $or: [{ assignedCs: { $exists: false } }, { assignedCs: null }],
  });
  if (count > STAFF_THRESHOLDS.unassigned) {
    await notifyStaff({
      role: "superadmin",
      row: 7,
      userIds: await staffUserIdsWithRole("superadmin"),
      vars: { "Unassigned Count": count, Team: "Client Servicing" },
      dedupeKey: `unassigned:${today()}`,
    });
  }
}

async function sla(): Promise<void> {
  const { loadRequestRows, slaCompliance } = await import(
    "../../platform/api/services/admin-request-metrics"
  );
  const rows = await loadRequestRows({ crossTenant: true });
  const { rate } = slaCompliance(rows);
  if (rate === undefined || rate >= STAFF_THRESHOLDS.slaTarget) return;
  await notifyStaff({
    role: "superadmin",
    row: 2,
    userIds: await staffUserIdsWithRole("superadmin"),
    vars: {
      "SLA %": `${Math.round(rate * 100)}%`,
      "Target %": `${Math.round(STAFF_THRESHOLDS.slaTarget * 100)}%`,
    },
    dedupeKey: `sla:${today()}`,
  });
}

export async function runStaffThresholdChecks(): Promise<void> {
  for (const job of [deadlines, escalationLoad, qcQueue, resourceLoad, unassignedWork, sla]) {
    try {
      await job();
    } catch (err) {
      console.error(`[staff-thresholds] ${job.name} failed`, err);
    }
  }
}

export function startStaffThresholdScheduler(): void {
  cron.schedule("*/15 * * * *", () => void runStaffThresholdChecks());
}
