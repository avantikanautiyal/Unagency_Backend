import Projects, { IProject } from "../models/projects.model";
import Users from "../models/users.model";
import Brands from "../models/brand.model";
import { RequestUser } from "../types/user";
import { ApiResponse } from "../utils/apiResponse";
import { asyncHandler } from "../utils/asyncHandler";
import Teams from "../models/team.model";
import { createRoomForProject } from "../services/Chatstream";
import Organizations from "../models/organization.model";
import mongoose from "mongoose";
import { ApiError } from "../utils/apiError";
import Staff, { IStaff } from "../models/staff.model";
import { v6 as uuid6 } from "uuid";
import ChatRoom from "../models/chatRoom.model";
import ProjectLogs from "../models/projectlogs.model";
import { Notification } from "../background/utils/notification";
import { EmailQueue } from "../background/queue/email.queue";

import { commonTemplate } from "../emailTemplates/unagency/commonTemplate";
import { NOTIFICATION_CONFIG } from "../utils/constant/emailConstants";
import { parseNotificationContent } from "../utils/notificationUtils";
import MediaFile from "../models/mediaFile.model";
import { dispatchClientNotification } from "../notifications/client-notification-service";
const FRONTEND_URL: string = process.env.FRONTEND_URL!;

import { checkPlanLimit } from "../services/planLimit.service";
import { creativeProjectService } from "../services/creative-project-service";
import { servicingCanAccessCustomer } from "../services/cs-assignment-service";

function resolveStaffId(staff: unknown): string {
  if (!staff) return "";
  if (typeof staff === "object" && staff && "_id" in staff) {
    return String((staff as { _id?: unknown })._id ?? "");
  }
  return String(staff);
}

/*----------------------------------{  for Servecing  }-----------------------------------------*/
//TESTED OK
const createProject = asyncHandler(async (req: RequestUser, res) => {
  console.log("--- createProject Called ---");
  console.log("User:", req.user?.userId);

  // Plan limits deferred — checkPlanLimit is currently a no-op.
  await checkPlanLimit(req.body.userId, req.body.orgId, "START_SERVICE");

  const body: IProject = req.body;

  const files: any = req.files as Express.Multer.File[];

  var mediaFileIds = [];

  if (files?.length > 0) {
    var mediaFiles = await MediaFile.insertMany(
      files.map((file: any) => ({
        url: file.location,
        fileName: file.originalname,
        tag: "project",
      }))
    );
    mediaFileIds = mediaFiles.map((file: any) => file._id);
  }

  if (body.clientTeam && typeof body.clientTeam === "string") {
    body.clientTeam = JSON.parse(body.clientTeam as string);
  }
  if (body.resource && typeof body.resource === "string") {
    body.resource = JSON.parse(body.resource as string);
  }

  // Accept User ids in resource[] and resolve to Staff ids (CS assign path).
  if (Array.isArray(body.resource) && body.resource.length > 0) {
    const resolved: mongoose.Types.ObjectId[] = [];
    for (const raw of body.resource) {
      const id = String(raw ?? "").trim();
      if (!id || !mongoose.Types.ObjectId.isValid(id)) continue;
      const asStaff = await Staff.findById(id).select("_id");
      if (asStaff?._id) {
        resolved.push(asStaff._id as mongoose.Types.ObjectId);
        continue;
      }
      const byUser = await Staff.findOne({ userId: id }).select("_id");
      if (byUser?._id) {
        resolved.push(byUser._id as mongoose.Types.ObjectId);
      }
    }
    body.resource = resolved;
  }

  if (body.orgId) {
    const isExistOrgnization = await Organizations.exists({
      _id: new mongoose.Types.ObjectId(body.orgId),
      owner: body?.userId,
    });
    if (!isExistOrgnization) throw new ApiError("Invalid Organization Id", 404);
  }
  const customer = await Users.findById(body.userId);

  const teamMemberIds = body.clientTeam as string[]; // fetch users
  const teams = await Teams.find({ _id: { $in: teamMemberIds } }).populate(
    "userId"
  );
  const teamsEmail = teams.map((t: any) => t?.userId?.email);
  teamsEmail.push(customer?.email);

  const m = teams.map(
    (member: any) => member.userId + ""
  )
  const create = await Projects.create({ ...body, files: mediaFileIds });

  if (customer) {
    await dispatchClientNotification({
      eventKey:
        String(req.user?.userId ?? "") === String(customer._id)
          ? "PROJECT_CREATED"
          : "PROJECT_CREATED_BY_CS",
      userId: customer._id,
      variables: {
        "Project Name": create.title,
        "Brand Name": (body as any).brandName || "your selected brand",
      },
      primaryAction: {
        action: `/progress?projectId=${create._id}`,
        text: "Open Project",
      },
      entityType: "project",
      entityId: create._id,
      dedupeKey: create._id.toString(),
      channels: ["in_app", "email"],
      symbol: "✓",
      emailSubject: NOTIFICATION_CONFIG.PROJECT_CREATED.email_subject,
    });
  }


  // Notify CS about project creation
  if (customer?.relationship_manager) {
    const staff = await Staff.findById(customer.relationship_manager).populate("userId");
    const relationship_manager = staff?.userId as any;

    if (relationship_manager) {
      const csNotificationData = parseNotificationContent(NOTIFICATION_CONFIG.CS_PROJECT_CREATED.email_body, { Name: relationship_manager?.name || "Member" });
      EmailQueue.add("CS project created", {
        action: "PROJECT",
        data: commonTemplate({
          title: NOTIFICATION_CONFIG.CS_PROJECT_CREATED.email_subject,
          content: csNotificationData.text,
          name: relationship_manager?.name!,
          buttonText: csNotificationData.cta || "View Project",
          buttonLink: `${FRONTEND_URL}/project-logs/${create?._id.toString()}`,
        }),
        email: relationship_manager?.email!,
        userId: relationship_manager?._id.toString(),
        notification: new Notification({
          title: NOTIFICATION_CONFIG.CS_PROJECT_CREATED.in_app_title,
          description: NOTIFICATION_CONFIG.CS_PROJECT_CREATED.in_app_body,
          type: "PROJECT",
          action: `${FRONTEND_URL}/project-logs/${create._id}`,
          actionText: csNotificationData.cta || "view project",
          symbol: "🚀",
        }),
        subject: NOTIFICATION_CONFIG.CS_PROJECT_CREATED.email_subject,
      });
    }
  }
  await ProjectLogs.create({
    projectId: create?._id,
    ActionType: "planning",
    ActionDate: new Date(),
  });
  if (create) {
    const membersList: string[] = teams.map(
      (member: any) => member.userId + ""
    );
    if (!body.orgId)
      return new ApiResponse(
        200,
        { project: create },
        "Project created successfully"
      );



    console.log("creating roomInfo", {
      roomName: create.title,
      roomId: uuid6(),
      project_id: create._id + "",
      membersId: [...membersList, req?.user?.userId!, body.userId + "", ...body?.resource as string[]],
      relationShipManagerId: req?.user?.userId!,
    })
    // Keep project create resilient — chat room is best-effort.
    let roomInfo: { roomId?: string; cid?: string } | null = null;
    try {
      const resourceUserIds: string[] = [];
      if (Array.isArray(body.resource) && body.resource.length > 0) {
        const staffRows = await Staff.find({ _id: { $in: body.resource } }).select(
          "userId"
        );
        for (const row of staffRows) {
          if (row.userId) resourceUserIds.push(String(row.userId));
        }
      }
      const memberUserIds = [
        ...membersList,
        String(req?.user?.userId || ""),
        String(body.userId || ""),
        ...resourceUserIds,
      ].filter(Boolean);
      roomInfo = await createRoomForProject({
        roomName: create.title,
        roomId: `project_${String(create._id).replace(/[^a-zA-Z0-9]/g, "").slice(0, 48)}`,
        project_id: create._id + "",
        membersId: memberUserIds,
        org_id: body.orgId + "",
        relationShipManagerId: req?.user?.userId!,
      });
      void import("../services/collaboration/collaboration-channel-service")
        .then(({ collaborationChannelService }) => {
          if (!collaborationChannelService.isConfigured()) return;
          return collaborationChannelService.provisionForProject({
            projectId: String(create._id),
            name: String(create.title || "Project"),
            organizationId: String(body.orgId || ""),
            memberUserIds,
            createdByUserId: String(req?.user?.userId),
          });
        })
        .catch(() => undefined);
      if (roomInfo?.cid || roomInfo?.roomId) {
        await ChatRoom.create({
          cid: roomInfo?.cid,
          project_id: create._id + "",
          room_type: "project",
          entityKind: "project",
          entityId: String(create._id),
          organizationId: body.orgId
            ? new mongoose.Types.ObjectId(String(body.orgId))
            : undefined,
          roomId: roomInfo?.roomId,
          members: memberUserIds,
          name: create.title,
        });
      }
    } catch (err) {
      console.warn(
        "[createProject] project chat room failed (non-fatal):",
        err instanceof Error ? err.message : err
      );
    }
    return new ApiResponse(
      200,
      { chatRoom: roomInfo, project: create },
      "Project created successfully"
    );
  }
});

//TESTED OK
export const FetchAssignedProjects = asyncHandler(
  async (req: RequestUser, res) => {
    const staff: IStaff = req.user?.staff as IStaff;
    if (!staff) throw new ApiError("You are not a staff", 400);
    const projects = await Projects.aggregate([
      {
        $lookup: {
          from: "users",
          localField: "userId",
          foreignField: "_id",
          as: "user",
        },
      },
      {
        $unwind: "$user",
      },
      {
        $match: {
          "user.relationship_manager": staff?._id,
        },
      },
      {
        $lookup: {
          from: "categories",
          localField: "category",
          foreignField: "_id",
          as: "category",
        },
      },
      {
        $unwind: "$category",
      },
      {
        $sort: {
          createdAt: -1,
        },
      },
      {
        $project: {
          category: 1,
          title: 1,
          description: 1,
          startDate: 1,
          deadline: 1,
          status: 1,
          "user.name": 1,
          "user._id": 1,
          "user.email": 1,
        },
      },
    ]);

    return new ApiResponse(200, projects, "Project Fetched");
  }
);
// TESTED OK
const fetchProjectListByClientId = asyncHandler(
  async (req: RequestUser, res) => {
    const role = req.user?.role;
    if (role === "customer") {
      const projects = await Projects.find({ userId: req.user?.userId })
        .populate({
          path: "userId",
          select: "firebaseId role name email",
        })
        .populate({
          path: "category",
          select: "title",
        })
        .sort({ createdAt: -1 });
      return new ApiResponse(200, projects, "Projects fetched successfully");
    }

    if (role === "servicing") {
      const canAccess = await servicingCanAccessCustomer({
        staffId: resolveStaffId(req.user?.staff),
        customerId: String(req.params?.userId || ""),
        role,
      });
      if (!canAccess) throw new ApiError("You are not a staff", 400);
    }
    const projects = await Projects.find({
      userId: req.params?.userId,
    }).sort({ createdAt: -1 });
    return new ApiResponse(200, projects, "Projects fetched successfully");
  }
);

//TESTED OK
const updateProject = asyncHandler(async (req: RequestUser, res) => {
  const projectId = req.params.projectId;
  const body: IProject = req.body;

  const checkRelationShipManager = await Users.findOne({
    _id: body.userId,
    relationship_manager: req?.user?.staff,
  });

  if (checkRelationShipManager) {
    const update = await Projects.findOneAndUpdate(
      {
        userId: body.userId,
        _id: projectId,
      },
      {
        $set: {
          title: body.title,
          category: body.category,
          description: body?.description,
          startDate: body?.startDate,
          deadline: body?.deadline,
          idleNotificationSent: false,
        },
      }
    );

    const teamMemberIds = update?.clientTeam as string[]; // fetch users
    const teams = await Teams.find({ _id: { $in: teamMemberIds } }).populate(
      "userId"
    );
    const teamsEmail = teams.map((t: any) => t?.userId?.email);
    const customer = await Users.findById(update?.userId);
    teamsEmail.push(customer?.email);

    // EmailQueue.add("project update", {
    //   action: "PROJECT",
    //   data: commonTemplate({
    //     name: customer?.name!,
    //     content: IN_APP_NOTIFICATION_MESSAGES.,
    //     title: "UNAGENCY",
    //   }),
    //   userId: customer?._id.toString(),
    //   email: teamsEmail.join(","),
    //   notification: new Notification({
    //     title: update?.title!,
    //     description: update?.description!,
    //     type: "PROJECT",
    //     action: "project.open",
    //     actionText: "view projects",
    //     symbol: "🍾",
    //   }),
    //   subject: `Project update (${update?.status}) ` + update?.title!,
    // });
    // // currently sending a notificaiton to only a owner
    // await sendNotificationFCM({
    //   notification: new Notification({
    //     title: update?.title! + " (" + update?.status + ")",
    //     description: update?.description!,
    //     type: "PROJECT",
    //     action: "project.open",
    //     actionText: "view projects",
    //     symbol: "🍾",
    //   }),
    //   user: customer as any,
    // });

    return new ApiResponse(200, update, "Project updated successfully");
  } else {
    return new ApiResponse(401, null, "You are not assigned for this Customer");
  }
});

//TESTED OK
const fetchProjectById = asyncHandler(async (req: RequestUser, res) => {
  const projectId = req.params.projectId;
  const role = req.user?.role;
  if (role === "admin" || role === "superadmin") {
    const project = await Projects.findById(projectId)
      .populate({ path: "userId", select: "firebaseId role name email" })
      .populate({ path: "category", select: "title" })
      .populate("files")
      .lean();
    if (!project) {
      throw new ApiError(404, "Project not found");
    }
    const { resolveProjectAiProviders } = await import(
      "../platform/api/services/admin-execution-providers-service"
    );
    const aiProviders = await resolveProjectAiProviders(project);
    let brandName: string | undefined;
    const rawBrandId = (project as { brandId?: unknown }).brandId;
    if (rawBrandId && mongoose.isValidObjectId(String(rawBrandId))) {
      const brand = await Brands.findById(String(rawBrandId)).select("name").lean();
      brandName = (brand as { name?: string } | null)?.name?.trim() || undefined;
    }
    return new ApiResponse(
      200,
      { ...project, aiProviders, brandName },
      "Project fetched successfully"
    );
  }
  if (role === "customer") {
    const project = await Projects.findOne({
      userId: req.user?.userId,
      _id: projectId,
    })
      .populate({
        path: "userId",
        select: "firebaseId role name email",
      })
      .populate({
        path: "clientTeam",
        select: "userId",
        populate: { path: "userId", select: ["name", "email"] },
      })
      .populate({
        path: "category",
        select: "title",
      })
      .populate("files");
    return new ApiResponse(200, project, "Project fetched successfully");
  }

  const project = await Projects.aggregate([
    {
      $match: {
        _id: new mongoose.Types.ObjectId(projectId), // Filter for the specific project ID
      },
    },
    {
      $lookup: {
        from: "users",
        localField: "userId",
        foreignField: "_id",
        as: "user",
      },
    },
    { $unwind: "$user" },
    {
      $lookup: {
        from: "categories",
        localField: "category",
        foreignField: "_id",
        as: "category",
      },
    },
    {
      $unwind: {
        path: "$category",
        preserveNullAndEmptyArrays: true,
      },
    },
    {
      $match: {
        "user.relationship_manager": new mongoose.Types.ObjectId(
          (req?.user?.staff as IStaff)?._id
        ),
      },
    },
    { $limit: 1 },
    {
      $lookup: {
        from: "mediafiles",
        localField: "files",
        foreignField: "_id",
        as: "files",
      },
    },
    {
      $lookup: {
        from: "staff", // Collection name for resources
        localField: "resource",
        foreignField: "_id",
        as: "resourceDetails",
      },
    },
    {
      $lookup: {
        from: "teams",
        localField: "clientTeam",
        foreignField: "_id",
        as: "clientTeamDetails",
        pipeline: [
          {
            $lookup: {
              from: "users",
              localField: "userId",
              foreignField: "_id",
              as: "userId",
            },
          },
          { $unwind: "$userId" },
          {
            $project: {
              userId: {
                _id: "$userId._id",
                name: "$userId.name",
                email: "$userId.email",
              },
            },
          },
        ],
      },
    },
    {
      $project: {
        _id: 1, // Include the project ID
        title: 1,
        category: 1,
        description: 1,
        startDate: 1,
        deadline: 1,
        clientTeam: 1,
        clientTeamDetails: 1,
        status: 1,
        createdAt: 1,
        updatedAt: 1,
        user: {
          _id: "$user._id",
          name: "$user.name",
          email: "$user.email",
          image: "$user.image",
        },
        resource: 1, // Retain the resource field
        resourceDetails: 1,
        files: 1,
      },
    },
  ]);

  const singleProject = project?.length > 0 ? project[0] : null;
  return new ApiResponse(200, singleProject, "My Project fetched successfully");
});

//TESTED OK
/**------------------------------{ for Customer  }------------------------------------- */
const FetchMyProjects = asyncHandler(async (req: RequestUser, res) => {
  const userId: string = req?.user?.userId!;
  const projects = await Projects.find({
    userId: new mongoose.Types.ObjectId(userId as string),
  })
    .populate({
      path: "userId",
      select: "firebaseId role name email",
    })
    .populate({
      path: "category",
      select: "title",
    })
    .sort({ createdAt: -1 });
  return new ApiResponse(200, projects, "Projects fetched successfully");
});

//TESTED OK
const getProjectLogs = asyncHandler(async (req, res) => {
  const projectId = req.params.projectId;
  const logs = await ProjectLogs.find({
    projectId: projectId,
  });
  return new ApiResponse(200, logs, "Project Logs fetched successfully");
});

//TESTED OK
const createProjectLogs = asyncHandler(async (req: RequestUser, res) => {
  const projectId = req.params.projectId;
  const customerId = req.params.customerId;
  const stage = req.params.stage;
  const checkRelationShipManager = await Users.findOne({
    _id: customerId,
    relationship_manager: req?.user?.staff,
  });

  if (checkRelationShipManager) {
    const exists = await ProjectLogs.exists({
      projectId: projectId,
      ActionType: stage,
    });
    if (exists) {
      return new ApiResponse(409, null, "Already in records");
    }
    const update = await Projects.findByIdAndUpdate(projectId, {
      $set: {
        status: stage,
        idleNotificationSent: false,
        // ProjectLogs dedupe means each stage is applied once — safe to stamp.
        ...(stage === "approved" || stage === "delivered" || stage === "closed"
          ? { approvedAt: new Date() }
          : {}),
      },
    });
    const create = await ProjectLogs.create({
      projectId: projectId,
      ActionDate: new Date(),
      ActionType: stage,
    });

    const teamMemberIds = update?.clientTeam as string[]; // fetch users
    const teams = await Teams.find({ _id: { $in: teamMemberIds } }).populate(
      "userId"
    );
    const teamsEmail = teams.map((t: any) => t?.userId?.email);
    const customer = await Users.findById(update?.userId);
    teamsEmail.push(customer?.email);

    const clientEventByStage = {
      initiated: "PRODUCTION_STARTED",
      delivered: "DRAFT_SENT_TO_CLIENT",
      revision: "REVISION_STARTED",
      approved: "FINAL_FILES_READY",
      closed: "PROJECT_COMPLETED",
    } as const;
    const clientEvent =
      clientEventByStage[stage as keyof typeof clientEventByStage];

    if (customer && update && clientEvent) {
      await dispatchClientNotification({
        eventKey: clientEvent,
        userId: customer._id,
        variables: { "Project Name": update.title },
        primaryAction:
          stage === "closed"
            ? { action: "/choose-mode", text: "Start New Project" }
            : {
                action: `/progress?projectId=${update._id}`,
                text:
                  stage === "approved"
                    ? "Download Files"
                    : stage === "delivered"
                      ? "See Creative"
                      : "Track Progress",
              },
        secondaryAction:
          stage === "closed"
            ? {
                action: `/progress?projectId=${update._id}`,
                text: "View Project",
              }
            : undefined,
        entityType: "project",
        entityId: update._id,
        dedupeKey: `${update._id}:${stage}`,
        channels:
          stage === "approved" || stage === "closed"
            ? ["in_app", "push", "email"]
            : ["in_app", "email"],
      });
    }


    // Notify CS about project status updates
    if (customer?.relationship_manager) {
      const staff = await Staff.findById(customer.relationship_manager).populate("userId");
      const relationship_manager_log = staff?.userId as any;

      if (relationship_manager_log) {
        if (stage === "approved") {
          EmailQueue.add("CS project delivery sent", {
            action: "PROJECT",
            data: commonTemplate({
              title: NOTIFICATION_CONFIG.CS_DELIVERY_SENT.email_subject,
              content: NOTIFICATION_CONFIG.CS_DELIVERY_SENT.email_body,
              name: relationship_manager_log?.name!,
              buttonText: "View Project",
              buttonLink: `${FRONTEND_URL}/project-logs/${update?._id.toString()}`,
            }),
            email: relationship_manager_log?.email!,
            userId: relationship_manager_log?._id.toString(),
            notification: new Notification({
              title: NOTIFICATION_CONFIG.CS_DELIVERY_SENT.in_app_title,
              description: NOTIFICATION_CONFIG.CS_DELIVERY_SENT.in_app_body,
              type: "PROJECT",
              action: `${FRONTEND_URL}/project-logs/${update?._id}`,
              actionText: "view project",
              symbol: "📤",
            }),
            subject: NOTIFICATION_CONFIG.CS_DELIVERY_SENT.email_subject,
          });
        }
        if (stage === "closed") {
          EmailQueue.add("CS project completed", {
            action: "PROJECT",
            data: commonTemplate({
              title: NOTIFICATION_CONFIG.CS_PROJECT_COMPLETED.email_subject,
              content: NOTIFICATION_CONFIG.CS_PROJECT_COMPLETED.email_body,
              name: relationship_manager_log?.name!,
              buttonText: "View Project",
              buttonLink: `${FRONTEND_URL}/project-logs/${update?._id.toString()}`,
            }),
            email: relationship_manager_log?.email!,
            userId: relationship_manager_log?._id.toString(),
            notification: new Notification({
              title: NOTIFICATION_CONFIG.CS_PROJECT_COMPLETED.in_app_title,
              description: NOTIFICATION_CONFIG.CS_PROJECT_COMPLETED.in_app_body,
              type: "PROJECT",
              action: `${FRONTEND_URL}/project-logs/${update?._id}`,
              actionText: "view project",
              symbol: "🏁",
            }),
            subject: NOTIFICATION_CONFIG.CS_PROJECT_COMPLETED.email_subject,
          });
        }
      }
    }
    return new ApiResponse(200, create, "Project log created successfully");
  } else {
    return new ApiResponse(401, null, "You are not assigned for this Customer");
  }
});

/**
 * Customer AI Create Design — upsert a project so Home/Projects show status.
 * POST /projects/creative
 */
const upsertCreativeProject = asyncHandler(async (req: RequestUser) => {
  const userId = String(req.user?.userId || "");
  if (!userId) throw new ApiError("Unauthorized", 401);

  // Legacy installs may still have unique title index — drop if present.
  try {
    await Projects.collection.dropIndex("title_1");
  } catch {
    // index may not exist
  }

  const data = await creativeProjectService.upsert({
    userId,
    orgId:
      (req.body?.orgId as string | undefined) ||
      (req.body?.organizationId as string | undefined) ||
      (req.user as any)?.orgId,
    title: req.body?.title,
    description: req.body?.description,
    status: req.body?.status,
    service: req.body?.service,
    categoryId: req.body?.categoryId,
    categoryTitle: req.body?.categoryTitle,
    executionId: req.body?.executionId,
    sessionId: req.body?.sessionId,
    refineFromExecutionId: req.body?.refineFromExecutionId,
    projectId: req.body?.projectId,
    preserveTitle: Boolean(req.body?.preserveTitle),
    sourceRouteId: req.body?.sourceRouteId,
    artifactId: req.body?.artifactId,
    brandId: req.body?.brandId,
    productPath: req.body?.productPath,
    resumeStep: req.body?.resumeStep,
    subtype: req.body?.subtype,
    platform: req.body?.platform,
    format: req.body?.format,
    category: req.body?.category,
    prompt: req.body?.prompt,
    creationMode: req.body?.creationMode || req.body?.productMode,
  });
  return new ApiResponse(200, data, "Creative project upserted");
});

/**
 * Customer status update for own projects (Approve → Completed, etc.).
 * PATCH /projects/:projectId/status
 */
const updateMyProjectStatus = asyncHandler(async (req: RequestUser) => {
  const userId = String(req.user?.userId || "");
  if (!userId) throw new ApiError("Unauthorized", 401);
  const data = await creativeProjectService.updateStatus({
    userId,
    projectId: String(req.params.projectId || ""),
    status: String(req.body?.status || ""),
    artifactId: req.body?.artifactId,
    sourceRouteId: req.body?.sourceRouteId,
    title: req.body?.title,
    description: req.body?.description,
    resumeStep: req.body?.resumeStep,
    prompt: req.body?.prompt,
  });
  return new ApiResponse(200, data, "Project status updated");
});

/**
 * Customer delete for own projects (Home / Projects list).
 * DELETE /projects/:projectId
 */
const deleteMyProject = asyncHandler(async (req: RequestUser) => {
  const userId = String(req.user?.userId || "");
  if (!userId) throw new ApiError("Unauthorized", 401);
  const data = await creativeProjectService.remove({
    userId,
    projectId: String(req.params.projectId || ""),
  });
  return new ApiResponse(200, data, "Project deleted");
});

export {
  createProject,
  fetchProjectListByClientId,
  FetchMyProjects,
  updateProject,
  fetchProjectById,
  getProjectLogs,
  createProjectLogs,
  upsertCreativeProject,
  updateMyProjectStatus,
  deleteMyProject,
};
