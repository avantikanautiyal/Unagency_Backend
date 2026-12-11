/**
 * Task priority from its completion date (deadline).
 *   critical — overdue or due within 24 hours
 *   high     — due within 3 days
 *   medium   — due later ("Normal" in the UI)
 * A priority set by hand (priorityManual) is never replaced by this rule
 * until CS picks a new deadline.
 */
export type TaskPriority = "low" | "medium" | "high" | "critical";

export const HOUR_MS = 60 * 60 * 1000;
export const CRITICAL_WITHIN_MS = 24 * HOUR_MS;
export const HIGH_WITHIN_MS = 3 * 24 * HOUR_MS;

/** Statuses where the designer still owes work, so priority still matters. */
export const ACTIVE_TASK_STATUSES = ["todo", "progress", "feedback", "revision"];

const RANK: Record<TaskPriority, number> = { low: 0, medium: 1, high: 2, critical: 3 };

export function priorityFromDeadline(
  deadline: Date | string | number | null | undefined,
  now: Date = new Date()
): TaskPriority | null {
  if (deadline === null || deadline === undefined || deadline === "") return null;
  const due = new Date(deadline as string).getTime();
  if (!Number.isFinite(due)) return null;
  const left = due - now.getTime();
  if (left <= CRITICAL_WITHIN_MS) return "critical";
  if (left <= HIGH_WITHIN_MS) return "high";
  return "medium";
}

export function priorityRank(priority: string | null | undefined): number {
  return RANK[(priority ?? "").toLowerCase() as TaskPriority] ?? 0;
}

/** Accepts UI labels too: "Critical", "High", "Normal" → schema values. */
export function normalizeTaskPriority(value: unknown): TaskPriority | null {
  if (typeof value !== "string") return null;
  const v = value.trim().toLowerCase();
  if (v === "critical" || v === "high" || v === "medium" || v === "low") return v;
  if (v === "normal") return "medium";
  return null;
}
