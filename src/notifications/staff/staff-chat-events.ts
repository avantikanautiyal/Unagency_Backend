/**
 * Chat → staff notifications:
 *   client message   → CS members (CS #87)
 *   resource message → CS members (CS #59)
 *   CS message       → resource members (Resource #36)
 *   @mention of a staff user → CS #60 / Resource #37
 * One notification per sender per conversation per 10-minute window, so a
 * burst of messages does not flood the bell (mentions are never throttled).
 */
import mongoose from "mongoose";
import Users from "../../models/users.model";
import Tasks from "../../models/tasks.model";
import { ConversationMember, type IConversation } from "../../platform/collaboration/models";
import { loadStaffContext, notifyStaff, staffRoleOf } from "./staff-notification-service";

const WINDOW_MS = 10 * 60 * 1000;

export async function notifyStaffOfChatMessage(input: {
  conversation: IConversation;
  senderUserId: string;
  text: string;
  messageId: string;
}): Promise<void> {
  try {
    const { conversation, senderUserId } = input;
    const members = await ConversationMember.find({ conversationId: conversation._id })
      .select("userId")
      .lean();
    const memberIds = members.map((m) => String(m.userId));
    const users = await Users.find({ _id: { $in: memberIds } }).select("role name").lean();
    const sender = users.find((u) => String(u._id) === senderUserId)
      ?? (await Users.findById(senderUserId).select("role name").lean());
    if (!sender) return;
    const senderRole = String(sender.role ?? "").toLowerCase();
    const byRole = (role: string) =>
      users.filter((u) => String(u.role) === role && String(u._id) !== senderUserId).map((u) => String(u._id));

    const ctx = await loadStaffContext({
      projectId: conversation.projectId ? String(conversation.projectId) : undefined,
      requirementId: conversation.briefId ? String(conversation.briefId) : undefined,
      customerUserId:
        !conversation.projectId && !conversation.briefId && conversation.createdByUserId
          ? String(conversation.createdByUserId)
          : undefined,
      conversationId: String(conversation._id),
    });
    const vars = {
      ...ctx.vars,
      "Project Name": ctx.vars["Project Name"] || conversation.name,
      "Client Name": senderRole === "customer" ? sender.name : ctx.vars["Client Name"],
      "Resource Name": senderRole === "resource" ? sender.name : ctx.vars["Resource Name"],
      "CS Name": senderRole === "servicing" ? sender.name : ctx.vars["CS Name"],
    };
    const ref = { ...ctx.ref, conversationId: String(conversation._id) };
    // Project chats have no task of their own: link the CTA to the project's
    // task (open first, else latest) so "Open Chat" lands on that task's chat.
    if (!ref.taskId && ref.projectId) {
      const task =
        (await Tasks.findOne({ project: ref.projectId, status: { $nin: ["approved", "completed"] } })
          .sort({ updatedAt: -1 })
          .select("_id")
          .lean()) ??
        (await Tasks.findOne({ project: ref.projectId }).sort({ updatedAt: -1 }).select("_id").lean());
      if (task) ref.taskId = String(task._id);
    }
    const bucket = Math.floor(Date.now() / WINDOW_MS);
    const dedupeKey = `${conversation._id}:${senderUserId}:${bucket}`;

    // @mentions (ids embedded as @<24 hex>)
    const mentioned = new Set(
      (input.text.match(/@([a-f0-9]{24})/gi) ?? [])
        .map((m) => m.slice(1))
        .filter((id) => mongoose.isValidObjectId(id) && id !== senderUserId)
    );
    if (mentioned.size) {
      const targets = await Users.find({ _id: { $in: [...mentioned] } }).select("role").lean();
      for (const t of targets) {
        const role = staffRoleOf(t.role);
        if (role === "cs" || role === "resource") {
          await notifyStaff({
            role,
            row: role === "cs" ? 60 : 37,
            userIds: [String(t._id)],
            vars,
            ref,
            dedupeKey: input.messageId,
          });
        }
      }
    }

    const skip = (ids: string[]) => ids.filter((id) => !mentioned.has(id));
    if (senderRole === "customer") {
      await notifyStaff({ role: "cs", row: 87, userIds: skip(byRole("servicing")), vars, ref, dedupeKey });
    } else if (senderRole === "resource") {
      await notifyStaff({ role: "cs", row: 59, userIds: skip(byRole("servicing")), vars, ref, dedupeKey });
    } else if (senderRole === "servicing") {
      await notifyStaff({ role: "resource", row: 36, userIds: skip(byRole("resource")), vars, ref, dedupeKey });
    }
  } catch (err) {
    console.warn("[staff-chat] notify failed:", err instanceof Error ? err.message : err);
  }
}
