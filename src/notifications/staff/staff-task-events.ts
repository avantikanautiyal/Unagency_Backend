/**
 * Staff notifications for a task update (PUT /tasks/:taskId): reassignment,
 * priority, deadline, CS feedback text and every status transition.
 */
import Notifications from "../../models/notification.model";
import { emitStaffEvent, type StaffEventName } from "./staff-events";
import { staffToUserId } from "./staff-notification-service";

type TaskSnapshot = {
  assignedTo?: unknown;
  priority?: string;
  deadline?: Date;
  csFeedback?: string;
} | null;

const DONE = new Set(["approved", "completed"]);

async function hadStaffRow(taskId: string, eventKeys: string[]): Promise<number> {
  return Notifications.countDocuments({
    eventKey: { $in: eventKeys },
    "metadata.ref.taskId": taskId,
  });
}

export async function emitTaskUpdateStaffEvents(input: {
  taskId: string;
  actorUserId?: string;
  before: TaskSnapshot;
  previousStatus: string;
  nextStatus?: string;
  updates: Record<string, unknown>;
}): Promise<void> {
  const { taskId, actorUserId, before, updates } = input;
  const ref = { taskId };
  const stamp = (tag: string) => `${taskId}:${tag}:${Date.now()}`;
  const emit = (event: StaffEventName, extra: Parameters<typeof emitStaffEvent>[1] | object = {}) =>
    emitStaffEvent(event, { ref, actorUserId, dedupeKey: stamp(event), ...extra });

  try {
    // Reassignment
    if (updates.assignedTo && before?.assignedTo && String(updates.assignedTo) !== String(before.assignedTo)) {
      const [oldUser, newUser] = await Promise.all([
        staffToUserId(before.assignedTo),
        staffToUserId(updates.assignedTo),
      ]);
      const { default: Users } = await import("../../models/users.model");
      const names = await Users.find({ _id: { $in: [oldUser, newUser].filter(Boolean) } })
        .select("name")
        .lean();
      const nameOf = (id?: string) => names.find((u) => String(u._id) === id)?.name ?? "";
      const vars = {
        "Old Resource": nameOf(oldUser),
        "New Resource": nameOf(newUser),
        "Previous Resource": nameOf(oldUser),
        "Your Name": nameOf(newUser),
      };
      if (oldUser) await emit("TASK_UNASSIGNED_FROM", { vars, to: { resource: [oldUser] } });
      await emit("TASK_REASSIGNED_TO", { vars });
      if (["high", "critical"].includes(String(before.priority))) await emit("TASK_REASSIGNED_HIGH", { vars });
    }

    // Priority
    if (typeof updates.priority === "string" && before && updates.priority !== before.priority) {
      const cap = (v?: string) => (v ? v[0].toUpperCase() + v.slice(1) : "");
      const vars = { "Old Priority": cap(before.priority), "New Priority": cap(updates.priority) };
      await emit(updates.priority === "high" || updates.priority === "critical" ? "TASK_PRIORITY_HIGH" : "TASK_PRIORITY_CHANGED", { vars });
    }

    // Deadline
    if (updates.deadline && before) {
      const next = new Date(String(updates.deadline));
      const prev = before.deadline ? new Date(before.deadline as unknown as string) : undefined;
      if (!Number.isNaN(next.getTime()) && (!prev || prev.getTime() !== next.getTime())) {
        const vars = { "Old Deadline": prev?.toDateString(), "New Deadline": next.toDateString() };
        await emit(
          !prev ? "TASK_DEADLINE_ADDED" : next > prev ? "TASK_DEADLINE_EXTENDED" : "TASK_DEADLINE_CHANGED",
          { vars }
        );
      }
    }

    // CS feedback text edited without a status change
    if (
      typeof updates.csFeedback === "string" &&
      updates.csFeedback.trim() &&
      updates.csFeedback !== (before?.csFeedback ?? "") &&
      !input.nextStatus
    ) {
      await emit(before?.csFeedback ? "CS_FEEDBACK_UPDATED" : "CS_FEEDBACK_ADDED");
    }

    const prev = String(input.previousStatus || "").toLowerCase();
    const next = String(input.nextStatus || "").toLowerCase();
    if (!next || next === prev) return;

    // Leaving approved/completed = reopened
    if (DONE.has(prev) && !DONE.has(next)) {
      await emit("TASK_REOPENED");
      return;
    }

    switch (next) {
      case "progress":
        await emit(prev === "revision" || prev === "feedback" ? "REVISION_STARTED" : "TASK_STARTED");
        break;
      case "submitted": {
        if (prev === "revision" || prev === "feedback") {
          await emit("REVISED_DRAFT_SUBMITTED");
        } else {
          const earlier = await hadStaffRow(taskId, ["STAFF_CS_64", "STAFF_RESOURCE_50"]);
          await emit(earlier ? "DRAFT_SUBMITTED" : "FIRST_DRAFT_SUBMITTED");
        }
        break;
      }
      case "admin_qc": {
        const failedBefore = await hadStaffRow(taskId, ["STAFF_ADMIN_37"]);
        await emit(failedBefore ? "QC_RESUBMITTED" : "QC_SUBMITTED");
        const { default: Tasks } = await import("../../models/tasks.model");
        const task = await Tasks.findById(taskId).select("priority").lean();
        if (["high", "critical"].includes(String(task?.priority))) await emit("QC_SUBMITTED_HIGH");
        break;
      }
      case "client_review":
        if (prev === "admin_qc") await emit("QC_PASSED");
        await emit("DRAFT_SENT_TO_CLIENT");
        break;
      case "feedback":
        if (prev === "admin_qc") await emitQcFailed(taskId, emit);
        else await emit("CS_FEEDBACK_ADDED");
        break;
      case "revision": {
        if (prev === "admin_qc") {
          await emitQcFailed(taskId, emit);
          break;
        }
        const { default: Tasks } = await import("../../models/tasks.model");
        const task = await Tasks.findById(taskId).select("priority").lean();
        const rounds = await hadStaffRow(taskId, ["STAFF_RESOURCE_61", "STAFF_RESOURCE_68", "STAFF_RESOURCE_62"]);
        await emit(
          ["high", "critical"].includes(String(task?.priority))
            ? "URGENT_REVISION_REQUESTED"
            : rounds
              ? "MORE_REVISIONS_REQUESTED"
              : "REVISION_REQUESTED",
          { vars: { Number: rounds + 1, "Revision Number": rounds + 1 } }
        );
        break;
      }
      case "approved":
        if (prev === "admin_qc") {
          const failedBefore = await hadStaffRow(taskId, ["STAFF_ADMIN_37"]);
          await emit(failedBefore ? "QC_PASSED_AFTER_FIX" : "QC_PASSED");
        }
        await emit("TASK_APPROVED");
        break;
      case "completed":
        if (prev === "admin_qc") await emit("QC_PASSED");
        await emit("TASK_COMPLETED");
        break;
      default:
        break;
    }
  } catch (err) {
    console.error("[staff-task-events] failed", err);
  }
}

async function emitQcFailed(
  taskId: string,
  emit: (event: StaffEventName, extra?: object) => Promise<void>
): Promise<void> {
  const failures = (await hadStaffRow(taskId, ["STAFF_ADMIN_37"])) > 0;
  await emit("QC_FAILED");
  if (failures) await emit("QC_FAILED_REPEATED", { vars: { "Failure Count": "2+" } });
}
