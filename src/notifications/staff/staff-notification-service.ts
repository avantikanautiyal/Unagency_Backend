/**
 * Stores Admin-app (staff) notifications in the shared Notifications collection.
 * Rows carry metadata.audience = "staff" so the Admin app lists only these;
 * the change stream in notification-realtime.ts pushes them live.
 * Never throws: callers fire-and-forget from request handlers.
 */
import mongoose from "mongoose";
import Notifications from "../../models/notification.model";
import Users from "../../models/users.model";
import Staff from "../../models/staff.model";
import Tasks from "../../models/tasks.model";
import Projects from "../../models/projects.model";
import Organizations from "../../models/organization.model";
import Requirement from "../../models/requestProject.model";
import Escalations from "../../models/escalations.model";
import {
  renderStaffContext,
  renderStaffText,
  staffTemplate,
  type StaffRole,
  type StaffVars,
} from "./staff-notification-catalog";

export type StaffRef = {
  taskId?: string;
  projectId?: string;
  requirementId?: string;
  escalationId?: string;
  orgId?: string;
  customerUserId?: string;
  conversationId?: string;
  resourceUserId?: string;
};

const BACKEND_ROLE: Record<StaffRole, string> = {
  cs: "servicing",
  resource: "resource",
  admin: "admin",
  superadmin: "superadmin",
};

export function staffRoleOf(backendRole?: string | null): StaffRole | null {
  switch (String(backendRole ?? "").toLowerCase()) {
    case "servicing":
      return "cs";
    case "resource":
      return "resource";
    case "admin":
      return "admin";
    case "superadmin":
      return "superadmin";
    default:
      return null;
  }
}

const oid = (v: unknown): string | undefined => {
  const raw =
    v && typeof v === "object" && "_id" in (v as object)
      ? String((v as { _id: unknown })._id)
      : v == null
        ? ""
        : String(v);
  return mongoose.isValidObjectId(raw) ? raw : undefined;
};

const shortId = (prefix: string, id?: string) =>
  id ? `${prefix}-${id.slice(-6).toUpperCase()}` : undefined;

function categorySlug(section: string): string {
  return "staff_" + section.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
}

export async function staffUserIdsWithRole(role: StaffRole): Promise<string[]> {
  const rows = await Users.find({ role: BACKEND_ROLE[role], isActive: { $ne: false } })
    .select("_id")
    .lean();
  return rows.map((r) => String(r._id));
}

export async function staffToUserId(staffId: unknown): Promise<string | undefined> {
  const id = oid(staffId);
  if (!id) return undefined;
  const staff = await Staff.findById(id).select("userId").lean();
  return oid(staff?.userId);
}

/** Everything a template may need, resolved from whatever ids are known. */
export type StaffContext = {
  ref: StaffRef;
  vars: Record<string, string>;
  csUserIds: string[];
  resourceUserIds: string[];
  taskPriority?: string;
};

export async function loadStaffContext(input: StaffRef): Promise<StaffContext> {
  const ref: StaffRef = { ...input };
  const vars: Record<string, string> = {};
  const csUserIds = new Set<string>();
  const resourceUserIds = new Set<string>();
  let taskPriority: string | undefined;

  try {
    if (ref.escalationId) {
      const esc = await Escalations.findById(ref.escalationId).lean();
      if (esc) {
        ref.taskId ??= oid(esc.task);
        ref.projectId ??= oid(esc.project);
        ref.orgId ??= oid(esc.orgId);
        ref.customerUserId ??= oid(esc.customerUserId);
        vars["ESC ID"] = `ESC-${String(esc._id).slice(-4).toUpperCase()}`;
        vars["Severity"] = esc.status === "resolved" ? "Resolved" : "Open";
      }
    }
    if (ref.taskId) {
      const task = await Tasks.findById(ref.taskId)
        .select("title project assignedTo assignedBy priority deadline status")
        .lean();
      if (task) {
        ref.projectId ??= oid(task.project);
        vars["TASK ID"] = shortId("TASK", String(task._id))!;
        taskPriority = String(task.priority ?? "");
        vars["Priority"] = taskPriority ? taskPriority[0].toUpperCase() + taskPriority.slice(1) : "";
        if (task.deadline) vars["Deadline"] = new Date(task.deadline as any).toDateString();
        const [resUser, csUser] = await Promise.all([
          staffToUserId(task.assignedTo),
          staffToUserId(task.assignedBy),
        ]);
        if (resUser) resourceUserIds.add(resUser);
        if (csUser) csUserIds.add(csUser);
        if (!vars["Project Name"] && task.title) vars["Project Name"] = task.title;
      }
    }
    if (ref.projectId) {
      const project = await Projects.findById(ref.projectId)
        .select("title userId orgId creationMode resource")
        .lean();
      if (project) {
        vars["Project Name"] = project.title || vars["Project Name"] || "";
        vars["REQ ID"] ??= shortId("REQ", String(project._id))!;
        ref.customerUserId ??= oid(project.userId);
        ref.orgId ??= oid(project.orgId);
        const mode = String((project as { creationMode?: string }).creationMode ?? "");
        if (mode) vars["Route"] = mode === "ai" ? "AI" : mode[0].toUpperCase() + mode.slice(1);
        if (!ref.taskId) {
          // Project-level event: resources on any open task of this project.
          const tasks = await Tasks.find({
            project: project._id,
            status: { $nin: ["approved", "completed"] },
          })
            .select("assignedTo assignedBy")
            .lean();
          for (const t of tasks) {
            const [r, c] = await Promise.all([staffToUserId(t.assignedTo), staffToUserId(t.assignedBy)]);
            if (r) resourceUserIds.add(r);
            if (c) csUserIds.add(c);
          }
        }
      }
    }
    if (ref.requirementId) {
      const req = await Requirement.findById(ref.requirementId)
        .select("title userId assignedCs creationMode")
        .lean();
      if (req) {
        vars["Project Name"] ||= String(req.title ?? "");
        vars["REQ ID"] = shortId("REQ", String(req._id))!;
        ref.customerUserId ??= oid(req.userId);
        const cs = await staffToUserId((req as { assignedCs?: unknown }).assignedCs);
        if (cs) csUserIds.add(cs);
      }
    }
    if (ref.customerUserId) {
      const customer = await Users.findById(ref.customerUserId)
        .select("name relationship_manager")
        .lean();
      if (customer) {
        vars["Client Name"] = String(customer.name ?? "");
        const rm = await staffToUserId(customer.relationship_manager);
        if (rm) csUserIds.add(rm);
      }
      if (!ref.orgId) {
        const org = await Organizations.findOne({ owner: ref.customerUserId }).select("_id").lean();
        ref.orgId = oid(org?._id);
      }
    }
    if (ref.orgId) {
      const org = await Organizations.findById(ref.orgId).select("companyName").lean();
      if (org?.companyName) vars["Organisation"] = org.companyName;
      vars["ORG ID"] = shortId("ORG", ref.orgId)!;
    }
    if (!vars["Organisation"] && vars["Client Name"]) vars["Organisation"] = vars["Client Name"];
    if (resourceUserIds.size) {
      const users = await Users.find({ _id: { $in: [...resourceUserIds] } }).select("name").lean();
      vars["Resource Name"] = users.map((u) => u.name).filter(Boolean).join(", ");
      vars["Resource"] = vars["Resource Name"];
    }
    if (csUserIds.size) {
      const users = await Users.find({ _id: { $in: [...csUserIds] } }).select("name").lean();
      vars["CS Name"] = users.map((u) => u.name).filter(Boolean)[0] ?? "";
      vars["CS Owner"] = vars["CS Name"];
      vars["Owner"] = vars["CS Name"];
    }
  } catch (err) {
    console.warn("[staff-notify] context lookup failed:", err instanceof Error ? err.message : err);
  }

  return {
    ref,
    vars,
    csUserIds: [...csUserIds],
    resourceUserIds: [...resourceUserIds],
    taskPriority,
  };
}

export async function notifyStaff(input: {
  role: StaffRole;
  row: number;
  userIds: string[];
  vars?: StaffVars;
  ref?: StaffRef;
  /** Scoped per user + row; repeat calls with the same key are ignored. */
  dedupeKey?: string;
  /** Skip this user (the person who did the action) unless the row is an Update. */
  actorUserId?: string;
}): Promise<number> {
  try {
    const tpl = staffTemplate(input.role, input.row);
    const vars = input.vars ?? {};
    const eventKey = `STAFF_${input.role.toUpperCase()}_${input.row}`;
    const title = renderStaffText(tpl.title, vars);
    const description = renderStaffText(tpl.description, vars);
    const context = renderStaffContext(tpl.context, vars);
    const recipients = [...new Set(input.userIds.filter((id) => mongoose.isValidObjectId(id)))].filter(
      (id) => tpl.priority === "Update" || id !== input.actorUserId
    );
    let sent = 0;
    for (const userId of recipients) {
      try {
        await Notifications.create({
          userId: new mongoose.Types.ObjectId(userId),
          eventKey,
          title,
          description,
          type: "COMMON",
          notificationType: tpl.priority.toLowerCase(),
          category: categorySlug(tpl.section),
          action: "",
          actionText: tpl.cta,
          symbol: "•",
          entityType: input.ref?.taskId ? "task" : input.ref?.projectId ? "project" : undefined,
          entityId: input.ref?.taskId ?? input.ref?.projectId ?? input.ref?.requirementId,
          channels: ["in_app"],
          metadata: {
            audience: "staff",
            staffRole: input.role,
            row: input.row,
            section: tpl.section,
            priority: tpl.priority,
            context,
            ref: input.ref ?? {},
          },
          ...(input.dedupeKey ? { dedupeKey: `${userId}:${eventKey}:${input.dedupeKey}` } : {}),
        });
        sent += 1;
      } catch (err: any) {
        if (err?.code !== 11000) throw err;
      }
    }
    return sent;
  } catch (err) {
    console.error(`[staff-notify] ${input.role} #${input.row} failed`, err);
    return 0;
  }
}
