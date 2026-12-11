/**
 * One-time backfill: set priority of open tasks from their deadline
 * (critical ≤ 24 h / overdue, high ≤ 3 days, otherwise medium = "Normal").
 * A task already at "high" whose deadline would give a lower priority was
 * raised by hand (escalation / client revision): it is kept and marked
 * priorityManual so the deadline rule leaves it alone.
 *
 * Dry run: TS_NODE_TRANSPILE_ONLY=true npx ts-node ./scripts/backfill-task-priority.ts
 * Apply:   TS_NODE_TRANSPILE_ONLY=true npx ts-node ./scripts/backfill-task-priority.ts --execute
 */

import { config as loadEnv } from "../src/config/dot.env";
loadEnv();

import mongoose from "mongoose";
import Tasks from "../src/models/tasks.model";
import {
  ACTIVE_TASK_STATUSES,
  priorityFromDeadline,
  priorityRank,
} from "../src/utils/task-priority";

async function main() {
  const uri = process.env.DB_URI;
  if (!uri) {
    console.error("DB_URI is required");
    process.exit(1);
  }
  const execute = process.argv.includes("--execute");
  await mongoose.connect(uri);

  const now = new Date();
  const tasks = await Tasks.find({
    status: { $in: ACTIVE_TASK_STATUSES },
    priorityManual: { $ne: true },
  })
    .select("_id title priority deadline")
    .lean();

  const counts: Record<string, number> = {};
  let keptManual = 0;
  let unchanged = 0;
  for (const task of tasks) {
    const computed = priorityFromDeadline(task.deadline as unknown as Date, now);
    if (!computed) continue;
    const current = String(task.priority ?? "");
    const keep = current === "high" && priorityRank(computed) < priorityRank("high");
    if (keep) {
      keptManual += 1;
      if (execute) await Tasks.updateOne({ _id: task._id }, { $set: { priorityManual: true } });
      continue;
    }
    if (computed === current) {
      unchanged += 1;
      continue;
    }
    counts[`${current || "(none)"} → ${computed}`] = (counts[`${current || "(none)"} → ${computed}`] ?? 0) + 1;
    if (execute) {
      await Tasks.updateOne(
        { _id: task._id },
        { $set: { priority: computed, priorityManual: false } }
      );
    }
  }

  console.log(`Open tasks: ${tasks.length}${execute ? "" : " (dry run)"}`);
  console.log(`Unchanged: ${unchanged}; kept hand-set high: ${keptManual}`);
  for (const [k, v] of Object.entries(counts)) console.log(`  ${k}: ${v}`);
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
