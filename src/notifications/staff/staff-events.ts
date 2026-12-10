/**
 * Domain event → which staff rows fire, for whom.
 * "owner": CS = the client's CS owner / requirement CS / task creator;
 *          Resource = the task's assignee (or every open-task assignee of the project).
 * "all":   every active user with that role (default for admin / superadmin).
 * Rows refer to the PDF row numbers in staff-notification-catalog.ts.
 */
import {
  loadStaffContext,
  notifyStaff,
  staffUserIdsWithRole,
  type StaffRef,
} from "./staff-notification-service";
import type { StaffRole, StaffVars } from "./staff-notification-catalog";

type Audience = "owner" | "all";
type Target = readonly [StaffRole, number, Audience?];

export const STAFF_EVENTS = {
  // Client / organisation
  CS_ASSIGNED_TO_CLIENT: [["superadmin", 31]],
  CS_OWNERSHIP_CHANGED: [["superadmin", 32], ["admin", 60]],
  ORG_CREATED: [["cs", 4], ["superadmin", 9]],
  ORG_UPDATED: [["cs", 5], ["superadmin", 16]],
  CLIENT_REP_ADDED: [["cs", 6], ["superadmin", 14]],
  CLIENT_FILE_UPLOADED: [["cs", 8], ["superadmin", 15]],
  MEMBERSHIP_ACTIVE: [["cs", 9], ["superadmin", 10]],
  PLAN_UPGRADED: [["cs", 10], ["superadmin", 11]],
  PLAN_DOWNGRADED: [["cs", 10], ["superadmin", 12]],
  PLAN_EXPIRED: [["cs", 114], ["superadmin", 94]],
  ACCOUNT_PAUSED: [["cs", 11], ["superadmin", 17]],
  ACCOUNT_RESUMED: [["cs", 12], ["superadmin", 18]],
  PAYMENT_CONFIRMED: [["cs", 118], ["superadmin", 93]],
  PAYMENT_FAILED: [["cs", 119], ["superadmin", 92]],
  INVOICE_READY: [["superadmin", 95]],
  REFUND_ISSUED: [["superadmin", 96]],

  // Requests & briefs
  REQUEST_RECEIVED: [["cs", 13]],
  REQUEST_HIGH_PRIORITY: [["cs", 126]],
  REQUEST_UNASSIGNED: [["cs", 14, "all"], ["admin", 3]],
  BRIEF_SUBMITTED: [["cs", 16]],
  CLIENT_UPDATED_BRIEF: [["cs", 17], ["resource", 8], ["admin", 11]],
  CS_UPDATED_BRIEF: [["resource", 7]],
  REQUEST_CANCELLED: [["cs", 23]],
  REQUEST_REOPENED: [["cs", 24]],
  PROJECT_CREATED: [["cs", 100], ["admin", 12]],

  // Routing
  ROUTES_READY: [["cs", 25], ["admin", 21]],
  ROUTE_SELECTED: [["cs", 30], ["admin", 23]],
  ROUTE_GENERATION_FAILED: [["cs", 33], ["admin", 26], ["superadmin", 23]],

  // Assignment & production
  TASK_ASSIGNED: [["resource", 1], ["cs", 37], ["admin", 28]],
  TASK_ASSIGNED_HIGH: [["resource", 25], ["cs", 37], ["admin", 28]],
  TASK_UNASSIGNED_FROM: [["resource", 4]],
  TASK_REASSIGNED_TO: [["resource", 3], ["cs", 39], ["admin", 29]],
  TASK_REASSIGNED_HIGH: [["superadmin", 41]],
  TASK_PRIORITY_CHANGED: [["resource", 24]],
  TASK_PRIORITY_HIGH: [["resource", 25], ["cs", 126]],
  TASK_DEADLINE_ADDED: [["resource", 27]],
  TASK_DEADLINE_CHANGED: [["resource", 28]],
  TASK_DEADLINE_EXTENDED: [["resource", 29]],
  TASK_STARTED: [["resource", 14], ["cs", 50]],
  REVISION_STARTED: [["resource", 64], ["cs", 104]],
  TASK_CANCELLED: [["resource", 22], ["cs", 23]],
  TASK_REOPENED: [["resource", 108], ["cs", 107], ["admin", 20], ["superadmin", 30]],
  TASK_APPROVED: [["resource", 106]],
  TASK_COMPLETED: [["resource", 107]],

  // Drafts & CS review
  FIRST_DRAFT_SUBMITTED: [["cs", 64], ["resource", 50], ["admin", 55]],
  DRAFT_SUBMITTED: [["cs", 65], ["resource", 52], ["admin", 55]],
  REVISED_DRAFT_SUBMITTED: [["cs", 66], ["resource", 53], ["admin", 56]],
  CS_FEEDBACK_ADDED: [["resource", 59], ["cs", 67], ["admin", 63]],
  CS_FEEDBACK_UPDATED: [["resource", 60]],
  REVISION_REQUESTED: [["resource", 61], ["cs", 68]],
  MORE_REVISIONS_REQUESTED: [["resource", 68], ["cs", 68]],
  URGENT_REVISION_REQUESTED: [["resource", 62], ["cs", 68]],

  // QC
  QC_SUBMITTED: [["admin", 34], ["resource", 71], ["cs", 72]],
  QC_RESUBMITTED: [["admin", 38], ["resource", 79], ["cs", 72]],
  QC_SUBMITTED_HIGH: [["admin", 1], ["superadmin", 52]],
  QC_PASSED: [["resource", 72], ["cs", 73], ["admin", 36]],
  QC_PASSED_AFTER_FIX: [["resource", 80], ["cs", 73], ["admin", 36]],
  QC_FAILED: [["resource", 73], ["cs", 74], ["admin", 37]],
  QC_FAILED_REPEATED: [["admin", 46], ["superadmin", 62]],

  // Client review & delivery
  DRAFT_SENT_TO_CLIENT: [["cs", 79], ["resource", 83], ["admin", 65]],
  CLIENT_VIEWED_DRAFT: [["cs", 81], ["resource", 84]],
  CLIENT_FEEDBACK: [["cs", 82], ["resource", 85]],
  CLIENT_NEW_REQUIREMENT: [["cs", 84], ["resource", 87], ["admin", 16], ["superadmin", 28]],
  CLIENT_APPROVED: [["cs", 85], ["resource", 88], ["admin", 67], ["superadmin", 70]],
  CLIENT_REQUESTED_REVISION: [["cs", 83], ["resource", 86], ["admin", 66], ["superadmin", 68]],
  APPROVAL_CYCLE_LONG: [["superadmin", 69]],
  FINAL_FILES_READY: [["cs", 109], ["resource", 90], ["admin", 68], ["superadmin", 71]],
  PROJECT_COMPLETED: [["cs", 108], ["resource", 94], ["admin", 19], ["superadmin", 73]],

  // Chat
  CLIENT_MESSAGE: [["cs", 87]],
  RESOURCE_MESSAGE: [["cs", 59]],
  CS_MESSAGE_TO_RESOURCE: [["resource", 36]],

  // Escalations (raised by CS / Resource / Admin-QC)
  ESC_RAISED_BY_CS: [["cs", 89], ["resource", 98], ["admin", 76], ["superadmin", 38]],
  ESC_RAISED_BY_RESOURCE: [["cs", 92], ["resource", 95], ["admin", 82], ["superadmin", 79]],
  ESC_RAISED_BY_QC: [["cs", 93], ["resource", 102], ["admin", 81], ["superadmin", 80]],
  ESC_OWNERSHIP_CHANGED: [["cs", 96]],
  ESC_RESOLVED: [["cs", 97], ["resource", 104], ["admin", 84], ["superadmin", 82]],
  ESC_REOPENED: [["admin", 85], ["superadmin", 83]],

  // Team administration
  TEAM_MEMBER_ADDED: [["superadmin", 89]],
  TEAM_MEMBER_REMOVED: [["superadmin", 90]],
  TEAM_ACCESS_UPDATED: [["superadmin", 91]],
} as const satisfies Record<string, readonly Target[]>;

export type StaffEventName = keyof typeof STAFF_EVENTS;

export type StaffEventOptions = {
  ref: StaffRef;
  vars?: StaffVars;
  actorUserId?: string;
  /** Stable id of the occurrence (e.g. `${taskId}:submitted:${ts}`). */
  dedupeKey?: string;
  /** Explicit recipients per role, replacing the default audience. */
  to?: Partial<Record<StaffRole, string[]>>;
};

export async function emitStaffEvent(event: StaffEventName, opts: StaffEventOptions): Promise<void> {
  try {
    const ctx = await loadStaffContext(opts.ref);
    const vars = { ...ctx.vars, ...(opts.vars ?? {}) } as StaffVars;
    const roleCache = new Map<StaffRole, string[]>();
    for (const [role, row, audienceRaw] of STAFF_EVENTS[event] as readonly Target[]) {
      const audience: Audience =
        audienceRaw ?? (role === "admin" || role === "superadmin" ? "all" : "owner");
      let userIds = opts.to?.[role];
      if (!userIds) {
        if (audience === "all") {
          if (!roleCache.has(role)) roleCache.set(role, await staffUserIdsWithRole(role));
          userIds = roleCache.get(role)!;
        } else {
          userIds = role === "cs" ? ctx.csUserIds : role === "resource" ? ctx.resourceUserIds : [];
        }
      }
      if (!userIds.length) continue;
      await notifyStaff({
        role,
        row,
        userIds,
        vars,
        ref: ctx.ref,
        actorUserId: opts.actorUserId,
        dedupeKey: opts.dedupeKey ? `${event}:${opts.dedupeKey}` : undefined,
      });
    }
  } catch (err) {
    console.error(`[staff-events] ${event} failed`, err);
  }
}

/** Fire-and-forget form for request handlers. */
export function fireStaffEvent(event: StaffEventName, opts: StaffEventOptions): void {
  void emitStaffEvent(event, opts);
}

/**
 * Client-catalog events that staff also need to see. Hooked into
 * dispatchClientNotification so every existing client trigger feeds the Admin app.
 */
export const CLIENT_EVENT_TO_STAFF: Partial<Record<string, StaffEventName>> = {
  ORGANISATION_CREATED: "ORG_CREATED",
  ORGANISATION_DETAILS_UPDATED: "ORG_UPDATED",
  ORGANISATION_FILE_UPLOADED: "CLIENT_FILE_UPLOADED",
  BRAND_FILE_UPLOADED: "CLIENT_FILE_UPLOADED",
  TEAM_MEMBER_ADDED: "CLIENT_REP_ADDED",
  INVITE_ACCEPTED: "CLIENT_REP_ADDED",
  PLAN_SELECTED: "MEMBERSHIP_ACTIVE",
  PLAN_UPGRADED: "PLAN_UPGRADED",
  PLAN_DOWNGRADED: "PLAN_DOWNGRADED",
  PLAN_EXPIRED: "PLAN_EXPIRED",
  PAYMENT_SUCCESSFUL: "PAYMENT_CONFIRMED",
  RENEWAL_SUCCESSFUL: "PAYMENT_CONFIRMED",
  PAYMENT_FAILED: "PAYMENT_FAILED",
  PAYMENT_DECLINED: "PAYMENT_FAILED",
  RENEWAL_FAILED: "PAYMENT_FAILED",
  INVOICE_READY: "INVOICE_READY",
  REFUND_INITIATED: "REFUND_ISSUED",
  HUMAN_BRIEF_SUBMITTED: "BRIEF_SUBMITTED",
  TASK_SENT_TO_STUDIO: "BRIEF_SUBMITTED",
  CLARIFICATION_SUBMITTED: "CLIENT_UPDATED_BRIEF",
  HYBRID_AI_ROUTES_READY: "ROUTES_READY",
  HYBRID_ROUTE_SELECTED: "ROUTE_SELECTED",
  PROJECT_CREATED_BY_CS: "PROJECT_CREATED",
  DRAFT_OPENED: "CLIENT_VIEWED_DRAFT",
  FEEDBACK_SUBMITTED: "CLIENT_FEEDBACK",
  NEW_REQUIREMENT_SUBMITTED: "CLIENT_NEW_REQUIREMENT",
  FINAL_FILES_READY: "FINAL_FILES_READY",
  HYBRID_FINAL_READY: "FINAL_FILES_READY",
  PROJECT_COMPLETED: "PROJECT_COMPLETED",
};
