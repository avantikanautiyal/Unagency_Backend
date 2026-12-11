import Tasks from "../../models/tasks.model";
import {
  ACTIVE_TASK_STATUSES,
  CRITICAL_WITHIN_MS,
  HIGH_WITHIN_MS,
} from "../../utils/task-priority";

/**
 * Hourly: raise priority of open, deadline-driven tasks as their deadline
 * nears. Only ever raises (critical stays critical); hand-set priorities are
 * left alone. Returns how many tasks moved to each level.
 */
export async function escalateTaskPrioritiesByDeadline(now: Date = new Date()) {
  const base = {
    status: { $in: ACTIVE_TASK_STATUSES },
    priorityManual: { $ne: true },
  };
  const critical = await Tasks.updateMany(
    {
      ...base,
      deadline: { $lte: new Date(now.getTime() + CRITICAL_WITHIN_MS) },
      priority: { $ne: "critical" },
    },
    { $set: { priority: "critical" } }
  );
  const high = await Tasks.updateMany(
    {
      ...base,
      deadline: { $lte: new Date(now.getTime() + HIGH_WITHIN_MS) },
      priority: { $in: ["low", "medium"] },
    },
    { $set: { priority: "high" } }
  );
  return { critical: critical.modifiedCount, high: high.modifiedCount };
}
