import mongoose, { Schema } from "mongoose";

/**
 * A staff escalation raised from the Admin app (CS Job Tracker, Resource Task
 * Workspace, Admin QC). One record per Escalate action — this collection is the
 * single source for every escalation count on the dashboards.
 */
export type EscalationStatus = "open" | "in_progress" | "resolved";
export type EscalationRaisedByRole = "cs" | "resource" | "admin";

export interface IEscalation {
  _id: mongoose.Types.ObjectId;
  task?: mongoose.Types.ObjectId;
  project?: mongoose.Types.ObjectId;
  /** Client organization (Organizations._id) when known. */
  orgId?: mongoose.Types.ObjectId;
  /** Client owner user id (Projects.userId). */
  customerUserId?: mongoose.Types.ObjectId;
  raisedBy?: mongoose.Types.ObjectId;
  raisedByName?: string;
  raisedByRole: EscalationRaisedByRole;
  note: string;
  attachments: Array<{ name: string; kind: string; mimeType?: string; url?: string }>;
  status: EscalationStatus;
  assignedTo?: mongoose.Types.ObjectId;
  resolvedAt?: Date;
  resolvedBy?: mongoose.Types.ObjectId;
  /** "manual" (Resolve button) or "task_approved" (task reached approved/completed). */
  resolvedReason?: string;
  createdAt: Date;
  updatedAt: Date;
}

const EscalationSchema = new Schema<IEscalation>(
  {
    task: { type: Schema.Types.ObjectId, ref: "Tasks", index: true },
    project: { type: Schema.Types.ObjectId, ref: "Projects", index: true },
    orgId: { type: Schema.Types.ObjectId, ref: "Organizations", index: true },
    customerUserId: { type: Schema.Types.ObjectId, ref: "Users" },
    raisedBy: { type: Schema.Types.ObjectId, ref: "Users" },
    raisedByName: { type: String, default: "" },
    raisedByRole: {
      type: String,
      required: true,
      enum: ["cs", "resource", "admin"],
    },
    note: { type: String, default: "" },
    attachments: {
      type: [
        {
          _id: false,
          name: String,
          kind: String,
          mimeType: String,
          url: String,
        },
      ],
      default: [],
    },
    status: {
      type: String,
      default: "open",
      enum: ["open", "in_progress", "resolved"],
      index: true,
    },
    assignedTo: { type: Schema.Types.ObjectId, ref: "Staff" },
    resolvedAt: { type: Date },
    resolvedBy: { type: Schema.Types.ObjectId, ref: "Users" },
    resolvedReason: { type: String },
  },
  { collection: "escalations", timestamps: true }
);

EscalationSchema.index({ status: 1, createdAt: -1 });

const Escalations = mongoose.model<IEscalation>("Escalations", EscalationSchema);
export default Escalations;

/** Open = raised and not yet resolved (open or in_progress). */
export const OPEN_ESCALATION_STATUSES: EscalationStatus[] = ["open", "in_progress"];

/**
 * Close every open escalation on a task once its work is approved/completed.
 * Never throws — escalation bookkeeping must not block a task update.
 */
export async function resolveEscalationsForTask(
  taskId: string | mongoose.Types.ObjectId,
  reason = "task_approved"
): Promise<void> {
  try {
    await Escalations.updateMany(
      { task: taskId, status: { $in: OPEN_ESCALATION_STATUSES } },
      { $set: { status: "resolved", resolvedAt: new Date(), resolvedReason: reason } }
    );
  } catch {
    /* non-fatal */
  }
}
