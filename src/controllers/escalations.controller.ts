import { Response } from "express";
import mongoose from "mongoose";
import { asyncHandler } from "../utils/asyncHandler";
import { ApiResponse } from "../utils/apiResponse";
import { RequestUser } from "../types/user";
import Escalations, {
  OPEN_ESCALATION_STATUSES,
  type EscalationRaisedByRole,
} from "../models/escalations.model";
import Tasks from "../models/tasks.model";
import Projects from "../models/projects.model";
import Organizations from "../models/organization.model";
import Staff from "../models/staff.model";
import { fireStaffEvent } from "../notifications/staff/staff-events";
import { staffRoleOf, notifyStaff, loadStaffContext, staffToUserId } from "../notifications/staff/staff-notification-service";
import Users from "../models/users.model";
import { invalidateAdminCache } from "../platform/api/services/admin-metrics-cache";
import { loadAdminDemoExclusions } from "../platform/api/services/admin-demo-filter";

function roleToRaisedBy(role?: string): EscalationRaisedByRole {
  const value = String(role ?? "").toLowerCase();
  if (value === "resource") return "resource";
  if (value === "servicing") return "cs";
  return "admin";
}

function toObjectId(value: unknown): mongoose.Types.ObjectId | undefined {
  const raw = value && typeof value === "object" && "_id" in (value as object)
    ? String((value as { _id: unknown })._id)
    : String(value ?? "");
  return mongoose.isValidObjectId(raw) ? new mongoose.Types.ObjectId(raw) : undefined;
}

/** POST /escalations — one record per Escalate action (CS / Resource / Admin QC). */
const CreateEscalation = asyncHandler(async (req: RequestUser, res: Response) => {
  const body = (req.body ?? {}) as {
    taskId?: string;
    projectId?: string;
    note?: string;
    attachments?: Array<{ name?: string; kind?: string; mimeType?: string; url?: string }>;
  };
  const note = String(body.note ?? "").trim();
  const attachments = Array.isArray(body.attachments)
    ? body.attachments
        .filter((a) => a && typeof a.name === "string")
        .map((a) => ({
          name: String(a.name),
          kind: String(a.kind ?? "file"),
          mimeType: a.mimeType ? String(a.mimeType) : undefined,
          url: a.url ? String(a.url) : undefined,
        }))
    : [];
  if (!note && attachments.length === 0) {
    return new ApiResponse(400, null, "An escalation needs a note or an attachment");
  }

  const taskId = toObjectId(body.taskId);
  let projectId = toObjectId(body.projectId);
  if (taskId && !projectId) {
    const task = await Tasks.findById(taskId).select("project").lean();
    projectId = toObjectId(task?.project);
  }
  if (!taskId && !projectId) {
    return new ApiResponse(400, null, "taskId or projectId is required");
  }

  let orgId: mongoose.Types.ObjectId | undefined;
  let customerUserId: mongoose.Types.ObjectId | undefined;
  if (projectId) {
    const project = await Projects.findById(projectId).select("orgId userId").lean();
    customerUserId = toObjectId(project?.userId);
    orgId = toObjectId((project as { orgId?: unknown } | null)?.orgId);
    if (!orgId && customerUserId) {
      const org = await Organizations.findOne({ owner: customerUserId }).select("_id").lean();
      orgId = toObjectId(org?._id);
    }
  }

  const created = await Escalations.create({
    task: taskId,
    project: projectId,
    orgId,
    customerUserId,
    raisedBy: toObjectId(req.user?.userId),
    raisedByName: req.user?.name ?? "",
    raisedByRole: roleToRaisedBy(req.user?.role),
    note,
    attachments,
    status: "open",
  });
  invalidateAdminCache();
  const raisedBy = created.raisedByRole;
  fireStaffEvent(
    raisedBy === "resource" ? "ESC_RAISED_BY_RESOURCE" : raisedBy === "cs" ? "ESC_RAISED_BY_CS" : "ESC_RAISED_BY_QC",
    {
      ref: { escalationId: String(created._id) },
      vars: { Reason: note.slice(0, 80), Blocker: note.slice(0, 80) },
      actorUserId: req.user?.userId ? String(req.user.userId) : undefined,
      dedupeKey: String(created._id),
    }
  );
  return new ApiResponse(201, created, "Escalation raised");
});

/**
 * GET /escalations — every escalation (newest first) with task / project / people
 * populated for the Escalation Center. `?status=open` narrows to unresolved ones.
 */
const ListEscalations = asyncHandler(async (req: RequestUser, res: Response) => {
  const filter: Record<string, unknown> = {};
  const status = String(req.query.status ?? "").toLowerCase();
  if (status === "open") filter.status = { $in: OPEN_ESCALATION_STATUSES };
  else if (status === "resolved") filter.status = "resolved";
  // Same demo exclusion as the dashboard count.
  const exclusions = await loadAdminDemoExclusions();
  const demoOrgIds = [...exclusions.organizationIds]
    .filter((oid) => mongoose.isValidObjectId(oid))
    .map((oid) => new mongoose.Types.ObjectId(oid));
  if (demoOrgIds.length) filter.orgId = { $nin: demoOrgIds };

  const rows = await Escalations.find(filter)
    .sort({ createdAt: -1 })
    .populate({ path: "task", select: "title description priority status assignedTo" })
    .populate({ path: "project", select: "title userId orgId" })
    .populate({ path: "orgId", select: "companyName" })
    .populate({
      path: "assignedTo",
      select: "userId",
      populate: { path: "userId", model: "Users", select: "name" },
    })
    .lean();
  return new ApiResponse(200, rows, "Escalations found");
});

/**
 * PATCH /escalations/:id — assign (status → in_progress) or resolve.
 * Resolving closes the escalation only; it never changes the task's status.
 */
const UpdateEscalation = asyncHandler(async (req: RequestUser, res: Response) => {
  const id = toObjectId(req.params.id);
  if (!id) return new ApiResponse(400, null, "Invalid escalation id");
  const body = (req.body ?? {}) as { status?: string; assignedTo?: string };

  const set: Record<string, unknown> = {};
  if (body.assignedTo) {
    let staffId = toObjectId(body.assignedTo);
    if (staffId && !(await Staff.exists({ _id: staffId }))) {
      const byUser = await Staff.findOne({ userId: staffId }).select("_id").lean();
      staffId = toObjectId(byUser?._id);
    }
    if (!staffId) return new ApiResponse(400, null, "Invalid assignee");
    set.assignedTo = staffId;
    set.status = "in_progress";
  }
  const status = String(body.status ?? "").toLowerCase();
  if (status === "resolved") {
    set.status = "resolved";
    set.resolvedAt = new Date();
    set.resolvedBy = toObjectId(req.user?.userId);
    set.resolvedReason = "manual";
  } else if (status === "open" || status === "in_progress") {
    set.status = status;
  }
  if (!Object.keys(set).length) return new ApiResponse(400, null, "Nothing to update");

  const previous = await Escalations.findById(id).select("status assignedTo").lean();
  const updated = await Escalations.findByIdAndUpdate(id, { $set: set }, { new: true }).lean();
  if (!updated) return new ApiResponse(404, null, "Escalation not found");
  invalidateAdminCache();
  void notifyEscalationUpdate({
    escalationId: String(id),
    actorUserId: req.user?.userId ? String(req.user.userId) : undefined,
    previousStatus: previous?.status,
    previousAssignee: previous?.assignedTo ? String(previous.assignedTo) : undefined,
    status: updated.status,
    assignee: updated.assignedTo ? String(updated.assignedTo) : undefined,
  });
  return new ApiResponse(200, updated, "Escalation updated");
});

/** Assign → "assigned to you" for the new owner (row by their role); resolve / reopen. */
async function notifyEscalationUpdate(input: {
  escalationId: string;
  actorUserId?: string;
  previousStatus?: string;
  previousAssignee?: string;
  status: string;
  assignee?: string;
}): Promise<void> {
  try {
    const ref = { escalationId: input.escalationId };
    const stamp = `${input.escalationId}:${Date.now()}`;
    if (input.assignee && input.assignee !== input.previousAssignee) {
      const ownerUserId = await staffToUserId(input.assignee);
      const owner = ownerUserId ? await Users.findById(ownerUserId).select("name role").lean() : null;
      const role = staffRoleOf(owner?.role);
      const ctx = await loadStaffContext(ref);
      const vars = { ...ctx.vars, "Owner Name": owner?.name ?? "", Owner: owner?.name ?? "" };
      const ROW = { cs: 90, resource: 99, admin: 77, superadmin: 76 } as const;
      if (role && ownerUserId) {
        await notifyStaff({ role, row: ROW[role], userIds: [ownerUserId], vars, ref: ctx.ref, dedupeKey: stamp });
      }
      fireStaffEvent("ESC_OWNERSHIP_CHANGED", { ref, vars, actorUserId: input.actorUserId, dedupeKey: stamp });
    }
    if (input.status === "resolved" && input.previousStatus !== "resolved") {
      fireStaffEvent("ESC_RESOLVED", { ref, dedupeKey: stamp });
    } else if (input.previousStatus === "resolved" && input.status !== "resolved") {
      fireStaffEvent("ESC_REOPENED", { ref, actorUserId: input.actorUserId, dedupeKey: stamp });
    }
  } catch (err) {
    console.error("[escalations] staff notify failed", err);
  }
}

export { CreateEscalation, ListEscalations, UpdateEscalation };
