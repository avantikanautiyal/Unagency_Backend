import mongoose from "mongoose";
import Staff, { IStaff } from "../models/staff.model";
import { ApiResponse } from "../utils/apiResponse";
import { asyncHandler } from "../utils/asyncHandler";
import Users from "../models/users.model";
import { createDistincChatRoom } from "../services/Chatstream";
import { EmailQueue } from "../background/queue/email.queue";
import { Notification } from "../background/utils/notification";
import { commonTemplate } from "../emailTemplates/unagency/commonTemplate";
import { IN_APP_NOTIFICATION_MESSAGES, NOTIFICATION_CONFIG } from "../utils/constant/emailConstants";
import { fireStaffEvent } from "../notifications/staff/staff-events";
import { notifyStaff, loadStaffContext, staffToUserId } from "../notifications/staff/staff-notification-service";
const FRONTEND_URL: string = process.env.FRONTEND_URL!;

// TESTED OK
const createStaff = asyncHandler(async (req, res) => {
  const staffData: IStaff = req.body;
  const isExist = await Staff.exists({ userId: staffData.userId });
  if (isExist) {
    return new ApiResponse(409, null, "Already user exists");
  }

  const create = await Staff.create(staffData);
  return new ApiResponse(200, create, "Staff created successfully");
});
// TESTED OK
const deleteStaff = asyncHandler(async (req, res) => {
  const staffId = req.params.id;
  if (!mongoose.Types.ObjectId.isValid(staffId)) {
    return new ApiResponse(400, null, "Invalid staff ID");
  }
  const deletedStaff = await Staff.findByIdAndDelete(staffId);
  if (!deletedStaff) {
    return new ApiResponse(404, null, "Staff not found");
  }

  return new ApiResponse(200, null, "Staff deleted successfully");
});
// TESTED OK
const updateStaff = asyncHandler(async (req, res) => {
  const staffId = req.params.id;
  const updateData: IStaff = req.body;
  if (!mongoose.Types.ObjectId.isValid(staffId)) {
    return new ApiResponse(400, null, "Invalid staff ID");
  }

  const updatedStaff = await Staff.findByIdAndUpdate(
    staffId,
    { $set: updateData },
    { new: true, runValidators: true }
  );

  if (!updatedStaff) {
    return new ApiResponse(404, null, "Staff not found");
  }
  return new ApiResponse(200, updateStaff, "Staff Data updated successfully");
});
/**
 * Admin edit of a team member's profile: name (Users) + specialization and
 * notes (Staff). Role, email and password are intentionally not editable here.
 */
const updateStaffProfile = asyncHandler(async (req, res) => {
  const userId = req.params.userId;
  if (!mongoose.Types.ObjectId.isValid(userId)) {
    return new ApiResponse(400, null, "Invalid user ID");
  }
  const user = await Users.findById(userId);
  if (!user || !["servicing", "resource"].includes(String(user.role))) {
    return new ApiResponse(404, null, "Team member not found");
  }
  const body = (req.body ?? {}) as {
    name?: unknown;
    designation?: unknown;
    notes?: unknown;
  };
  if (typeof body.name === "string") {
    const name = body.name.trim();
    if (!name) return new ApiResponse(400, null, "Name is required");
    user.name = name;
    await user.save();
  }
  const staffSet: Record<string, unknown> = {};
  if (typeof body.designation === "string") {
    staffSet.designation =
      body.designation.trim() || (user.role === "servicing" ? "CSM" : "Designer");
  }
  if (typeof body.notes === "string") staffSet.notes = body.notes.trim();
  const staff = await Staff.findOneAndUpdate(
    { userId: user._id },
    {
      $set: staffSet,
      $setOnInsert: { experience: 0, specialization: [] },
    },
    { new: true, upsert: true }
  ).lean();
  return new ApiResponse(
    200,
    {
      userId: String(user._id),
      name: user.name,
      designation: staff?.designation ?? "",
      notes: staff?.notes ?? "",
    },
    "Profile updated successfully"
  );
});
// TESTED OK
const fetchStaff = asyncHandler(async (req, res) => {
  const staffList = await Staff.find({}).populate({
    path: "userId",
    select: "firebaseId role name email", // Only include `name` and `email` from User
  });
  return new ApiResponse(200, staffList, "Staff list fetched successfully");
});
// TESTED OK
const fetchStaffById = asyncHandler(async (req, res) => {
  const staffId = req.params.id;
  if (!mongoose.Types.ObjectId.isValid(staffId)) {
    return new ApiResponse(400, null, "Invalid staff ID");
  }

  const staff = await Staff.findById(staffId);
  if (!staff) {
    return new ApiResponse(404, null, "Staff not found");
  }
  return new ApiResponse(200, staff, "Staff fetched successfully");
});

const AssignManagerToCustomer = asyncHandler(async (req, res) => {
  const { customerId, staffId } = req.body;
  if (!customerId || !staffId) {
    return new ApiResponse(400, null, "All fields are required");
  }
  const checkCustomer = await Users.findOne({ _id: customerId });
  if (!checkCustomer) {
    return new ApiResponse(400, null, "Customer is invalid");
  }

  const checkStaff = await Staff.findOne({ _id: staffId }).populate("userId");
  if (!checkStaff) {
    return new ApiResponse(400, null, "Staff ID is invalid");
  }

  const previousManager = checkCustomer.relationship_manager
    ? String(checkCustomer.relationship_manager)
    : undefined;
  checkCustomer.relationship_manager = staffId;
  await createDistincChatRoom({
    roomName: `${(checkStaff?.userId as any)?.name}, ${checkCustomer.name}`,
    members: [
      checkStaff.userId._id + "",
      checkCustomer._id + "",
    ],
    createdBy: checkCustomer._id + "",
    room_type: "personal",
    isCustomer: true,
  }); //CReating a Channel between Customer and Relationship Manager

  await checkCustomer.save();

  // Notify CS about assignment
  EmailQueue.add("CS assigned to client", {
    action: "COMMON",
    data: commonTemplate({
      title: "New client assigned",
      content: IN_APP_NOTIFICATION_MESSAGES.CS_ASSIGNED_TO_CLIENT,
      name: (checkStaff?.userId as any)?.name!,
      buttonText: "View Client",
      buttonLink: `${FRONTEND_URL}/customers/${checkCustomer?._id}`,
    }),
    email: (checkStaff?.userId as any)?.email!,
    userId: (checkStaff?.userId as any)?._id.toString(),
    notification: new Notification({
      title: NOTIFICATION_CONFIG.CS_ASSIGNED_TO_CLIENT.in_app_title,
      description: NOTIFICATION_CONFIG.CS_ASSIGNED_TO_CLIENT.in_app_body,
      type: "COMMON",
      action: `${FRONTEND_URL}/customers/${checkCustomer?._id}`,
      actionText: "view client",
      symbol: "🤝",
    }),
    subject: "New client assigned",
  });

  void notifyClientOwnership({
    customerUserId: String(checkCustomer._id),
    newStaffId: String(staffId),
    previousStaffId: previousManager,
  });

  return new ApiResponse(200, null, "Manager is assigned successfully");
});

/** CS rows 1/2/3, Super Admin 31/32, Admin 60 for a client's CS owner change. */
async function notifyClientOwnership(input: {
  customerUserId: string;
  newStaffId: string;
  previousStaffId?: string;
}): Promise<void> {
  if (input.previousStaffId === input.newStaffId) return;
  const [newUser, oldUser] = await Promise.all([
    staffToUserId(input.newStaffId),
    staffToUserId(input.previousStaffId),
  ]);
  const names = await Users.find({ _id: { $in: [newUser, oldUser].filter(Boolean) } }).select("name").lean();
  const nameOf = (id?: string) => names.find((u) => String(u._id) === id)?.name ?? "";
  const ctx = await loadStaffContext({ customerUserId: input.customerUserId });
  const vars = {
    ...ctx.vars,
    "Previous CS": nameOf(oldUser),
    "Old CS": nameOf(oldUser),
    "Old Manager": nameOf(oldUser),
    "New CS": nameOf(newUser),
    "New Manager": nameOf(newUser),
    "Your Name": nameOf(newUser),
    "CS Name": nameOf(newUser),
  };
  const stamp = `${input.customerUserId}:${input.newStaffId}:${Date.now()}`;
  if (newUser) {
    await notifyStaff({ role: "cs", row: oldUser ? 2 : 1, userIds: [newUser], vars, ref: ctx.ref, dedupeKey: stamp });
  }
  if (oldUser) {
    await notifyStaff({ role: "cs", row: 3, userIds: [oldUser], vars, ref: ctx.ref, dedupeKey: stamp });
  }
  fireStaffEvent(oldUser ? "CS_OWNERSHIP_CHANGED" : "CS_ASSIGNED_TO_CLIENT", {
    ref: ctx.ref,
    vars,
    dedupeKey: stamp,
  });
}

export {
  updateStaffProfile,
  createStaff,
  fetchStaffById,
  fetchStaff,
  updateStaff,
  deleteStaff,
  AssignManagerToCustomer,
};
