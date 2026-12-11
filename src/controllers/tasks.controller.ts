import { Response } from "express";
import { normalizeTaskPriority, priorityFromDeadline, priorityRank } from "../utils/task-priority";
import { asyncHandler } from "../utils/asyncHandler";
import { parseNotificationContent } from "../utils/notificationUtils";
import { RequestUser } from "../types/user";
import { ApiResponse } from "../utils/apiResponse";
import Tasks, { ITasks } from "../models/tasks.model";
import Staff from "../models/staff.model";
import MediaFile from "../models/mediaFile.model";
import Projects from "../models/projects.model";
import { resolveEscalationsForTask } from "../models/escalations.model";
import { notifyProjectOwner } from "../notifications/client-project-notifications";
import { fireStaffEvent } from "../notifications/staff/staff-events";
import { emitTaskUpdateStaffEvents } from "../notifications/staff/staff-task-events";
import { staffToUserId } from "../notifications/staff/staff-notification-service";
import Requirement from "../models/requestProject.model";
import mongoose from "mongoose";
import { Notification } from "../background/utils/notification";
import { EmailQueue } from "../background/queue/email.queue";

import { commonTemplate } from "../emailTemplates/unagency/commonTemplate";
import { NOTIFICATION_CONFIG } from "../utils/constant/emailConstants";
const FRONTEND_URL: string = process.env.FRONTEND_URL!;

/** When a designer submits a draft, CS Inbox must see the linked requirement as pending review. */
async function syncRequirementPendingReview(projectId: unknown) {
  if (!projectId || !mongoose.Types.ObjectId.isValid(String(projectId))) return;
  const project = await Projects.findById(projectId)
    .select("userId brandId productPath title")
    .lean();
  if (!project?.userId) return;

  const filter: Record<string, unknown> = {
    userId: project.userId,
    status: { $nin: ["closed", "cancelled", "rejected", "approved", "delivered"] },
  };
  if (project.brandId) filter.brandId = project.brandId;
  if (project.productPath) filter.productPath = project.productPath;

  let updated = await Requirement.findOneAndUpdate(
    filter,
    { $set: { status: "pending_review" } },
    { sort: { updatedAt: -1 }, new: true }
  );

  // Fallback: match by title when brand/path weren't stored on the requirement
  if (!updated && project.title) {
    updated = await Requirement.findOneAndUpdate(
      {
        userId: project.userId,
        title: project.title,
        status: { $nin: ["closed", "cancelled", "rejected", "approved", "delivered"] },
      },
      { $set: { status: "pending_review" } },
      { sort: { updatedAt: -1 }, new: true }
    );
  }
}

// TESTED OK
const CreateTask = asyncHandler(async (req: RequestUser, res: Response) => {
  const {
    project,
    title,
    description,
    priority,
    assignedTo,
    deadline,
  }: ITasks = req.body;
  if (
    !project ||
    !title ||
    !description ||
    !assignedTo ||
    !deadline
  ) {
    return new ApiResponse(400, null, "All Fields are required");
  }
  let assignedBy;
  if (
    req.user?.staff &&
    typeof req.user.staff === "object" &&
    "_id" in req.user.staff
  ) {
    assignedBy = req.user.staff._id;
  } else {
    return new ApiResponse(400, null, "Invalid Staff ID");
  }
  if (!mongoose.Types.ObjectId.isValid(project as any)) {
    return new ApiResponse(400, null, "Invalid Project ID");
  }

  const assignUserId: string = req.body?.assignedTo as string;

  if (!mongoose.Types.ObjectId.isValid(assignUserId)) {
    return new ApiResponse(400, null, "Invalid assignedTo ID");
  }

  const staff = await Staff.findOne({
    userId: assignUserId,
  }).populate("userId");
  if (!staff) return new ApiResponse(400, null, "Invalid resource Staff ID");

  const files = req.files as Express.Multer.File[];
  const fileIds: mongoose.Types.ObjectId[] = [];

  if (files && files.length > 0) {
    for (const file of files) {
      const newFile = await MediaFile.create({
        url: (file as any).location,
        fileName: file.originalname,
        uploadedAt: new Date(),
      });
      fileIds.push(newFile._id as mongoose.Types.ObjectId);
    }
  }

  // Priority follows the deadline unless the creator set one by hand.
  const manualPriority = normalizeTaskPriority(priority);
  const create = await Tasks.create({
    ...req.body,
    priority: manualPriority ?? priorityFromDeadline(deadline as unknown as string) ?? "medium",
    priorityManual: Boolean(manualPriority),
    files: fileIds,
    assignedTo: staff._id,
    assignedBy: req.user?.staff?._id,
  });

  try {
    const { collaborationChannelService } = await import(
      "../services/collaboration/collaboration-channel-service"
    );
    const resourceUserId = String((staff.userId as { _id?: unknown })?._id ?? assignUserId);
    await collaborationChannelService.ensureForProject({
      actorUserId: String(req.user?.userId || resourceUserId),
      projectId: String(project),
      extraMemberUserIds: [resourceUserId],
    });
    // Resources only receive the brief when CS explicitly shares it into the
    // project room / task description — do not auto-add them to Client ↔ CS chat.
  } catch (err) {
    console.warn(
      "[CreateTask] project chat ensure failed (non-fatal):",
      err instanceof Error ? err.message : err
    );
  }

  // await projectNotification.add(create?._id?.toString(), {
  //   action: "ASSIGN",
  //   data: {
  //     status: create?.status,
  //     userId: staff?.userId?._id,
  //     emails: [(staff?.userId as any)?.email],
  //     name: (staff.userId as any).name,
  //     deadline: create.deadline,
  //     assignedBy: req?.user?.name,
  //   },
  //   notification: new Notification({
  //     title: create.title,
  //     description: create.description,
  //     type: "TASK",
  //     action: "task.open",
  //     actionText: "view task",
  //     symbol: "👨🏽‍💻",
  //   }),
  // });

  const taskNotificationData = parseNotificationContent(NOTIFICATION_CONFIG.RESOURCE_TASK_ASSIGNED.email_body, { Name: (staff?.userId as any)?.name || "Member" });
  EmailQueue.add("task creation", {
    action: "TASK",
    data: commonTemplate({
      title: NOTIFICATION_CONFIG.RESOURCE_TASK_ASSIGNED.email_subject,
      content: taskNotificationData.text,
      name: (staff?.userId as any)?.name!,
      buttonText: taskNotificationData.cta || "View Task",
      buttonLink: `${FRONTEND_URL}/tasks/${create._id}`,
    }),
    email: (staff?.userId as any)?.email!,
    userId: staff?.userId?._id.toString(),
    notification: new Notification({
      title: NOTIFICATION_CONFIG.RESOURCE_TASK_ASSIGNED.in_app_title,
      description: NOTIFICATION_CONFIG.RESOURCE_TASK_ASSIGNED.in_app_body,
      type: "TASK",
      action: `${FRONTEND_URL}/tasks/${create._id}`,
      actionText: taskNotificationData.cta || "view task",
      symbol: "👨🏽‍💻",
    }),
    subject: NOTIFICATION_CONFIG.RESOURCE_TASK_ASSIGNED.email_subject,
  });

  fireStaffEvent(priorityRank(create.priority) >= priorityRank("high") ? "TASK_ASSIGNED_HIGH" : "TASK_ASSIGNED", {
    ref: { taskId: create._id.toString() },
    actorUserId: req.user?.userId ? String(req.user.userId) : undefined,
    dedupeKey: create._id.toString(),
  });

  await notifyProjectOwner({
    projectId: project,
    events: { human: "RESOURCE_ASSIGNED", hybrid: "STUDIO_REVIEW_STARTED" },
    variables: { "Resource Name": (staff?.userId as any)?.name || "Your creative team" },
    dedupeKey: create._id.toString(),
  });

  // Notify CS about task creation (in-app only, no email)
  EmailQueue.add("CS task created", {
    action: "TASK",
    data: "",
    email: "",
    userId: req.user?.userId!,
    notification: new Notification({
      title: NOTIFICATION_CONFIG.CS_TASK_CREATED.in_app_title,
      description: NOTIFICATION_CONFIG.CS_TASK_CREATED.in_app_body,
      type: "TASK",
      action: `${FRONTEND_URL}/tasks/${create._id}`,
      actionText: "view task",
      symbol: "📝",
    }),
    subject: "",
  });



  return new ApiResponse(200, create, "Task assigned successfully");
});
// TESTED OK
const TaskList = asyncHandler(async (req: RequestUser, res: Response) => {
  const role = req.user?.role;
  const staffId =
    req.user?.staff &&
    typeof req.user.staff === "object" &&
    "_id" in req.user.staff
      ? req.user.staff._id
      : null;

  let filter: Record<string, unknown> | null = null;
  if (role === "admin" || role === "superadmin") {
    filter = {};
  } else if (!staffId) {
    return new ApiResponse(400, null, "Invalid Staff ID");
  } else if (role === "resource") {
    filter = { assignedTo: staffId };
  } else if (role === "servicing") {
    // Default: tasks this CS assigned. scope=team → all tasks (designer capacity widgets).
    const scope = String(req.query.scope || "")
      .toLowerCase()
      .trim();
    filter = scope === "team" ? {} : { assignedBy: staffId };
  }

  if (!filter) {
    return new ApiResponse(200, [], "Task List found");
  }

  // Skip files on list endpoints — drafts/attachments load via task-by-id.
  const query = await Tasks.find(filter)
    .sort({ createdAt: -1 })
    .select("-files")
    .populate({
      path: "assignedTo",
      select: "userId",
      populate: {
        path: "userId",
        model: "Users",
        select: "name email",
      },
    })
    .populate({
      path: "assignedBy",
      select: "userId",
      populate: {
        path: "userId",
        model: "Users",
        select: "name email",
      },
    })
    .populate({
      path: "project",
      select:
        "_id title userId orgId executionId origin creationMode brandId productPath resource creativePrompt createdAt",
    })
    .lean();

  // One org lookup for all task owners — avoids N frontend /organizations/:userId calls.
  const ownerIds = [
    ...new Set(
      query
        .map((task) => {
          const project =
            task.project && typeof task.project === "object"
              ? (task.project as { userId?: unknown })
              : null;
          return project?.userId != null ? String(project.userId) : "";
        })
        .filter(Boolean)
    ),
  ];

  if (ownerIds.length) {
    const Organizations = (await import("../models/organization.model")).default;
    const orgs = await Organizations.find({
      owner: {
        $in: ownerIds
          .filter((id) => mongoose.Types.ObjectId.isValid(id))
          .map((id) => new mongoose.Types.ObjectId(id)),
      },
    })
      .select("owner companyName _id")
      .lean();
    const orgByOwner = new Map(
      orgs.map((org) => [
        String(org.owner),
        { companyName: org.companyName, orgId: String(org._id) },
      ])
    );
    for (const task of query) {
      const projectRaw = task.project;
      if (!projectRaw || typeof projectRaw !== "object" || !("userId" in projectRaw)) {
        continue;
      }
      const project = projectRaw as {
        userId?: unknown;
        orgId?: unknown;
        companyName?: string;
      };
      if (!project.userId) continue;
      const meta = orgByOwner.get(String(project.userId));
      if (!meta) continue;
      project.companyName = meta.companyName;
      if (!project.orgId) project.orgId = meta.orgId;
    }
  }

  return new ApiResponse(200, query, "Task List found");
});

// TESTED OK
const TaskListByUserId = asyncHandler(async (req: RequestUser) => {
  const { userId } = req.params; // Get staffId from the request parameters
  let query;

  // Validate the staffId
  if (!userId) {
    return new ApiResponse(400, null, "userId ID is required");
  }

  const role = req.user?.role;

  if (!mongoose.Types.ObjectId.isValid(userId)) {
    return new ApiResponse(400, null, "Invalid User ID");
  }

  const staff = await Staff.findOne({
    userId: userId,
  });
  if (!staff) return new ApiResponse(400, null, "user is not a staff");

  // Fetch tasks based on user role
  if (role === "resource") {
    query = await Tasks.find({ assignedBy: staff._id })
      .sort({ createdAt: -1 })
      .populate("files");
  } else if (role === "servicing") {
    query = await Tasks.find({ assignedTo: staff._id })
      .sort({ createdAt: -1 })
      .populate("files");
  } else {
    return new ApiResponse(403, null, "Access denied for this role");
  }
  // Return the results
  return new ApiResponse(200, query, "Task List found");
});
// TESTED OK
const UpdateTask = asyncHandler(async (req: RequestUser, res: Response) => {
  const { taskId } = req.params; // Task ID from the URL parameters
  const updates: Partial<ITasks> = { ...req.body }; // Fields to be updated

  if (!taskId || !mongoose.Types.ObjectId.isValid(taskId)) {
    return new ApiResponse(400, null, "Invalid Task ID");
  }

  delete updates._id;
  delete updates.assignedBy;

  // Admin UI historically sent "pending review" — map to schema enum.
  if (typeof updates.status === "string") {
    const normalized = updates.status.toLowerCase().trim();
    if (
      normalized === "pending review" ||
      normalized === "pending_review" ||
      normalized === "draft ready"
    ) {
      updates.status = "submitted";
    }
  }

  // Resolve assignedTo when a User id is provided (create-task style).
  if (updates.assignedTo && mongoose.Types.ObjectId.isValid(String(updates.assignedTo))) {
    const assignRaw = String(updates.assignedTo);
    const asStaff = await Staff.findById(assignRaw);
    if (!asStaff) {
      const byUser = await Staff.findOne({ userId: assignRaw });
      if (byUser) {
        updates.assignedTo = byUser._id as mongoose.Types.ObjectId;
      }
    }
  }

  // Append newly uploaded files (S3 via multer) onto the task.
  const uploaded = req.files as Express.Multer.File[] | undefined;
  const newFileIds: mongoose.Types.ObjectId[] = [];
  if (uploaded && uploaded.length > 0) {
    for (const file of uploaded) {
      const newFile = await MediaFile.create({
        url: (file as { location?: string }).location,
        fileName: file.originalname,
        uploadedAt: new Date(),
      });
      newFileIds.push(newFile._id as mongoose.Types.ObjectId);
    }
  }

  // Find the task by ID and update it with the new fields
  const role = req.user?.role;
  if (updates.status) {
    if (role === "servicing") {
      const allowedStatuses = [
        "feedback",
        "revision",
        "approved",
        "submitted",
        "admin_qc",
        "client_review",
        "completed",
      ];
      if (!allowedStatuses.includes(updates.status)) {
        return new ApiResponse(
          403,
          null,
          `Servicing role can only update status to: ${allowedStatuses.join(", ")}`
        );
      }
    } else if (role === "resource") {
      const allowedStatuses = ["progress", "submitted"];
      if (!allowedStatuses.includes(updates.status)) {
        return new ApiResponse(
          403,
          null,
          `Resource role can only update status to: ${allowedStatuses.join(", ")}`
        );
      }
    }
  }

  // Priority: a hand-set priority wins (and is kept until a new deadline is
  // picked); a new deadline alone sets priority from the deadline rule.
  delete (updates as Record<string, unknown>).priorityManual;
  const manualPriority = normalizeTaskPriority(updates.priority);
  if (updates.priority !== undefined && !manualPriority) {
    return new ApiResponse(400, null, "Invalid priority");
  }
  if (manualPriority) {
    updates.priority = manualPriority;
    (updates as Record<string, unknown>).priorityManual = true;
  } else if (updates.deadline) {
    const fromDeadline = priorityFromDeadline(updates.deadline as unknown as string);
    if (!fromDeadline) return new ApiResponse(400, null, "Invalid deadline");
    updates.priority = fromDeadline;
    (updates as Record<string, unknown>).priorityManual = false;
  }
  if (updates.deadline) {
    // New date → reminders for the new date fire again.
    updates.deadlineNotificationSent = false;
    updates.overdueNotificationSent = false;
  }

  const updateOps: Record<string, unknown> = { ...updates };
  if (newFileIds.length) {
    delete updateOps.files;
  }

  const previousStatus = String(
    (await Tasks.findById(taskId).select("status").lean<{ status?: string }>())?.status ?? ""
  );

  const nextStatus = String(updates.status ?? "").toLowerCase();
  const reachesDone = nextStatus === "approved" || nextStatus === "completed";
  // First time a task reaches approved/completed: stamp when (SLA uses it).
  if (reachesDone && previousStatus !== "approved" && previousStatus !== "completed") {
    updateOps.completionDate = new Date();
  }

  const before = await Tasks.findById(taskId)
    .select("assignedTo priority deadline csFeedback")
    .lean<{ assignedTo?: unknown; priority?: string; deadline?: Date; csFeedback?: string }>();

  let updatedTask = await Tasks.findByIdAndUpdate(taskId, updateOps, {
    new: true,
    runValidators: true,
  });

  if (reachesDone && updatedTask) {
    await resolveEscalationsForTask(taskId);
  }

  if (newFileIds.length && updatedTask) {
    updatedTask = await Tasks.findByIdAndUpdate(
      taskId,
      { $addToSet: { files: { $each: newFileIds } } },
      { new: true, runValidators: true }
    );
  }

  updatedTask = await Tasks.findById(taskId)
    .populate({
      path: "assignedTo",
      select: "userId",
      populate: {
        path: "userId",
        select: "name email",
        model: "Users",
      },
    })
    .populate({
      path: "assignedBy",
      select: "userId",
      populate: {
        path: "userId",
        select: "name email _id fcmTokens",
        model: "Users",
      },
    })
    .populate("files");

  const clientRequestedChanges = /\[requested_by:client\]/i.test(
    String(updatedTask?.description ?? "")
  );
  if (updatedTask && updates.status === "client_review") {
    await notifyProjectOwner({
      projectId: updatedTask.project,
      events: clientRequestedChanges
        ? { human: "REVISED_DRAFT_SENT", hybrid: "HYBRID_REVISED_DRAFT_READY" }
        : { human: "DRAFT_SENT_TO_CLIENT", hybrid: "EXPERT_DRAFT_READY" },
      dedupeKey: `${taskId}:client_review:${Date.now()}`,
      withSecondaryAction: clientRequestedChanges,
      channels: ["in_app", "push"],
    });
  } else if (updatedTask && updates.status === "revision" && clientRequestedChanges) {
    await notifyProjectOwner({
      projectId: updatedTask.project,
      events: { human: "CS_ACKNOWLEDGED_FEEDBACK", hybrid: "STUDIO_REVISION_STARTED" },
      dedupeKey: `${taskId}:revision:${Date.now()}`,
    });
  } else if (
    updatedTask &&
    typeof updates.status === "string" &&
    updates.status !== previousStatus
  ) {
    // Remaining client-visible production milestones (checklist §6/§7).
    const stamp = `${taskId}:${updates.status}:${Date.now()}`;
    if (updates.status === "progress" && previousStatus !== "admin_qc") {
      await notifyProjectOwner({
        projectId: updatedTask.project,
        events: clientRequestedChanges
          ? { human: "REVISION_STARTED", hybrid: "STUDIO_REVISION_STARTED" }
          : { human: "PRODUCTION_STARTED", hybrid: "EXPERT_REFINEMENT_STARTED" },
        dedupeKey: stamp,
      });
    } else if (updates.status === "submitted") {
      await notifyProjectOwner({
        projectId: updatedTask.project,
        events: { human: "DRAFT_UNDER_INTERNAL_REVIEW", hybrid: null },
        dedupeKey: stamp,
      });
    } else if (updates.status === "admin_qc") {
      await notifyProjectOwner({
        projectId: updatedTask.project,
        events: { human: "QC_IN_PROGRESS", hybrid: null },
        dedupeKey: stamp,
      });
    } else if (
      (updates.status === "approved" || updates.status === "completed") &&
      previousStatus === "admin_qc"
    ) {
      await notifyProjectOwner({
        projectId: updatedTask.project,
        events: { human: "FINAL_FILES_READY", hybrid: "FINAL_QC_PASSED" },
        dedupeKey: stamp,
        channels: ["in_app", "push", "email"],
      });
      await notifyProjectOwner({
        projectId: updatedTask.project,
        events: { human: null, hybrid: "HYBRID_FINAL_READY" },
        dedupeKey: `${stamp}:final`,
        withSecondaryAction: true,
        channels: ["in_app", "push", "email"],
      });
    } else if (
      (updates.status === "revision" || updates.status === "progress" || updates.status === "feedback") &&
      previousStatus === "admin_qc"
    ) {
      await notifyProjectOwner({
        projectId: updatedTask.project,
        events: { human: "QC_ISSUE", hybrid: null },
        dedupeKey: stamp,
      });
    }
  }

  if (updatedTask) {
    await emitTaskUpdateStaffEvents({
      taskId: String(taskId),
      actorUserId: req.user?.userId ? String(req.user.userId) : undefined,
      before,
      previousStatus,
      nextStatus: typeof updates.status === "string" ? updates.status : undefined,
      updates,
    });
  }

  // Check for priority change
  if (updates.priority && updatedTask && updates.priority !== before?.priority) {
    // Notify Resource about priority change (In-App Only)
    EmailQueue.add("task priority changed", {
      action: "TASK",
      data: "", // No email
      email: "", // No email
      userId: (updatedTask?.assignedTo as any)?.userId?._id.toString(),
      notification: new Notification({
        title: NOTIFICATION_CONFIG.RESOURCE_PRIORITY_CHANGED.in_app_title,
        description: NOTIFICATION_CONFIG.RESOURCE_PRIORITY_CHANGED.in_app_body,
        type: "TASK",
        action: `${FRONTEND_URL}/tasks/${taskId}`,
        actionText: "view task",
        symbol: "⚠️",
      }),
      subject: "",
    });
  }

  // Check for status change notifications
  switch (updates.status) {
    case "submitted":
      // Surface on CS Inbox "Pending Review" (requirements drive that queue).
      try {
        await syncRequirementPendingReview(updatedTask?.project);
      } catch (err) {
        console.error("Failed to sync requirement pending_review after task submit", err);
      }

      EmailQueue.add("task updation", {
        action: "TASK",
        data: commonTemplate({
          title: NOTIFICATION_CONFIG.CS_TASK_SUBMITTED.email_subject,
          content: NOTIFICATION_CONFIG.CS_TASK_SUBMITTED.email_body,
          name: (updatedTask?.assignedBy as any)?.userId?.name!,
          buttonText: "View Task",
          buttonLink: `${FRONTEND_URL}/tasks/${updatedTask?._id}`,
        }),
        email: (updatedTask?.assignedBy as any)?.userId?.email!,
        userId: (updatedTask?.assignedBy as any)?.userId?._id.toString(),
        notification: new Notification({
          title: NOTIFICATION_CONFIG.CS_TASK_SUBMITTED.in_app_title,
          description: NOTIFICATION_CONFIG.CS_TASK_SUBMITTED.in_app_body,
          type: "TASK",
          action: `${FRONTEND_URL}/tasks/${updatedTask?._id}`,
          actionText: "view task",
          symbol: "✅",
        }),
        subject: NOTIFICATION_CONFIG.CS_TASK_SUBMITTED.email_subject,
      });

      // Notify Resource (In-App Only)
      EmailQueue.add("resource task submitted", {
        action: "TASK",
        data: "", // No email
        email: "", // No email
        userId: (updatedTask?.assignedTo as any)?.userId?._id.toString(),
        notification: new Notification({
          title: NOTIFICATION_CONFIG.RESOURCE_TASK_SUBMITTED.in_app_title,
          description: NOTIFICATION_CONFIG.RESOURCE_TASK_SUBMITTED.in_app_body,
          type: "TASK",
          action: `${FRONTEND_URL}/tasks/${updatedTask?._id}`,
          actionText: "view task",
          symbol: "✅",
        }),
        subject: "",
      });



      break;
    case "feedback":
      EmailQueue.add("task updation", {
        action: "TASK",
        data: commonTemplate({
          title: NOTIFICATION_CONFIG.RESOURCE_FEEDBACK_ADDED.email_subject,
          content: NOTIFICATION_CONFIG.RESOURCE_FEEDBACK_ADDED.email_body,
          name: (updatedTask?.assignedTo as any)?.userId?.name!,
          buttonText: "View Task",
          buttonLink: `${FRONTEND_URL}/tasks/${updatedTask?._id}`,
        }),
        email: (updatedTask?.assignedTo as any)?.userId?.email!,
        userId: (updatedTask?.assignedTo as any)?.userId?._id.toString(),
        notification: new Notification({
          title: NOTIFICATION_CONFIG.RESOURCE_FEEDBACK_ADDED.in_app_title,
          description: NOTIFICATION_CONFIG.RESOURCE_FEEDBACK_ADDED.in_app_body,
          type: "TASK",
          action: `${FRONTEND_URL}/tasks/${updatedTask?._id}`,
          actionText: "view task",
          symbol: "💬",
        }),
        subject: NOTIFICATION_CONFIG.RESOURCE_FEEDBACK_ADDED.email_subject,
      });



      // Notify CS about feedback added
      EmailQueue.add("CS feedback added", {
        action: "TASK",
        data: commonTemplate({
          title: NOTIFICATION_CONFIG.CS_FEEDBACK_ADDED.email_subject,
          content: NOTIFICATION_CONFIG.CS_FEEDBACK_ADDED.email_body,
          name: (updatedTask?.assignedBy as any)?.userId?.name!,
          buttonText: "View Task",
          buttonLink: `${FRONTEND_URL}/tasks/${updatedTask?._id}`,
        }),
        email: (updatedTask?.assignedBy as any)?.userId?.email!,
        userId: (updatedTask?.assignedBy as any)?.userId?._id.toString(),
        notification: new Notification({
          title: NOTIFICATION_CONFIG.CS_FEEDBACK_ADDED.in_app_title,
          description: NOTIFICATION_CONFIG.CS_FEEDBACK_ADDED.in_app_body,
          type: "TASK",
          action: `${FRONTEND_URL}/tasks/${updatedTask?._id}`,
          actionText: "view task",
          symbol: "💬",
        }),
        subject: NOTIFICATION_CONFIG.CS_FEEDBACK_ADDED.email_subject,
      });
      break;
    case "revision":
      EmailQueue.add("task revision", {
        action: "TASK",
        data: commonTemplate({
          title: NOTIFICATION_CONFIG.RESOURCE_TASK_REVISION.email_subject,
          content: NOTIFICATION_CONFIG.RESOURCE_TASK_REVISION.email_body,
          name: (updatedTask?.assignedTo as any)?.userId?.name!,
          buttonText: "View Task",
          buttonLink: `${FRONTEND_URL}/tasks/${updatedTask?._id}`,
        }),
        email: (updatedTask?.assignedTo as any)?.userId?.email!,
        userId: (updatedTask?.assignedTo as any)?.userId?._id.toString(),
        notification: new Notification({
          title: NOTIFICATION_CONFIG.RESOURCE_TASK_REVISION.in_app_title,
          description: NOTIFICATION_CONFIG.RESOURCE_TASK_REVISION.in_app_body,
          type: "TASK",
          action: `${FRONTEND_URL}/tasks/${updatedTask?._id}`,
          actionText: "view task",
          symbol: "🔄",
        }),
        subject: NOTIFICATION_CONFIG.RESOURCE_TASK_REVISION.email_subject,
      });
      break;
    case "approved":
      EmailQueue.add("task approved", {
        action: "TASK",
        data: commonTemplate({
          title: NOTIFICATION_CONFIG.RESOURCE_TASK_APPROVED.email_subject,
          content: NOTIFICATION_CONFIG.RESOURCE_TASK_APPROVED.email_body,
          name: (updatedTask?.assignedTo as any)?.userId?.name!,
          buttonText: "View Task",
          buttonLink: `${FRONTEND_URL}/tasks/${updatedTask?._id}`,
        }),
        email: (updatedTask?.assignedTo as any)?.userId?.email!,
        userId: (updatedTask?.assignedTo as any)?.userId?._id.toString(),
        notification: new Notification({
          title: NOTIFICATION_CONFIG.RESOURCE_TASK_APPROVED.in_app_title,
          description: NOTIFICATION_CONFIG.RESOURCE_TASK_APPROVED.in_app_body,
          type: "TASK",
          action: `${FRONTEND_URL}/tasks/${updatedTask?._id}`,
          actionText: "view task",
          symbol: "🎉",
        }),
        subject: NOTIFICATION_CONFIG.RESOURCE_TASK_APPROVED.email_subject,
      });

      // Notify CS about task approval
      EmailQueue.add("CS task approved", {
        action: "TASK",
        data: commonTemplate({
          title: NOTIFICATION_CONFIG.CS_TASK_APPROVED.in_app_title,
          content: NOTIFICATION_CONFIG.CS_TASK_APPROVED.in_app_body, // No email body defined in config, using in-app or custom? Using in_app_body which is "Task approved successfully."
          name: (updatedTask?.assignedBy as any)?.userId?.name!,
          buttonText: "View Task",
          buttonLink: `${FRONTEND_URL}/tasks/${updatedTask?._id}`,
        }),
        email: (updatedTask?.assignedBy as any)?.userId?.email!, // Config had email_body as "", but here we are sending email. Should I use default? 
        userId: (updatedTask?.assignedBy as any)?.userId?._id.toString(),
        notification: new Notification({
          title: NOTIFICATION_CONFIG.CS_TASK_APPROVED.in_app_title,
          description: NOTIFICATION_CONFIG.CS_TASK_APPROVED.in_app_body,
          type: "TASK",
          action: `${FRONTEND_URL}/tasks/${updatedTask?._id}`,
          actionText: "view task",
          symbol: "🎉",
        }),
        subject: NOTIFICATION_CONFIG.CS_TASK_APPROVED.in_app_title, // Title as subject if subject is empty? user said email_subject for Task Approved is "Task approved successfully."
      });
      break;
    default:
  }

  if (!updatedTask) {
    return new ApiResponse(404, null, "Task not found");
  }

  return new ApiResponse(200, updatedTask, "Task updated successfully");
});

/*------- { api for resoruce kanbanboard } ---------*/
// TESTED OK
const TaskListForResource = asyncHandler(async (req: RequestUser) => {
  let staffId;
  if (
    req.user?.staff &&
    typeof req.user.staff === "object" &&
    "_id" in req.user.staff
  ) {
    staffId = req.user.staff._id;
  } else {
    return new ApiResponse(400, null, "Invalid Staff ID");
  }

  const role = req.user?.role;
  if (role !== "resource") {
    return new ApiResponse(403, null, "Unauthorized access");
  }

  // Get the current date and calculate the start (Monday) and end (Sunday) of the week
  const currentDate = new Date();
  const currentDay = currentDate.getDay(); // 0 is Sunday, 1 is Monday, ..., 6 is Saturday

  // Calculate the date of the last Monday and next Sunday
  const monday = new Date(currentDate);
  monday.setDate(
    currentDate.getDate() - (currentDay === 0 ? 6 : currentDay - 1)
  ); // If Sunday, subtract 6, else subtract (currentDay - 1)

  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6); // Sunday is 6 days after Monday

  // Set the time to the start of the Monday and the end of the Sunday
  monday.setHours(0, 0, 0, 0);
  sunday.setHours(23, 59, 59, 999);

  // Fetch tasks assigned to the staff within the week range
  const query = await Tasks.find({
    assignedTo: staffId,
    createdAt: {
      $gte: monday,
      $lte: sunday,
    },
  })
    .sort({ createdAt: -1 })
    .populate({
      path: "assignedTo",
      select: "userId",
      populate: {
        path: "userId",
        select: "name email",
        model: "Users",
      },
    })
    .populate({
      path: "assignedBy",
      select: "userId",
      populate: {
        path: "userId",
        select: "name email",
        model: "Users",
      },
    })
    .populate("files");

  return new ApiResponse(200, query, "Weekly Task List found");
});

const getTaskById = asyncHandler(async (req: RequestUser) => {
  const { id } = req.params;
  if (!id || !mongoose.Types.ObjectId.isValid(id)) {
    return new ApiResponse(400, null, "Invalid Task ID");
  }

  const task = await Tasks.findById(id)
    .populate({
      path: "assignedTo",
      select: "userId",
      populate: {
        path: "userId",
        select: "name email",
        model: "Users",
      },
    })
    .populate({
      path: "assignedBy",
      select: "userId",
      populate: {
        path: "userId",
        select: "name email",
        model: "Users",
      },
    })
    .populate({
      path: "project",
      select:
        "_id title userId orgId executionId origin creationMode brandId productPath resource creativePrompt",
    })
    .populate("files");

  if (!task) {
    return new ApiResponse(404, null, "Task not found");
  }

  return new ApiResponse(200, task, "Task found");
});

/**
 * Client reviews a CS-shared draft:
 * - APPROVED → notify CS (service + project chat); CS then shares to Admin QC
 * - REQUEST_CHANGES → back to designer (feedback)
 */
const ClientReviewTask = asyncHandler(async (req: RequestUser) => {
  const taskId = String(req.params.taskId || "").trim();
  const decision = String(req.body?.decision || "")
    .toUpperCase()
    .trim();
  const notes = String(req.body?.notes || "").trim();
  const callerUserId = String(req.user?.userId || "");

  if (!taskId || !mongoose.Types.ObjectId.isValid(taskId)) {
    return new ApiResponse(400, null, "Invalid Task ID");
  }
  if (decision !== "APPROVED" && decision !== "REQUEST_CHANGES") {
    return new ApiResponse(
      400,
      null,
      "decision must be APPROVED or REQUEST_CHANGES"
    );
  }
  if (decision === "REQUEST_CHANGES" && !notes) {
    return new ApiResponse(400, null, "notes are required for REQUEST_CHANGES");
  }

  const task = await Tasks.findById(taskId).populate({
    path: "project",
    select: "_id userId title brandId productPath",
  });
  if (!task) {
    return new ApiResponse(404, null, "Task not found");
  }

  const project = task.project as
    | {
        _id?: unknown;
        userId?: unknown;
        title?: string;
        brandId?: unknown;
        productPath?: string;
      }
    | null
    | undefined;
  const ownerId =
    project?.userId != null
      ? String(
          typeof project.userId === "object" &&
            project.userId &&
            "_id" in (project.userId as object)
            ? (project.userId as { _id: unknown })._id
            : project.userId
        )
      : "";
  if (!ownerId || ownerId !== callerUserId) {
    return new ApiResponse(403, null, "Not allowed to review this task");
  }

  const current = String(task.status || "").toLowerCase();
  const description = String(task.description ?? "");
  const alreadyClientApproved = /\[client_approved\]/i.test(description);

  // Idempotent: client already approved (or task already in Admin QC from that approve).
  if (
    decision === "APPROVED" &&
    (alreadyClientApproved || current === "admin_qc")
  ) {
    return new ApiResponse(200, task, "Client approval already recorded");
  }

  // Accept client_review (canonical) and submitted (forward message sent but status lag).
  const awaitingClient =
    current === "client_review" || current === "submitted";
  if (!awaitingClient) {
    return new ApiResponse(
      409,
      null,
      `Task is not awaiting client review (status: ${current || "unknown"})`
    );
  }

  const taskDisplay = String(task._id).slice(-6).toUpperCase();
  const brand = String(project?.title || task.title || "Creative");
  const brandId = project?.brandId != null ? String(project.brandId) : "";
  const productPath = String(project?.productPath || "").trim();

  if (decision === "APPROVED") {
    // Formal Approved! → Admin QC queue automatically (no CS handoff).
    task.status = "admin_qc";
    const base = description
      .replace(/\n*\s*\[requested_by:client\]\s*/gi, "\n")
      .replace(/\n*\s*\[client_approved\]\s*/gi, "\n")
      .trim();
    task.description = [base, "[client_approved]"].filter(Boolean).join("\n\n");
  } else {
    task.status = "feedback";
    const base = description.trim();
    task.description = [
      base,
      "[requested_by:client]",
      notes ? `Client change request: ${notes}` : "",
    ]
      .filter(Boolean)
      .join("\n\n");
  }

  await task.save();

  {
    const stamp = `${taskId}:${decision}:${Date.now()}`;
    const ref = { taskId: String(taskId) };
    if (decision === "APPROVED") {
      fireStaffEvent("CLIENT_APPROVED", { ref, dedupeKey: stamp });
      fireStaffEvent("QC_SUBMITTED", { ref, dedupeKey: stamp });
    } else {
      fireStaffEvent("CLIENT_REQUESTED_REVISION", { ref, dedupeKey: stamp });
      const rounds = (String(task.description ?? "").match(/Client change request:/gi) ?? []).length;
      if (rounds >= 3) {
        fireStaffEvent("APPROVAL_CYCLE_LONG", {
          ref,
          vars: { "Revision Count": rounds },
          dedupeKey: `${taskId}:cycle:${rounds}`,
        });
      }
    }
  }

  await notifyProjectOwner({
    projectId: project?._id,
    events:
      decision === "APPROVED"
        ? { human: "CLIENT_APPROVED", hybrid: "HYBRID_APPROVED" }
        : { human: "CLIENT_REQUESTED_REVISION", hybrid: "HYBRID_FEEDBACK_SUBMITTED" },
    dedupeKey: `${taskId}:${decision}:${Date.now()}`,
  });
  if (decision === "APPROVED") {
    await notifyProjectOwner({
      projectId: project?._id,
      events: { human: "QC_IN_PROGRESS", hybrid: null },
      dedupeKey: `${taskId}:admin_qc:${Date.now()}`,
    });
  }

  try {
    const { collaborationChannelService } = await import(
      "../services/collaboration/collaboration-channel-service"
    );
    const projectId = project?._id ? String(project._id) : "";

    const approvalMeta = {
      kind: "client_approved_pending_qc",
      taskId: String(task._id),
      taskDisplayId: taskDisplay,
      brand,
      service: String(task.title || brand),
      requestedBy: "client",
      decision: "approved",
      reviewStatus: "approved",
      forwardedToAdminQc: true,
      autoForwardedToAdminQc: true,
    };

    const approvalText = `Client approved ${brand} (${taskDisplay}) — sent to Admin QC.`;

    // Client ↔ CS service room
    if (decision === "APPROVED" && brandId && productPath) {
      try {
        const serviceChannel = await collaborationChannelService.ensureForService({
          userId: callerUserId,
          brandId,
          productPath,
          serviceLabel: String(task.title || brand),
          allowOversightBrandLoad: true,
        });
        const serviceChannelId = String(
          (serviceChannel as { channelId?: string })?.channelId || ""
        ).trim();
        if (serviceChannelId) {
          await collaborationChannelService.sendMessage({
            userId: callerUserId,
            channelId: serviceChannelId,
            text: approvalText,
            messageType: "notification",
            metadata: approvalMeta,
          });
        }
      } catch (err) {
        console.warn(
          "[ClientReviewTask] service chat notify failed (non-fatal):",
          err instanceof Error ? err.message : err
        );
      }
    }

    // CS ↔ designer project room — same card for Job Tracker.
    if (projectId) {
      const channel = await collaborationChannelService.ensureForProject({
        actorUserId: callerUserId,
        projectId,
      });
      const channelId = String(
        (channel as { channelId?: string })?.channelId || ""
      ).trim();
      if (channelId) {
        if (decision === "APPROVED") {
          await collaborationChannelService.sendMessage({
            userId: callerUserId,
            channelId,
            text: approvalText,
            messageType: "notification",
            metadata: approvalMeta,
          });
        } else {
          await collaborationChannelService.sendMessage({
            userId: callerUserId,
            channelId,
            text: `Client requested changes on ${brand} (${taskDisplay}):\n\n${notes}\n\nPlease revise and resubmit.`,
            messageType: "notification",
            metadata: {
              kind: "draft_decision",
              taskId: String(task._id),
              taskDisplayId: taskDisplay,
              decision: "rejected",
              changeNotes: notes,
              requestedBy: "client",
            },
          });
        }
      }
    }
  } catch (err) {
    console.warn(
      "[ClientReviewTask] chat notify failed (non-fatal):",
      err instanceof Error ? err.message : err
    );
  }

  return new ApiResponse(200, task, "Client review recorded");
});

/** CS removes a task assigned to the wrong resource (and closes its escalations). */
const DeleteTask = asyncHandler(async (req: RequestUser) => {
  const { taskId } = req.params;
  if (!taskId || !mongoose.Types.ObjectId.isValid(taskId)) {
    return new ApiResponse(400, null, "Invalid Task ID");
  }
  const task = await Tasks.findByIdAndDelete(taskId);
  if (!task) return new ApiResponse(404, null, "Task not found");
  if (!["approved", "completed"].includes(String(task.status))) {
    const resourceUserId = await staffToUserId(task.assignedTo);
    fireStaffEvent("TASK_CANCELLED", {
      ref: { projectId: task.project ? String(task.project) : undefined },
      vars: { "Project Name": task.title, "TASK ID": `TASK-${String(task._id).slice(-6).toUpperCase()}` },
      to: { resource: resourceUserId ? [resourceUserId] : [] },
      actorUserId: req.user?.userId ? String(req.user.userId) : undefined,
      dedupeKey: String(taskId),
    });
  }
  await resolveEscalationsForTask(taskId, "task_deleted");
  return new ApiResponse(200, { _id: taskId }, "Task deleted");
});

export {
  DeleteTask,
  CreateTask,
  TaskList,
  UpdateTask,
  TaskListByUserId,
  TaskListForResource,
  getTaskById,
  ClientReviewTask,
};
