/**
 * Read-only check: prints the Admin dashboard request metrics next to raw
 * database counts, so any drift between the two is visible.
 *
 *   TS_NODE_TRANSPILE_ONLY=true npx ts-node scripts/check-admin-dashboard-counts.ts
 *
 * Writes nothing.
 */
import { config } from "../src/config/dot.env";
config();

import mongoose from "mongoose";
import Projects from "../src/models/projects.model";
import Tasks from "../src/models/tasks.model";
import Escalations from "../src/models/escalations.model";
import {
  REQUEST_BUCKET_LABEL,
  countOpenEscalations,
  loadRequestRows,
  slaCompliance,
  type RequestBucket,
} from "../src/platform/api/services/admin-request-metrics";

async function main() {
  const uri = process.env.DB_URI;
  if (!uri) throw new Error("DB_URI is not set");
  await mongoose.connect(uri);
  console.log(`DB host: ${mongoose.connection.host} / ${mongoose.connection.db?.databaseName}\n`);

  const rows = await loadRequestRows({ crossTenant: true });
  const buckets = new Map<RequestBucket, number>();
  const routes = new Map<string, number>();
  for (const row of rows) {
    buckets.set(row.bucket, (buckets.get(row.bucket) ?? 0) + 1);
    routes.set(row.route, (routes.get(row.route) ?? 0) + 1);
  }
  const sla = slaCompliance(rows);
  const merged = rows.filter((row) => row.projectIds.length > 1).length;

  console.log("Dashboard (new rules)");
  console.log(`  Total Requests          ${rows.length}`);
  for (const [bucket, label] of Object.entries(REQUEST_BUCKET_LABEL)) {
    console.log(`    ${label.padEnd(20)}  ${buckets.get(bucket as RequestBucket) ?? 0}`);
  }
  console.log(`  Route  AI ${routes.get("ai") ?? 0} · Hybrid ${routes.get("hybrid") ?? 0} · Human ${routes.get("human") ?? 0}`);
  console.log(
    `  SLA                     ${sla.rate == null ? "—" : `${Math.round(sla.rate * 100)}%`} (${sla.met} on time, ${sla.missed} late)`
  );
  console.log(`  Open Escalations        ${await countOpenEscalations({ crossTenant: true })}`);

  console.log("\nRaw database");
  console.log(`  projects (all)          ${await Projects.countDocuments({})}`);
  console.log(`  AI+studio pairs merged  ${merged}  (each pair = 1 request)`);
  console.log(`  tasks (all)             ${await Tasks.countDocuments({})}`);
  console.log(`  escalations (all)       ${await Escalations.countDocuments({})}`);
  const byStatus = await Projects.aggregate<{ _id: string; n: number }>([
    { $group: { _id: "$status", n: { $sum: 1 } } },
  ]);
  console.log(`  project statuses        ${byStatus.map((r) => `${r._id}:${r.n}`).join("  ")}`);

  await mongoose.disconnect();
}

main().catch(async (error) => {
  console.error(error);
  await mongoose.disconnect().catch(() => undefined);
  process.exit(1);
});
