/**
 * Admin billing & analytics — aggregates revenue, AI provider costs, and route stats
 * for super-admin / admin dashboards.
 */

import mongoose from "mongoose";
import Invoices from "../../../models/invoices.model";
import Projects from "../../../models/projects.model";
import Requirement from "../../../models/requestProject.model";
import Tasks from "../../../models/tasks.model";
import Organizations from "../../../models/organization.model";
import Users from "../../../models/users.model";
import StripeCustomers from "../../../models/customer.model";
import Subscriptions from "../../../models/subscription.model";
import Teams from "../../../models/team.model";
import { PlansModel } from "../../../models/plan.model";
import { EnterpriseExecution } from "../../infrastructure/durability/mongo/models/enterprise-execution.model";
import { EnterpriseExecutionExtras } from "../../infrastructure/durability/mongo/models/enterprise-execution-extras.model";
import { createModelRegistryPlatform } from "../../model-registry/factories/create-model-registry-platform";
import {
  adminCacheKey,
  readAdminCache,
  writeAdminCache,
} from "./admin-metrics-cache";
import {
  type AdminDemoExclusions,
  isDemoCustomerUserId,
  isDemoOrganizationId,
  isDemoTitle,
  loadAdminDemoExclusions,
} from "./admin-demo-filter";
import {
  type RequestBucket,
  type RequestRow,
  REQUEST_BUCKET_COLOR,
  REQUEST_BUCKET_LABEL,
  loadRequestRows,
  slaCompliance,
} from "./admin-request-metrics";
import {
  type AiCostSource,
  ensureProviderBillingFresh,
  sumLedgerAiCostByMonth,
  sumLedgerAiCostUsd,
} from "./admin-ai-cost-ledger";

export type RouteBucket = "ai" | "hybrid" | "human";

export type RouteVolumePoint = {
  week: string;
  ai: number;
  hybrid: number;
  human: number;
};

export type MonthlyTrendPoint = {
  month: string;
  revenue: number;
  totalCost: number;
  humanCost: number;
  aiCost: number;
};

export type ProviderCostBreakdown = {
  providerId: string;
  /** Reporting currency (INR). */
  amount: number;
  amountUsd: number;
  /** "provider" = the provider's own cost report; "estimated" = metered usage × rate card. */
  source: AiCostSource;
  /** Successful calls only. */
  executions: number;
};

export type OrgBillingRow = {
  organizationId: string;
  customerUserId?: string;
  organizationName?: string;
  revenue: number;
  aiCost: number;
  humanCost: number;
  executions: number;
};

export type AdminBillingSummary = {
  organizationId?: string;
  period: string;
  currency: string;
  revenue: number;
  totalCost: number;
  humanCost: number;
  aiCost: number;
  profit: number;
  profitMargin?: number;
  monthlyTrend: MonthlyTrendPoint[];
  costByProvider: ProviderCostBreakdown[];
  byOrganization: OrgBillingRow[];
  /** AI cost in USD before FX (provider-reported + estimated). */
  aiCostUsd: number;
  /** Portion of aiCostUsd taken from provider cost reports. */
  aiCostProviderReportedUsd: number;
  /** Portion of aiCostUsd that is a metered estimate (no provider cost API / not synced). */
  aiCostEstimatedUsd: number;
  /** INR per 1 USD applied to every USD amount in this payload. */
  usdToInrRate: number;
  liveInternalSpendUsd?: number | null;
  pendingSpendUsd?: number | null;
  projectedSpendUsd?: number | null;
  projectionStatus?: string | null;
  lastUsageUpdateAt?: string | null;
  lastProviderReconciliationAt?: string | null;
  providerDataThrough?: string | null;
};

export type StatusBreakdownItem = {
  label: string;
  value: number;
  color: string;
};

export type AdminAnalyticsSummary = {
  executions: number;
  cost: number;
  revenue?: number;
  totalRequests: number;
  aiConversionRate: number;
  slaCompliance?: number;
  openEscalations: number;
  routeVolumeByPeriod: Record<string, RouteVolumePoint[]>;
  statusBreakdown: StatusBreakdownItem[];
  /** Same as aiRequests (kept for older clients). */
  aiExecutions: number;
  aiRequests: number;
  hybridRequests: number;
  humanRequests: number;
  slaMet: number;
  slaMissed: number;
  /** CS servicing slice: human + hybrid requests only. */
  servicing: RequestCountsSummary;
  liveInternalSpendUsd?: number | null;
  pendingSpendUsd?: number | null;
  projectedSpendUsd?: number | null;
  projectionStatus?: string | null;
  lastUsageUpdateAt?: string | null;
};

export type AdminMetricsFilter = {
  organizationId?: string;
  crossTenant: boolean;
  period?: string;
};

const HUMAN_TASK_COST_INR = Number(
  process.env.ADMIN_HUMAN_TASK_COST_INR ??
    process.env.ADMIN_HUMAN_TASK_COST_USD ??
    4200
);
const HYBRID_TASK_COST_INR = Number(
  process.env.ADMIN_HYBRID_TASK_COST_INR ??
    process.env.ADMIN_HYBRID_TASK_COST_USD ??
    2100
);
/** Admin dashboards report in INR; human costs and Razorpay revenue are already INR. */
const REPORTING_CURRENCY = "INR";
/** Stripe invoices without an explicit currency. */
const DEFAULT_INVOICE_CURRENCY = "USD";
const USD_TO_INR_RATE = (() => {
  const rate = Number(process.env.ADMIN_USD_TO_INR_RATE ?? process.env.USD_TO_INR_RATE ?? 83);
  return Number.isFinite(rate) && rate > 0 ? rate : 83;
})();
const BILLING_TZ_OFFSET_MS =
  Number(process.env.ADMIN_BILLING_TZ_OFFSET_MINUTES ?? 330) * 60_000;

const CAPABILITY_DEFAULT_USD: Record<string, number> = {
  "image.generate": Number(process.env.ADMIN_IMAGE_EXEC_COST_USD ?? 0.04),
  "text.generate": Number(process.env.ADMIN_TEXT_EXEC_COST_USD ?? 0.003),
  "video.generate": Number(process.env.ADMIN_VIDEO_EXEC_COST_USD ?? 0.25),
  "embedding.generate": Number(process.env.ADMIN_EMBED_EXEC_COST_USD ?? 0.0002),
};

const DEFAULT_TEXT_TOKEN_ESTIMATE = Number(process.env.ADMIN_TEXT_TOKEN_ESTIMATE ?? 1200);

let modelRegistryPlatform: ReturnType<typeof createModelRegistryPlatform> | null = null;

const BLENDED_TEXT_USD_PER_1K = Number(process.env.ADMIN_BLENDED_TEXT_USD_PER_1K ?? 0.004);

function toInr(amount: number, sourceCurrency?: string | null): number {
  const currency = (sourceCurrency ?? "USD").toUpperCase();
  if (currency === "INR") return amount;
  if (currency === "USD") return amount * USD_TO_INR_RATE;
  return amount;
}

function usdToInr(amount: number): number {
  return toInr(amount, "USD");
}

function toBillingTz(date: Date): Date {
  return new Date(date.getTime() + BILLING_TZ_OFFSET_MS);
}

function fromBillingTz(date: Date): Date {
  return new Date(date.getTime() - BILLING_TZ_OFFSET_MS);
}

function monthStartBillingTz(date: Date): Date {
  const local = toBillingTz(date);
  const startLocal = new Date(
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1, 0, 0, 0, 0)
  );
  return fromBillingTz(startLocal);
}

function monthStart(date: Date): Date {
  return monthStartBillingTz(date);
}

function monthKeyBillingTz(date: Date): string {
  const local = toBillingTz(date);
  return `${local.getUTCFullYear()}-${String(local.getUTCMonth() + 1).padStart(2, "0")}`;
}

function monthLabelBillingTz(date: Date): string {
  const local = toBillingTz(date);
  return local.toLocaleString("en-US", {
    month: "short",
    year: "2-digit",
    timeZone: "UTC",
  });
}

function monthEnd(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth() + 1, 0, 23, 59, 59, 999);
}

function isoBetween(start: Date, end: Date): { $gte: string; $lte: string } {
  return { $gte: start.toISOString(), $lte: end.toISOString() };
}

function resolvePeriodRange(period?: string): { start: Date; end: Date; label: string } {
  const now = new Date();
  const normalized = (period ?? "mtd").toLowerCase();
  if (normalized === "yearly" || normalized === "year") {
    return {
      start: new Date(now.getFullYear(), 0, 1),
      end: now,
      label: "yearly",
    };
  }
  if (normalized === "quarterly" || normalized === "quarter") {
    const quarterStart = new Date(now.getFullYear(), Math.floor(now.getMonth() / 3) * 3, 1);
    return { start: quarterStart, end: now, label: "quarterly" };
  }
  // MTD default
  return { start: monthStart(now), end: now, label: "mtd" };
}

function finiteCost(value: unknown): number | null {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n < 0) return null;
  return n;
}

function invoiceAmountPaid(inv: {
  amountPaid?: number;
  amountDue?: number;
  currency?: string;
}): number {
  const paid = finiteCost(inv.amountPaid);
  const major =
    paid != null && paid > 0
      ? paid / 100
      : (() => {
          const due = finiteCost(inv.amountDue);
          return due != null && due > 0 ? due / 100 : 0;
        })();
  return toInr(major, inv.currency ?? DEFAULT_INVOICE_CURRENCY);
}

function normalizeRouteMode(value: unknown): RouteBucket {
  const raw = String(value ?? "").toLowerCase();
  if (raw === "hybrid" || raw.includes("hybrid")) return "hybrid";
  if (raw === "human") return "human";
  if (raw === "ai" || raw === "ai_only" || raw === "ai_creative") return "ai";
  return "human";
}

function productModeFromRecord(record: unknown): RouteBucket | null {
  if (!record || typeof record !== "object") return null;
  const obj = record as Record<string, unknown>;
  const raw = obj.productMode ?? obj.creationMode ?? obj.routeMode;
  if (raw == null || String(raw).trim() === "") return null;
  return normalizeRouteMode(raw);
}

function productModeFromExtras(
  extras?: {
    governance?: unknown;
    experience?: unknown;
    diagnostics?: unknown;
    asyncLane?: unknown;
  } | null
): RouteBucket | null {
  if (!extras) return null;
  return (
    productModeFromRecord(extras.governance) ??
    productModeFromRecord(extras.experience) ??
    productModeFromRecord(extras.diagnostics) ??
    productModeFromRecord(extras.asyncLane) ??
    null
  );
}

function projectRoute(project: {
  creationMode?: string;
  origin?: string;
  executionId?: string;
} | null | undefined): RouteBucket {
  if (!project) return "human";
  const modeRaw = project.creationMode;
  if (modeRaw != null && String(modeRaw).trim() !== "") {
    return normalizeRouteMode(modeRaw);
  }
  if (String(project.origin ?? "").toLowerCase() === "ai_creative") return "ai";
  if (String(project.executionId ?? "").trim()) return "ai";
  return "human";
}

function executionRoute(
  exec: {
    executionId?: string;
    providerId?: string;
    capabilityId?: string;
    conversationId?: string;
    artifactIds?: string[];
  },
  extras?: {
    governance?: unknown;
    experience?: unknown;
    diagnostics?: unknown;
    asyncLane?: unknown;
  } | null
): RouteBucket {
  const fromExtras = productModeFromExtras(extras);
  if (fromExtras) return fromExtras;
  if (exec.providerId || exec.capabilityId || exec.conversationId) return "ai";
  if (Array.isArray(exec.artifactIds) && exec.artifactIds.length > 0) return "ai";
  const execId = String(exec.executionId ?? "").trim();
  if (execId.startsWith("direct_routes_")) return "ai";
  return "human";
}

async function resolveOrgFilter(organizationId?: string): Promise<{
  executionOrgIds: string[];
  customerUserIds: string[];
}> {
  if (!organizationId) {
    return { executionOrgIds: [], customerUserIds: [] };
  }

  let org: { _id: unknown; owner?: unknown } | null = null;
  if (mongoose.isValidObjectId(organizationId) && organizationId.length === 24) {
    org = await Organizations.findById(organizationId).select("_id owner").lean();
  }
  if (!org) {
    const needle = organizationId.trim().toLowerCase().replace(/^org-|^usr-/, "");
    if (needle) {
      const orgRows = await Organizations.find({}).select("_id owner").lean();
      org =
        orgRows.find((row) => {
          const orgId = String(row._id);
          const ownerId = String(row.owner ?? "");
          return (
            orgId.toLowerCase() === organizationId.trim().toLowerCase() ||
            ownerId.toLowerCase() === organizationId.trim().toLowerCase() ||
            orgId.toLowerCase().endsWith(needle) ||
            ownerId.toLowerCase().endsWith(needle)
          );
        }) ?? null;
    }
  }

  const canonicalOrgId = org ? String(org._id) : organizationId;
  const ownerId = org?.owner ? String(org.owner) : organizationId;
  const executionOrgIds = [canonicalOrgId, ownerId].filter(Boolean);
  return {
    executionOrgIds: [...new Set(executionOrgIds)],
    customerUserIds: [ownerId],
  };
}

type OrgCanonicalMeta = {
  organizationId: string;
  customerUserId: string;
  organizationName: string;
};

async function loadOrgCanonicalMap(): Promise<{
  canonicalByAnyId: Map<string, string>;
  orgMeta: Map<string, OrgCanonicalMeta>;
}> {
  const canonicalByAnyId = new Map<string, string>();
  const orgMeta = new Map<string, OrgCanonicalMeta>();

  const orgs = await Organizations.find({})
    .select("_id owner companyName")
    .lean();

  for (const org of orgs) {
    const organizationId = String(org._id);
    const customerUserId = String(org.owner);
    canonicalByAnyId.set(organizationId, organizationId);
    canonicalByAnyId.set(customerUserId, organizationId);
    orgMeta.set(organizationId, {
      organizationId,
      customerUserId,
      organizationName: org.companyName ?? "Unknown org",
    });
  }

  const teams = await Teams.find({ invitationStatus: "accepted" })
    .select("Organization userId")
    .lean();
  for (const team of teams) {
    const organizationId = String(team.Organization);
    const userId = String(team.userId);
    canonicalByAnyId.set(userId, organizationId);
  }

  const customers = await Users.find({ role: "customer" }).select("_id").lean();
  for (const customer of customers) {
    const userId = String(customer._id);
    if (!canonicalByAnyId.has(userId)) {
      canonicalByAnyId.set(userId, userId);
      orgMeta.set(userId, {
        organizationId: userId,
        customerUserId: userId,
        organizationName: "Unknown org",
      });
    }
  }

  return { canonicalByAnyId, orgMeta };
}

function canonicalOrgId(
  rawId: string | null | undefined,
  canonicalByAnyId: Map<string, string>
): string {
  const id = String(rawId ?? "").trim();
  if (!id) return "unknown";
  return canonicalByAnyId.get(id) ?? id;
}

function subscriptionAmountInr(plan: {
  razorpayPlanItem?: { item?: { amount?: number; unit_amount?: number; currency?: string } };
} | null): number {
  const item = plan?.razorpayPlanItem?.item;
  const minor = finiteCost(item?.amount) ?? finiteCost(item?.unit_amount) ?? 0;
  if (minor <= 0) return 0;
  return toInr(minor / 100, item?.currency ?? "INR");
}

async function aggregateSubscriptionRevenueByOrg(
  filter: AdminMetricsFilter,
  range: { start: Date; end: Date },
  canonicalByAnyId: Map<string, string>,
  exclusions: AdminDemoExclusions
): Promise<Map<string, number>> {
  void range;
  const byOrg = new Map<string, number>();
  const [subs, plans] = await Promise.all([
    Subscriptions.find({ status: "active" }).lean(),
    PlansModel.find({}).lean(),
  ]);
  const planById = new Map(plans.map((plan) => [plan.plan_id, plan]));

  for (const sub of subs) {
    const userId = String(sub.userId ?? "").trim();
    if (!userId || isDemoCustomerUserId(userId, exclusions)) continue;
    const orgId = canonicalByAnyId.get(userId) ?? userId;

    if (!filter.crossTenant && filter.organizationId) {
      const { executionOrgIds, customerUserIds } = await resolveOrgFilter(filter.organizationId);
      const allowed = new Set([...executionOrgIds, ...customerUserIds]);
      if (!allowed.has(orgId) && !allowed.has(userId)) continue;
    }

    const plan = planById.get(sub.planId);
    const amount = subscriptionAmountInr(plan ?? null);
    if (amount <= 0) continue;
    byOrg.set(orgId, (byOrg.get(orgId) ?? 0) + amount);
  }

  return byOrg;
}

async function loadActiveSubscriptionMrr(exclusions: AdminDemoExclusions): Promise<number> {
  const [subs, plans] = await Promise.all([
    Subscriptions.find({ status: "active" }).lean(),
    PlansModel.find({}).lean(),
  ]);
  const planById = new Map(plans.map((plan) => [plan.plan_id, plan]));
  let total = 0;
  for (const sub of subs) {
    const userId = String(sub.userId ?? "").trim();
    if (!userId || isDemoCustomerUserId(userId, exclusions)) continue;
    const plan = sub.planId ? planById.get(sub.planId) : null;
    total += subscriptionAmountInr(plan ?? null);
  }
  return total;
}

async function aggregateRevenueByOrg(
  filter: AdminMetricsFilter,
  range: { start: Date; end: Date },
  orgMeta: Map<string, OrgCanonicalMeta>,
  canonicalByAnyId: Map<string, string>,
  exclusions: AdminDemoExclusions
): Promise<Map<string, number>> {
  const byOrg = new Map<string, number>();
  const customerIdsByOrg = new Map<string, string[]>();

  const customers = await Users.find({ role: "customer" }).select("email _id").lean();
  const customerById = new Map(customers.map((customer) => [String(customer._id), customer]));
  const emails = customers
    .filter((customer) => !isDemoCustomerUserId(String(customer._id), exclusions))
    .map((customer) => customer.email)
    .filter(Boolean) as string[];

  if (emails.length) {
    const stripeRows = await StripeCustomers.find({ email: { $in: emails } })
      .select("email stripeCustomerId")
      .lean();
    const stripeByEmail = new Map(
      stripeRows
        .filter((row) => row.email && row.stripeCustomerId)
        .map((row) => [row.email!, row.stripeCustomerId])
    );

    for (const meta of orgMeta.values()) {
      if (isDemoOrganizationId(meta.organizationId, exclusions)) continue;
      const customer = customerById.get(meta.customerUserId);
      if (!customer?.email) continue;
      const stripeCustomerId = stripeByEmail.get(customer.email);
      if (!stripeCustomerId) continue;
      const list = customerIdsByOrg.get(meta.organizationId) ?? [];
      list.push(stripeCustomerId);
      customerIdsByOrg.set(meta.organizationId, list);
    }

    const allStripeCustomerIds = [...customerIdsByOrg.values()].flat();
    if (allStripeCustomerIds.length) {
      const stripeToOrg = new Map<string, string>();
      for (const [orgId, stripeIds] of customerIdsByOrg.entries()) {
        for (const stripeId of stripeIds) {
          stripeToOrg.set(stripeId, orgId);
        }
      }

      const invoices = await Invoices.find({
        status: "paid",
        customerId: { $in: allStripeCustomerIds },
      }).lean();

      for (const inv of invoices) {
        const orgId = stripeToOrg.get(inv.customerId);
        if (!orgId) continue;
        const paidAt = inv.paymentDate ? new Date(inv.paymentDate) : null;
        const createdAt = (inv as { createdAt?: Date }).createdAt
          ? new Date((inv as { createdAt?: Date }).createdAt!)
          : null;
        const when = paidAt ?? createdAt;
        if (!when || when < range.start || when > range.end) continue;
        const amount = invoiceAmountPaid(inv);
        if (amount <= 0) continue;
        byOrg.set(orgId, (byOrg.get(orgId) ?? 0) + amount);
      }
    }
  }

  const subscriptionByOrg = await aggregateSubscriptionRevenueByOrg(
    filter,
    range,
    canonicalByAnyId,
    exclusions
  );
  for (const [orgId, amount] of subscriptionByOrg.entries()) {
    byOrg.set(orgId, (byOrg.get(orgId) ?? 0) + amount);
  }

  return byOrg;
}

function isDemoHumanTask(task: HumanTaskRow, exclusions: AdminDemoExclusions): boolean {
  const project =
    task.project && typeof task.project === "object"
      ? (task.project as {
          title?: string;
          userId?: unknown;
          orgId?: unknown;
        })
      : null;
  if (isDemoTitle(project?.title)) return true;
  if (project?.userId && isDemoCustomerUserId(String(project.userId), exclusions)) return true;
  if (project?.orgId && isDemoOrganizationId(String(project.orgId), exclusions)) return true;
  return false;
}

async function aggregateHumanCostByOrg(
  range: { start: Date; end: Date },
  canonicalByAnyId: Map<string, string>,
  exclusions: AdminDemoExclusions
): Promise<Map<string, number>> {
  const byOrg = new Map<string, number>();
  const tasks = (await Tasks.find({
    createdAt: { $gte: range.start, $lte: range.end },
  })
    .populate({
      path: "project",
      select: "creationMode origin executionId userId orgId title",
    })
    .lean()) as HumanTaskRow[];

  for (const task of tasks) {
    if (isDemoHumanTask(task, exclusions)) continue;
    const project =
      task.project && typeof task.project === "object" ? task.project : null;
    const route = projectRoute(project);
    const unitCost =
      route === "hybrid"
        ? HYBRID_TASK_COST_INR
        : route === "human"
          ? HUMAN_TASK_COST_INR
          : 0;
    if (unitCost <= 0) continue;

    const orgKey = canonicalOrgId(
      project?.orgId != null
        ? String(project.orgId)
        : project?.userId != null
          ? String(project.userId)
          : undefined,
      canonicalByAnyId
    );
    if (orgKey === "unknown") continue;
    byOrg.set(orgKey, (byOrg.get(orgKey) ?? 0) + unitCost);
  }

  return byOrg;
}

async function buildByOrganizationRollup(
  range: { start: Date; end: Date },
  _periodExecutions: Awaited<ReturnType<typeof loadExecutions>>
): Promise<OrgBillingRow[]> {
  const exclusions = await loadAdminDemoExclusions();
  const { canonicalByAnyId, orgMeta } = await loadOrgCanonicalMap();
  const [revenueByOrg, humanCostByOrg] = await Promise.all([
    aggregateRevenueByOrg({ crossTenant: true }, range, orgMeta, canonicalByAnyId, exclusions),
    aggregateHumanCostByOrg(range, canonicalByAnyId, exclusions),
  ]);

  const allOrgIds = new Set<string>([
    ...[...orgMeta.entries()]
      .filter(([, meta]) => meta.organizationName !== "Unknown org")
      .map(([orgId]) => orgId),
    ...revenueByOrg.keys(),
    ...humanCostByOrg.keys(),
  ]);

  const ledgerByOrg = await import("./admin-ai-cost-ledger").then((m) =>
    m.sumLedgerAiCostByOrganization({
      start: range.start,
      end: range.end,
      organizationIds: [...allOrgIds],
    })
  );

  const rows: OrgBillingRow[] = [];
  for (const orgId of allOrgIds) {
    if (orgId === "unknown" || isDemoOrganizationId(orgId, exclusions)) continue;
    const meta = orgMeta.get(orgId);
    if (meta && isDemoOrganizationId(meta.organizationId, exclusions)) continue;
    const ai = ledgerByOrg.get(orgId);
    rows.push({
      organizationId: orgId,
      customerUserId: meta?.customerUserId,
      organizationName: meta?.organizationName,
      revenue: revenueByOrg.get(orgId) ?? 0,
      aiCost: usdToInr(ai?.aiCostUsd ?? 0),
      humanCost: humanCostByOrg.get(orgId) ?? 0,
      executions: ai?.executions ?? 0,
    });
  }

  return rows.sort(
    (a, b) =>
      b.revenue - a.revenue ||
      b.aiCost - a.aiCost ||
      (a.organizationName ?? "").localeCompare(b.organizationName ?? "")
  );
}

async function aggregateRevenue(
  filter: AdminMetricsFilter,
  range: { start: Date; end: Date }
): Promise<{ total: number; byMonth: Map<string, number> }> {
  const exclusions = await loadAdminDemoExclusions();
  const invoiceQuery: Record<string, unknown> = { status: "paid" };
  const byMonth = new Map<string, number>();
  let total = 0;

  if (!filter.crossTenant && filter.organizationId) {
    const { customerUserIds } = await resolveOrgFilter(filter.organizationId);
    const customers = await Users.find({
      _id: { $in: customerUserIds },
      role: "customer",
    })
      .select("email")
      .lean();
    const emails = customers.map((c) => c.email).filter(Boolean);
    const stripeRows = await StripeCustomers.find({ email: { $in: emails } })
      .select("stripeCustomerId")
      .lean();
    const customerIds = stripeRows.map((r) => r.stripeCustomerId).filter(Boolean);
    if (!customerIds.length) return { total: 0, byMonth };
    invoiceQuery.customerId = { $in: customerIds };
  }

  // Prefer DB-side date window; still tolerate paymentDate/createdAt variance in JS.
  invoiceQuery.$or = [
    { paymentDate: { $gte: range.start, $lte: range.end } },
    {
      paymentDate: { $exists: false },
      createdAt: { $gte: range.start, $lte: range.end },
    },
    {
      paymentDate: null,
      createdAt: { $gte: range.start, $lte: range.end },
    },
  ];
  const invoices = await Invoices.find(invoiceQuery).lean();
  for (const inv of invoices) {
    const paidAt = inv.paymentDate ? new Date(inv.paymentDate) : null;
    const createdAt = (inv as { createdAt?: Date }).createdAt
      ? new Date((inv as { createdAt?: Date }).createdAt!)
      : null;
    const when = paidAt ?? createdAt;
    if (!when || when < range.start || when > range.end) continue;
    const amount = invoiceAmountPaid(inv);
    if (amount <= 0) continue;
    total += amount;
    const key = monthKeyBillingTz(when);
    byMonth.set(key, (byMonth.get(key) ?? 0) + amount);
  }

  const mrr = await loadActiveSubscriptionMrr(exclusions);
  total += mrr;
  if (mrr > 0) {
    const cursor = monthStart(range.start);
    const end = monthEnd(range.end);
    while (cursor <= end) {
      const key = monthKeyBillingTz(cursor);
      byMonth.set(key, (byMonth.get(key) ?? 0) + mrr);
      cursor.setMonth(cursor.getMonth() + 1, 1);
    }
  }

  return { total, byMonth };
}

async function loadExecutions(filter: AdminMetricsFilter, since?: Date) {
  const cacheKey = adminCacheKey({
    scope: "executions",
    crossTenant: filter.crossTenant,
    organizationId: filter.organizationId ?? "",
    since: since?.toISOString() ?? "all",
    excludeDemo: true,
  });
  const cached = readAdminCache<Awaited<ReturnType<typeof loadExecutionsUncached>>>(cacheKey);
  if (cached) return cached;

  const rows = await loadExecutionsUncached(filter, since);
  return writeAdminCache(cacheKey, rows);
}

async function loadExecutionsUncached(filter: AdminMetricsFilter, since?: Date) {
  const exclusions = await loadAdminDemoExclusions();
  const query: Record<string, unknown> = {};
  if (!filter.crossTenant && filter.organizationId) {
    const { executionOrgIds } = await resolveOrgFilter(filter.organizationId);
    query.organizationId = { $in: executionOrgIds };
  }
  if (since) {
    query.createdAt = isoBetween(since, new Date());
  }
  const rows = await EnterpriseExecution.find(query)
    .select(
      "executionId organizationId status createdAt completedAt cost providerId modelId capabilityId conversationId artifactIds executionMode"
    )
    .lean();
  const executionIds = rows.map((r) => r.executionId);
  const extrasRows = executionIds.length
    ? await EnterpriseExecutionExtras.find({ executionId: { $in: executionIds } })
        .select("executionId organizationId diagnostics cost governance experience asyncLane")
        .lean()
    : [];
  const extrasById = new Map(extrasRows.map((e) => [e.executionId, e]));
  // Every real execution counts — the old "4+ per org per minute = load test"
  // rule dropped normal 3-route fanouts (over half of all executions).
  return rows
    .filter((exec) => !isDemoOrganizationId(exec.organizationId, exclusions))
    .map((exec) => ({
      exec,
      extras: extrasById.get(exec.executionId) ?? null,
    }));
}

function bucketHumanCostByMonth(
  tasks: HumanTaskRow[],
  since: Date
): Map<string, number> {
  const byMonth = new Map<string, number>();
  for (const task of tasks) {
    const createdAt = task.createdAt ? new Date(task.createdAt) : null;
    if (!createdAt || Number.isNaN(createdAt.getTime()) || createdAt < since) continue;
    const project =
      task.project && typeof task.project === "object" ? task.project : null;
    const route = projectRoute(project);
    const unitCost =
      route === "hybrid"
        ? HYBRID_TASK_COST_INR
        : route === "human"
          ? HUMAN_TASK_COST_INR
          : 0;
    if (unitCost <= 0) continue;
    const key = monthKeyBillingTz(createdAt);
    byMonth.set(key, (byMonth.get(key) ?? 0) + unitCost);
  }
  return byMonth;
}

function humanCostInRange(
  tasks: HumanTaskRow[],
  range: { start: Date; end: Date }
): number {
  let total = 0;
  for (const task of tasks) {
    const createdAt = task.createdAt ? new Date(task.createdAt) : null;
    if (!createdAt || Number.isNaN(createdAt.getTime())) continue;
    if (createdAt < range.start || createdAt > range.end) continue;
    const project =
      task.project && typeof task.project === "object" ? task.project : null;
    const route = projectRoute(project);
    if (route === "hybrid") total += HYBRID_TASK_COST_INR;
    else if (route === "human") total += HUMAN_TASK_COST_INR;
  }
  return total;
}

type HumanTaskRow = {
  _id: unknown;
  status?: string;
  createdAt?: Date;
  project?: {
    title?: string;
    creationMode?: string;
    origin?: string;
    executionId?: string;
    userId?: unknown;
    orgId?: unknown;
  };
};

async function loadHumanTaskCosts(
  filter: AdminMetricsFilter,
  range: { start: Date; end: Date }
): Promise<{ humanCost: number; hybridCount: number; humanCount: number; tasks: HumanTaskRow[] }> {
  const exclusions = await loadAdminDemoExclusions();
  const taskQuery: Record<string, unknown> = {
    createdAt: { $gte: range.start, $lte: range.end },
  };

  if (!filter.crossTenant && filter.organizationId) {
    const { customerUserIds } = await resolveOrgFilter(filter.organizationId);
    const projects = await Projects.find({ userId: { $in: customerUserIds } })
      .select("_id")
      .lean();
    const projectIds = projects.map((p) => p._id);
    if (!projectIds.length) {
      return { humanCost: 0, hybridCount: 0, humanCount: 0, tasks: [] };
    }
    taskQuery.project = { $in: projectIds };
  }

  const tasks = (await Tasks.find(taskQuery)
    .populate({
      path: "project",
      select: "creationMode origin executionId userId orgId title",
    })
    .lean()) as HumanTaskRow[];

  let humanCost = 0;
  let hybridCount = 0;
  let humanCount = 0;
  const billableTasks: HumanTaskRow[] = [];

  for (const task of tasks) {
    if (isDemoHumanTask(task, exclusions)) continue;
    billableTasks.push(task);
    const project =
      task.project && typeof task.project === "object"
        ? task.project
        : null;
    const route = projectRoute(project);
    if (route === "hybrid") {
      hybridCount += 1;
      humanCost += HYBRID_TASK_COST_INR;
    } else if (route === "human") {
      humanCount += 1;
      humanCost += HUMAN_TASK_COST_INR;
    }
  }

  return { humanCost, hybridCount, humanCount, tasks: billableTasks };
}

type RouteVolumeEvent = { at: Date; route: RouteBucket };

function buildRouteVolume(
  events: RouteVolumeEvent[],
  periodKey: string
): RouteVolumePoint[] {
  const now = new Date();
  const dayMs = 86_400_000;

  const bump = (bucket: RouteVolumePoint, route: RouteBucket) => {
    bucket[route] += 1;
  };

  if (periodKey === "Yearly") {
    const currentYear = now.getFullYear();
    const labels = [currentYear - 3, currentYear - 2, currentYear - 1, currentYear].map(String);
    return labels.map((year) => {
      const bucket: RouteVolumePoint = { week: year, ai: 0, hybrid: 0, human: 0 };
      for (const event of events) {
        if (String(event.at.getFullYear()) !== year) continue;
        bump(bucket, event.route);
      }
      return bucket;
    });
  }

  if (periodKey === "6 Months") {
    return Array.from({ length: 6 }, (_, index) => {
      const date = new Date(now.getFullYear(), now.getMonth() - (5 - index), 1);
      const month = date.getMonth();
      const year = date.getFullYear();
      const bucket: RouteVolumePoint = {
        week: date.toLocaleString("en-US", { month: "short" }),
        ai: 0,
        hybrid: 0,
        human: 0,
      };
      for (const event of events) {
        if (event.at.getMonth() !== month || event.at.getFullYear() !== year) continue;
        bump(bucket, event.route);
      }
      return bucket;
    });
  }

  if (periodKey === "Quarterly") {
    return ["Q1", "Q2", "Q3", "Q4"].map((week, quarterIndex) => {
      const bucket: RouteVolumePoint = { week, ai: 0, hybrid: 0, human: 0 };
      for (const event of events) {
        if (Math.floor(event.at.getMonth() / 3) !== quarterIndex) continue;
        if (event.at.getFullYear() !== now.getFullYear()) continue;
        bump(bucket, event.route);
      }
      return bucket;
    });
  }

  // Monthly — 4 week buckets
  const startOfMonth = monthStart(now);
  return ["Week 1", "Week 2", "Week 3", "Week 4"].map((week, weekIndex) => {
    const bucket: RouteVolumePoint = { week, ai: 0, hybrid: 0, human: 0 };
    const start = startOfMonth.getTime() + weekIndex * 7 * dayMs;
    // Week 4 runs to month end so days 29–31 are counted.
    const end =
      weekIndex === 3
        ? new Date(startOfMonth.getFullYear(), startOfMonth.getMonth() + 1, 1).getTime()
        : start + 7 * dayMs;
    for (const event of events) {
      const ts = event.at.getTime();
      if (ts < start || ts >= end) continue;
      bump(bucket, event.route);
    }
    return bucket;
  });
}

function buildMonthlyTrend(
  revenueByMonth: Map<string, number>,
  aiCostByMonth: Map<string, number>,
  humanCostByMonth: Map<string, number>,
  months: number
): MonthlyTrendPoint[] {
  const now = new Date();
  const points: MonthlyTrendPoint[] = [];
  for (let i = months - 1; i >= 0; i -= 1) {
    const d = monthStartBillingTz(new Date(now.getFullYear(), now.getMonth() - i, 1));
    const key = monthKeyBillingTz(d);
    const label = monthLabelBillingTz(d);
    const aiCost = aiCostByMonth.get(key) ?? 0;
    const humanCost = humanCostByMonth.get(key) ?? 0;
    const revenue = revenueByMonth.get(key) ?? 0;
    const totalCost = aiCost + humanCost;
    points.push({ month: label, revenue, totalCost, humanCost, aiCost });
  }
  return points;
}

export async function buildAdminBillingSummary(
  filter: AdminMetricsFilter
): Promise<AdminBillingSummary> {
  const cacheKey = adminCacheKey({
    scope: "billing",
    crossTenant: filter.crossTenant,
    organizationId: filter.organizationId ?? "",
    period: filter.period ?? "mtd",
    excludeDemo: true,
  });
  const cached = readAdminCache<AdminBillingSummary>(cacheKey);
  if (cached) return cached;

  const range = resolvePeriodRange(filter.period);
  const now = new Date();
  const yearStart = new Date(now.getFullYear(), 0, 1);
  const trendStart = monthStart(new Date(now.getFullYear(), now.getMonth() - 5, 1));

  if (filter.crossTenant) {
    await ensureProviderBillingFresh().catch(() => undefined);
  }

  const [periodExecutions, yearExecutions, revenueResult, trendRevenueMap, yearTasksResult, ledger] =
    await Promise.all([
      loadExecutions(filter, range.start),
      loadExecutions(filter, yearStart),
      aggregateRevenue(filter, range),
      aggregateRevenue(filter, { start: trendStart, end: now }),
      loadHumanTaskCosts(filter, { start: yearStart, end: now }),
      sumLedgerAiCostUsd({
        period: filter.period,
        organizationId: filter.crossTenant ? undefined : filter.organizationId,
        start: range.start,
        end: range.end,
      }),
    ]);

  const aiCost = usdToInr(ledger.aiCostUsd);
  const byProvider = ledger.byProvider;
  const humanCost = humanCostInRange(yearTasksResult.tasks, range);
  const totalCost = aiCost + humanCost;
  const revenue = revenueResult.total;
  const profit = revenue - totalCost;

  const aiCostUsdByMonth = await sumLedgerAiCostByMonth({
    start: trendStart,
    end: now,
    organizationId: filter.crossTenant ? undefined : filter.organizationId,
  });
  const aiCostByMonth = new Map(
    [...aiCostUsdByMonth.entries()].map(([key, usd]) => [key, usdToInr(usd)])
  );

  const humanCostByMonth = bucketHumanCostByMonth(yearTasksResult.tasks, trendStart);

  const monthlyTrend = buildMonthlyTrend(
    trendRevenueMap.byMonth,
    aiCostByMonth,
    humanCostByMonth,
    6
  );

  const byOrganization: OrgBillingRow[] = filter.crossTenant
    ? await buildByOrganizationRollup(range, periodExecutions)
    : [];

  return writeAdminCache(cacheKey, {
    organizationId: filter.organizationId,
    period: range.label,
    currency: REPORTING_CURRENCY,
    revenue,
    totalCost,
    humanCost,
    aiCost,
    profit,
    profitMargin: revenue > 0 ? profit / revenue : undefined,
    monthlyTrend,
    costByProvider: [...byProvider.entries()]
      .map(([providerId, stats]) => ({
        providerId,
        amount: usdToInr(stats.amount),
        amountUsd: stats.amount,
        source: stats.source,
        executions: stats.count,
      }))
      .sort((a, b) => b.amount - a.amount),
    byOrganization,
    aiCostUsd: ledger.aiCostUsd,
    aiCostProviderReportedUsd: ledger.providerReportedUsd,
    aiCostEstimatedUsd: ledger.estimatedUsd,
    usdToInrRate: USD_TO_INR_RATE,
    liveInternalSpendUsd: Number(ledger.overview.liveInternalSpendUsd ?? 0),
    pendingSpendUsd: ledger.overview.pendingSpendUsd
      ? Number(ledger.overview.pendingSpendUsd)
      : null,
    projectedSpendUsd: ledger.overview.projectedSpendUsd
      ? Number(ledger.overview.projectedSpendUsd)
      : null,
    projectionStatus: ledger.overview.projectionStatus,
    lastUsageUpdateAt: ledger.overview.lastUsageUpdateAt,
    lastProviderReconciliationAt: ledger.overview.lastProviderReconciliationAt,
    providerDataThrough: ledger.overview.providerDataThrough,
  });
}

/** Request counts for one slice of rows (all requests, or CS human+hybrid). */
export type RequestCountsSummary = {
  totalRequests: number;
  aiRequests: number;
  hybridRequests: number;
  humanRequests: number;
  statusBreakdown: StatusBreakdownItem[];
  slaCompliance?: number;
  slaMet: number;
  slaMissed: number;
  routeVolumeByPeriod: Record<string, RouteVolumePoint[]>;
};

function summarizeRequestRows(rows: RequestRow[], now: Date): RequestCountsSummary {
  const counts: Record<RequestBucket, number> = {
    completed: 0,
    in_progress: 0,
    pending_review: 0,
    with_client: 0,
    escalated: 0,
  };
  let ai = 0;
  let hybrid = 0;
  let human = 0;
  const events: RouteVolumeEvent[] = [];
  for (const row of rows) {
    counts[row.bucket] += 1;
    if (row.route === "ai") ai += 1;
    else if (row.route === "hybrid") hybrid += 1;
    else human += 1;
    if (row.createdAt) events.push({ at: row.createdAt, route: row.route });
  }
  const order: RequestBucket[] = [
    "completed",
    "in_progress",
    "pending_review",
    "with_client",
    "escalated",
  ];
  const sla = slaCompliance(rows, now);
  return {
    totalRequests: rows.length,
    aiRequests: ai,
    hybridRequests: hybrid,
    humanRequests: human,
    statusBreakdown: order.map((bucket) => ({
      label: REQUEST_BUCKET_LABEL[bucket],
      value: counts[bucket],
      color: REQUEST_BUCKET_COLOR[bucket],
    })),
    slaCompliance: sla.rate,
    slaMet: sla.met,
    slaMissed: sla.missed,
    routeVolumeByPeriod: {
      Monthly: buildRouteVolume(events, "Monthly"),
      Quarterly: buildRouteVolume(events, "Quarterly"),
      "6 Months": buildRouteVolume(events, "6 Months"),
      Yearly: buildRouteVolume(events, "Yearly"),
    },
  };
}

/**
 * Dashboard request metrics. A request = a client project (AI session + studio
 * follow-up merged into one Hybrid request) — see admin-request-metrics.ts.
 * No `period` → all requests to date; with a period → requests created in it.
 */
export async function buildAdminAnalyticsSummary(
  filter: AdminMetricsFilter,
  openEscalations: number
): Promise<AdminAnalyticsSummary> {
  const cacheKey = adminCacheKey({
    scope: "analytics",
    // bump when request/status classification rules change
    v: 3,
    crossTenant: filter.crossTenant,
    organizationId: filter.organizationId ?? "",
    period: filter.period ?? "all",
    openEscalations,
  });
  const cached = readAdminCache<AdminAnalyticsSummary>(cacheKey);
  if (cached) return cached;

  const now = new Date();
  const range = resolvePeriodRange(filter.period);
  const yearStart = new Date(now.getFullYear(), 0, 1);
  const [allRows, revenueResult, ledger, executions] = await Promise.all([
    loadRequestRows(filter),
    aggregateRevenue(filter, range),
    sumLedgerAiCostUsd({
      period: filter.period,
      organizationId: filter.crossTenant ? undefined : filter.organizationId,
      start: range.start,
      end: range.end,
    }),
    loadExecutions(filter, yearStart),
  ]);

  const rows = filter.period
    ? allRows.filter(
        (row) => row.createdAt && row.createdAt >= range.start && row.createdAt <= range.end
      )
    : allRows;
  const all = summarizeRequestRows(rows, now);
  // Volume chart always spans its own windows (weeks / quarters / years).
  const allVolume = summarizeRequestRows(allRows, now).routeVolumeByPeriod;
  const servicingRows = allRows.filter((row) => row.route !== "ai");
  const servicingInPeriod = filter.period
    ? servicingRows.filter(
        (row) => row.createdAt && row.createdAt >= range.start && row.createdAt <= range.end
      )
    : servicingRows;
  const servicing = summarizeRequestRows(servicingInPeriod, now);
  servicing.routeVolumeByPeriod = summarizeRequestRows(servicingRows, now).routeVolumeByPeriod;

  const aiCost = usdToInr(ledger.aiCostUsd);

  return writeAdminCache(cacheKey, {
    // Generation calls this year (one per step / route / refine) — not requests.
    executions: executions.length,
    cost: aiCost,
    revenue: revenueResult.total,
    totalRequests: all.totalRequests,
    aiConversionRate:
      all.totalRequests > 0 ? (all.aiRequests + all.hybridRequests) / all.totalRequests : 0,
    slaCompliance: all.slaCompliance,
    slaMet: all.slaMet,
    slaMissed: all.slaMissed,
    openEscalations,
    routeVolumeByPeriod: allVolume,
    statusBreakdown: all.statusBreakdown,
    aiExecutions: all.aiRequests,
    aiRequests: all.aiRequests,
    hybridRequests: all.hybridRequests,
    humanRequests: all.humanRequests,
    servicing,
    liveInternalSpendUsd: Number(ledger.overview.liveInternalSpendUsd ?? 0),
    pendingSpendUsd: ledger.overview.pendingSpendUsd
      ? Number(ledger.overview.pendingSpendUsd)
      : null,
    projectedSpendUsd: ledger.overview.projectedSpendUsd
      ? Number(ledger.overview.projectedSpendUsd)
      : null,
    projectionStatus: ledger.overview.projectionStatus,
    lastUsageUpdateAt: ledger.overview.lastUsageUpdateAt,
  });
}

export function resolveAdminCrossTenant(roles: readonly string[]): boolean {
  return roles.includes("admin") || roles.includes("owner");
}

export function resolveAdminMetricsFilter(input: {
  roles: readonly string[];
  tenantOrganizationId?: string;
  queryOrganizationId?: string;
  period?: string;
}): AdminMetricsFilter {
  const crossTenant = resolveAdminCrossTenant(input.roles);
  const organizationId = crossTenant
    ? input.queryOrganizationId || undefined
    : input.tenantOrganizationId || input.queryOrganizationId;
  return {
    crossTenant: crossTenant && !input.queryOrganizationId,
    organizationId,
    period: input.period,
  };
}
