/**
 * Admin organization directory — one row per registered organization with
 * accurate owner, membership, activity, and billing fields.
 */

import mongoose from "mongoose";
import Organizations from "../../../models/organization.model";
import Users from "../../../models/users.model";
import Staff from "../../../models/staff.model";
import Projects from "../../../models/projects.model";
import Requirement from "../../../models/requestProject.model";
import Subscriptions from "../../../models/subscription.model";
import Teams from "../../../models/team.model";
import Tasks from "../../../models/tasks.model";
import Brands from "../../../models/brand.model";
import Categories from "../../../models/categories.model";
import MediaFile from "../../../models/mediaFile.model";
import { PlansModel } from "../../../models/plan.model";
import { BRAND_ASSET_FOLDERS } from "../../../services/product-asset-service";
import type { OrgBillingRow } from "./admin-billing-analytics-service";
import { resolveProjectAiProvidersBatch } from "./admin-execution-providers-service";
import {
  type RequestProject,
  REQUEST_BUCKET_LABEL,
  buildRowsForProjectGroups,
  buildRowsForProjects,
  collabScopeKey,
  isAiSessionProject,
  pairStudioWithAiSessions,
} from "./admin-request-metrics";
import {
  isDemoCustomerUserId,
  isDemoOrgName,
  isDemoOrganizationId,
  isDemoTitle,
  loadAdminDemoExclusions,
} from "./admin-demo-filter";

/**
 * Brand kit uploads only (logos / cover / guidelines / …) — excludes
 * AI/execution-generated creatives saved into the vault.
 */
function brandUploadFileCountFilter(organizationId: mongoose.Types.ObjectId) {
  return {
    organizationId,
    status: { $ne: "deleted" },
    lifecycle: { $nin: ["temporary", "deleted"] },
    brandId: { $exists: true, $ne: null },
    // Only files the client uploaded: generated work saved to the vault is
    // tagged output:/display:/label: (creatives) or page-document (PDF exports).
    tags: { $nin: ["page-document", /^(output|display|label):/] },
    $and: [
      {
        $or: [
          { executionId: { $exists: false } },
          { executionId: null },
          { executionId: "" },
        ],
      },
      {
        $or: [
          { folder: { $in: [...BRAND_ASSET_FOLDERS] } },
          { folder: { $in: ["", null] } },
          { folder: { $exists: false } },
        ],
      },
    ],
  };
}

export type AdminOrganizationRow = {
  organizationId: string;
  customerUserId: string;
  companyName: string;
  industry: string;
  contactPerson: string;
  contactEmail: string;
  ownerName: string;
  managerName: string;
  memberSince: string;
  /** Open requests (not completed): projects + CS briefs with no project yet. */
  activeReq: number;
  /** activeReq without AI-only requests — what the CS views show. */
  activeServicingReq?: number;
  membership: string;
  revenueMtd: number;
  aiCostMtd: number;
  humanCostMtd: number;
  memberCount: number;
};

function isActiveStatus(status?: string): boolean {
  const value = (status ?? "").toLowerCase();
  if (!value) return true;
  return !(
    value.includes("complete") ||
    value.includes("closed") ||
    value.includes("delivered") ||
    value.includes("approved") ||
    value.includes("cancel")
  );
}

/** Plans are only Monthly or Yearly; no active subscription → "No plan". */
function mapPlanBillingPeriod(
  plan?: {
    billingPeriod?: string | null;
    planCode?: string | null;
    occurance?: string | null;
  } | null
): string {
  if (!plan) return "No plan";
  const period = String(plan.billingPeriod ?? "").toLowerCase();
  const code = String(plan.planCode ?? "").toUpperCase();
  const occurrence = String(plan.occurance ?? "").toLowerCase();
  if (period === "annual" || code.endsWith("_ANNUAL") || occurrence === "yearly" || occurrence === "annual") {
    return "Yearly";
  }
  return "Monthly";
}

export async function buildAdminOrganizationsList(input: {
  roles: readonly string[];
  billingByOrganization?: readonly OrgBillingRow[];
}): Promise<AdminOrganizationRow[]> {
  void input.roles;
  const billingByOrg = new Map(
    (input.billingByOrganization ?? []).map((row) => [row.organizationId, row])
  );

  const [orgs, teamRows, plans, activeSubs] = await Promise.all([
    Organizations.find({}).lean(),
    Teams.find({ invitationStatus: "accepted" }).select("Organization userId").lean(),
    PlansModel.find({}).lean(),
    Subscriptions.find({ status: "active" }).lean(),
  ]);

  if (!orgs.length) return [];

  const exclusions = await loadAdminDemoExclusions();
  const liveOrgs = orgs.filter(
    (org) =>
      !isDemoOrgName(org.companyName) &&
      !isDemoOrganizationId(String(org._id), exclusions) &&
      !isDemoCustomerUserId(String(org.owner), exclusions)
  );
  if (!liveOrgs.length) return [];

  const planById = new Map(plans.map((plan) => [plan.plan_id, plan]));
  const subByUserId = new Map(activeSubs.map((sub) => [String(sub.userId), sub]));
  const membersByOrg = new Map<string, number>();
  for (const team of teamRows) {
    const orgId = String(team.Organization);
    membersByOrg.set(orgId, (membersByOrg.get(orgId) ?? 0) + 1);
  }

  const ownerIds = liveOrgs.map((org) => org.owner).filter(Boolean);
  const orgIds = liveOrgs.map((org) => org._id);

  const [owners, requirements, projects] = await Promise.all([
    Users.find({ _id: { $in: ownerIds } })
      .select("_id name email relationship_manager createdAt")
      .lean(),
    Requirement.find({ userId: { $in: ownerIds }, awaitingClientMessage: { $ne: true } })
      .select("userId status title description creationMode assignedCs brandId productPath")
      .lean(),
    Projects.find({
      $or: [{ userId: { $in: ownerIds } }, { orgId: { $in: orgIds } }],
    })
      .select(
        "_id userId orgId title status origin executionId creationMode brandId productPath createdAt updatedAt approvedAt"
      )
      .lean(),
  ]);

  const staffIds = owners
    .map((owner) => owner.relationship_manager)
    .filter((value): value is mongoose.Types.ObjectId => Boolean(value));
  const staffRows = staffIds.length
    ? await Staff.find({ _id: { $in: staffIds } }).select("userId").lean()
    : [];
  const managerUserIds = staffRows
    .map((row) => row.userId)
    .filter((value): value is mongoose.Types.ObjectId => Boolean(value));
  const managerUsers = managerUserIds.length
    ? await Users.find({ _id: { $in: managerUserIds } }).select("name").lean()
    : [];
  const managerNameByUserId = new Map(
    managerUsers.map((user) => [String(user._id), user.name ?? "Unassigned"])
  );
  const managerNameByStaffId = new Map(
    staffRows.map((row) => [
      String(row._id),
      managerNameByUserId.get(String(row.userId)) ?? "Unassigned",
    ])
  );
  const managerNameByOwnerId = new Map(
    owners.map((owner) => [
      String(owner._id),
      owner.relationship_manager
        ? managerNameByStaffId.get(String(owner.relationship_manager)) ?? "Unassigned"
        : "Unassigned",
    ])
  );

  const ownerById = new Map(owners.map((owner) => [String(owner._id), owner]));

  // Same request definition as the org detail page: projects (AI session +
  // studio follow-up = one request) plus CS briefs with no project yet.
  const projectGroups = new Map<string, RequestProject[]>();
  for (const org of liveOrgs) {
    const organizationId = String(org._id);
    const ownerId = String(org.owner);
    projectGroups.set(
      organizationId,
      projects.filter(
        (project) =>
          !isDemoTitle(project.title) &&
          (String(project.orgId ?? "") === organizationId || String(project.userId ?? "") === ownerId)
      ) as RequestProject[]
    );
  }
  const requestRowsByOrg = await buildRowsForProjectGroups(projectGroups);
  const activeByOrg = new Map<string, { all: number; servicing: number }>();
  for (const org of liveOrgs) {
    const organizationId = String(org._id);
    const ownerId = String(org.owner);
    const orgProjects = projectGroups.get(organizationId) ?? [];
    const rowsForOrg = requestRowsByOrg.get(organizationId) ?? [];
    const activeRows = rowsForOrg.filter((row) => row.bucket !== "completed");
    const uncovered = uncoveredServicingRequirements(
      requirements.filter((req) => String(req.userId) === ownerId),
      orgProjects
    ).filter((req) => isActiveStatus(mapProjectStatusLabel(req.status)));
    activeByOrg.set(organizationId, {
      all: activeRows.length + uncovered.length,
      servicing: activeRows.filter((row) => row.route !== "ai").length + uncovered.length,
    });
  }

  const rows: AdminOrganizationRow[] = liveOrgs.map((org) => {
    const organizationId = String(org._id);
    const customerUserId = String(org.owner);
    const owner = ownerById.get(customerUserId);
    const billingRow =
      billingByOrg.get(organizationId) ??
      [...billingByOrg.values()].find((row) => row.customerUserId === customerUserId);

    const active = activeByOrg.get(organizationId) ?? { all: 0, servicing: 0 };
    const activeReq = active.all;

    const sub = subByUserId.get(customerUserId);
    const plan = sub ? planById.get(sub.planId) : null;
    const membership = mapPlanBillingPeriod(plan);
    const managerName = managerNameByOwnerId.get(customerUserId) ?? "Unassigned";
    const ownerCreatedAt = (owner as { createdAt?: Date | string } | undefined)?.createdAt;

    return {
      organizationId,
      customerUserId,
      companyName: org.companyName ?? owner?.name ?? "Unknown org",
      industry: org.industry ?? "—",
      contactPerson: org.contactPerson || owner?.name || "—",
      contactEmail: org.contactEmail || owner?.email || "—",
      ownerName: owner?.name ?? "—",
      managerName,
      memberSince: ownerCreatedAt ? new Date(ownerCreatedAt).toISOString() : "",
      activeReq,
      activeServicingReq: active.servicing,
      membership,
      revenueMtd: billingRow?.revenue ?? 0,
      aiCostMtd: billingRow?.aiCost ?? 0,
      humanCostMtd: billingRow?.humanCost ?? 0,
      memberCount: membersByOrg.get(organizationId) ?? 1,
    };
  });

  return rows.sort((a, b) => a.companyName.localeCompare(b.companyName));
}

export type AdminOrganizationRequestRow = {
  requestId: string;
  rawProjectId: string;
  brand: string;
  service: string;
  status: string;
  priority: string;
  assignedTo: string;
  createdBy: string;
  dateCreated: string;
  completed: string;
  aiRoute: string;
  aiTool: string;
};

export type AdminOrganizationDetail = AdminOrganizationRow & {
  companyType: string;
  website: string;
  contactMobile: string;
  companyAddress: string;
  companyHeadquarters: string;
  gst: string;
  orgStatus: string;
  brandCount: number;
  fileCount: number;
  businessAge: string;
  targetAudience: string;
  about: string;
  requests: AdminOrganizationRequestRow[];
};

function normalizeLookupId(value: string): string {
  return value.trim().toLowerCase().replace(/^org-|^usr-/, "");
}

function matchesOrganizationLookup(
  lookupId: string,
  organizationId: string,
  customerUserId: string
): boolean {
  const needle = normalizeLookupId(lookupId);
  if (!needle) return false;
  if (organizationId.toLowerCase() === lookupId.trim().toLowerCase()) return true;
  if (customerUserId.toLowerCase() === lookupId.trim().toLowerCase()) return true;
  if (organizationId.toLowerCase().endsWith(needle)) return true;
  if (customerUserId.toLowerCase().endsWith(needle)) return true;
  return false;
}

function isLiveOrganizationRow(
  org: { _id: unknown; owner?: unknown; companyName?: string | null },
  exclusions: Awaited<ReturnType<typeof loadAdminDemoExclusions>>
): boolean {
  const organizationId = String(org._id);
  const customerUserId = String(org.owner ?? "");
  if (isDemoOrgName(org.companyName)) return false;
  if (isDemoOrganizationId(organizationId, exclusions)) return false;
  if (customerUserId && isDemoCustomerUserId(customerUserId, exclusions)) return false;
  return true;
}

async function resolveOrganizationByLookup(
  lookupId: string,
  exclusions: Awaited<ReturnType<typeof loadAdminDemoExclusions>>
) {
  const needle = normalizeLookupId(lookupId);
  const raw = lookupId.trim();
  if (!needle) return null;

  const accept = (org: { _id: unknown; owner?: unknown; companyName?: string | null }) => {
    if (!isLiveOrganizationRow(org, exclusions)) return false;
    return matchesOrganizationLookup(
      lookupId,
      String(org._id),
      String(org.owner ?? "")
    );
  };

  for (const candidate of [raw, needle]) {
    if (/^[a-f0-9]{24}$/i.test(candidate)) {
      const org = await Organizations.findById(candidate).lean();
      if (org && accept(org)) return org;
    }
  }

  const ownerCandidates = await Organizations.find({})
    .select("_id owner companyName")
    .lean();
  const matched = ownerCandidates.find((row) => accept(row));
  if (!matched) return null;
  return Organizations.findById(matched._id).lean();
}

function formatBusinessAge(value?: Date | string | null): string {
  if (!value) return "—";
  const createdAt = new Date(value);
  if (Number.isNaN(createdAt.getTime())) return "—";
  const months = Math.max(
    0,
    Math.floor((Date.now() - createdAt.getTime()) / (30 * 24 * 60 * 60 * 1000))
  );
  if (months < 1) return "Less than 1 month";
  if (months < 12) return months === 1 ? "1 month" : `${months} months`;
  const years = Math.floor(months / 12);
  const rem = months % 12;
  if (rem === 0) return years === 1 ? "1 year" : `${years} years`;
  return `${years}y ${rem}m`;
}

function mapProjectStatusLabel(status?: string | null): string {
  const value = String(status ?? "").toLowerCase();
  if (value.includes("approved") || value.includes("delivered") || value.includes("closed")) {
    return "Completed";
  }
  if (value.includes("review") || value.includes("revision") || value.includes("hold")) {
    return "Pending Review";
  }
  if (value.includes("escalat") || value.includes("block")) return "Escalated";
  return "In Progress";
}

function mapProjectRoute(project: {
  origin?: string | null;
  executionId?: string | null;
  creationMode?: string | null;
}): string {
  const origin = String(project.origin ?? "").toLowerCase();
  const mode = String(project.creationMode ?? "").toLowerCase();
  if (mode.includes("hybrid")) return "Hybrid";
  if (origin === "ai_creative" || String(project.executionId ?? "").trim()) {
    return "AI";
  }
  if (mode === "human") return "Human Only";
  return "Human Only";
}

/** Title prefixes written by the client app ("<Service> · <subtype>"). */
const SERVICE_LABEL_BY_TITLE_PREFIX: Record<string, string> = {
  "print & ooh": "Print & OOH",
  "print and ooh": "Print & OOH",
  "pos / in-store": "Store Display",
  "store display": "Store Display",
  "packaging design": "Packaging",
  "branding & logo": "Logo",
  "web tech": "Website",
  "presentation": "Presentation",
  "presentations": "Presentation",
  "emailers": "Email Marketing",
  "merchandise": "Merchandise",
  "illustration": "Illustration",
  "brand strategy": "Brand Strategy",
  "ad campaigns": "Ad Campaigns",
  "event branding": "Event Branding",
  "videos": "Video",
  "production": "Photography",
};

/**
 * Older Print & OOH projects were filed under the "Performance Marketing"
 * category. Their title ("Print & OOH · Posters") keeps the real service.
 */
function resolveServiceLabel(title: string | null | undefined, categoryTitle: string): string {
  const prefix = String(title ?? "")
    .replace(/^Live brief ·\s*/i, "")
    .split("·")[0]
    .trim()
    .toLowerCase();
  const fromTitle = SERVICE_LABEL_BY_TITLE_PREFIX[prefix];
  if (fromTitle) return fromTitle;
  return categoryTitle || "Creative";
}

function mapRequirementRoute(creationMode?: string | null): string {
  const mode = String(creationMode ?? "").toLowerCase().trim();
  if (mode.includes("hybrid")) return "Hybrid";
  return "Human Only";
}

function isAiOnlyRequirement(req: {
  title?: string | null;
  description?: string | null;
  creationMode?: string | null;
}): boolean {
  const title = String(req.title ?? "");
  if (/^\s*live brief ·/i.test(title) || /^\s*\[(?:live|demo)\]/i.test(title)) {
    return true;
  }
  const mode = String(req.creationMode ?? "").toLowerCase().trim();
  if (mode === "ai" || mode === "ai_only" || mode === "ai_creative") return true;
  if (!mode && /^\s*live brief ·/i.test(String(req.description ?? ""))) return true;
  return false;
}

function isCsServicingRequirement(req: {
  title?: string | null;
  description?: string | null;
  creationMode?: string | null;
  assignedCs?: unknown;
}): boolean {
  if (isAiOnlyRequirement(req)) return false;
  const mode = String(req.creationMode ?? "").toLowerCase().trim();
  if (mode === "human" || mode === "hybrid") return true;
  return Boolean(req.assignedCs);
}

/**
 * Human/hybrid CS briefs (non-demo) that have no matching project yet — they
 * are requests of their own until CS creates the project.
 */
function uncoveredServicingRequirements<
  R extends {
    title?: string | null;
    description?: string | null;
    creationMode?: string | null;
    assignedCs?: unknown;
    brandId?: unknown;
    productPath?: string | null;
  },
>(requirements: R[], projects: Array<{ title?: string | null; brandId?: unknown; productPath?: string | null }>): R[] {
  const projectScopeKeys = new Set<string>();
  const projectTitles = new Set<string>();
  for (const project of projects) {
    if (isDemoTitle(project.title)) continue;
    const scope = collabScopeKey(project.brandId, project.productPath);
    if (scope) projectScopeKeys.add(scope);
    const title = normalizeRequestTitle(project.title);
    if (title) projectTitles.add(title);
  }
  return requirements.filter((req) => {
    if (isDemoTitle(req.title) || !isCsServicingRequirement(req)) return false;
    const scope = collabScopeKey(req.brandId, req.productPath);
    if (scope && projectScopeKeys.has(scope)) return false;
    const title = normalizeRequestTitle(req.title);
    if (title && projectTitles.has(title)) return false;
    return true;
  });
}

function normalizeRequestTitle(title?: string | null): string {
  return String(title ?? "")
    .replace(/^Live brief ·\s*/i, "")
    .trim()
    .toLowerCase();
}

function formatDisplayDate(value?: Date | string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

function readOrgTextField(org: Record<string, unknown>, key: string): string {
  const value = org[key];
  return typeof value === "string" && value.trim() ? value.trim() : "";
}

function resolveOrganizationTargetAudience(org: Record<string, unknown>): string {
  return readOrgTextField(org, "targetAudience") || "—";
}

function resolveOrganizationAbout(
  org: Record<string, unknown>,
  input: {
    companyName: string;
    industry?: string | null;
    website?: string | null;
    brandNames: string[];
  }
): string {
  const about = readOrgTextField(org, "about");
  if (about) return about;
  return buildAboutText(input);
}

function resolveOrganizationBusinessAge(
  org: Record<string, unknown>,
  memberSinceSource?: Date | string | null
): string {
  const businessAge = readOrgTextField(org, "businessAge");
  if (businessAge) return businessAge;
  return formatBusinessAge(memberSinceSource);
}

function buildAboutText(input: {
  companyName: string;
  industry?: string | null;
  website?: string | null;
  brandNames: string[];
}): string {
  const parts: string[] = [];
  if (input.industry) {
    parts.push(`${input.companyName} operates in ${input.industry}.`);
  } else {
    parts.push(`${input.companyName} is a registered Unagency client organization.`);
  }
  if (input.website) parts.push(`Website: ${input.website}.`);
  if (input.brandNames.length) {
    parts.push(`Active brands include ${input.brandNames.slice(0, 5).join(", ")}.`);
  }
  return parts.join(" ");
}

export async function buildAdminOrganizationDetail(input: {
  lookupId: string;
  billingByOrganization?: readonly OrgBillingRow[];
}): Promise<AdminOrganizationDetail | null> {
  const billingByOrg = new Map(
    (input.billingByOrganization ?? []).map((row) => [row.organizationId, row])
  );
  const exclusions = await loadAdminDemoExclusions();
  const org = await resolveOrganizationByLookup(input.lookupId, exclusions);
  if (!org) return null;

  const organizationId = String(org._id);
  const customerUserId = String(org.owner);
  const billingRow =
    billingByOrg.get(organizationId) ??
    [...billingByOrg.values()].find((row) => row.customerUserId === customerUserId);

  const [owner, brands, fileCount, projects, requirements, teamRows, plans, activeSubs] =
    await Promise.all([
      Users.findById(customerUserId)
        .select("_id name email relationship_manager createdAt")
        .lean(),
      Brands.find({ organizationId: org._id, status: { $ne: "archived" }, isGeneric: { $ne: true } })
        .select("name")
        .lean(),
      MediaFile.countDocuments(brandUploadFileCountFilter(org._id as mongoose.Types.ObjectId)),
      Projects.find({
        $or: [{ userId: customerUserId }, { orgId: org._id }],
      })
        .select(
          "_id title status origin executionId sourceRouteId creationMode createdAt updatedAt category orgId brandId productPath"
        )
        .sort({ createdAt: -1 })
        .lean(),
      Requirement.find({ userId: customerUserId, awaitingClientMessage: { $ne: true } })
        .select(
          "_id title description status creationMode brandId productPath assignedCs category createdAt updatedAt"
        )
        .sort({ createdAt: -1 })
        .lean(),
      Teams.find({ Organization: org._id, invitationStatus: "accepted" })
        .select("userId")
        .lean(),
      PlansModel.find({}).lean(),
      Subscriptions.find({ status: "active", userId: customerUserId }).lean(),
    ]);

  const staffRows = owner?.relationship_manager
    ? await Staff.findById(owner.relationship_manager).select("userId").lean()
    : null;

  const managerUser = staffRows?.userId
    ? await Users.findById(staffRows.userId).select("name").lean()
    : null;

  const servicingRequirements = requirements.filter(
    (req) => !isDemoTitle(req.title) && isCsServicingRequirement(req)
  );

  const projectIds = projects.map((project) => project._id);
  const categoryIds = [
    ...new Set(
      [
        ...projects.map((project) => project.category),
        ...servicingRequirements.map((req) => req.category),
      ].filter((value): value is mongoose.Types.ObjectId => Boolean(value))
    ),
  ];
  const requirementCsStaffIds = [
    ...new Set(
      servicingRequirements
        .map((req) => req.assignedCs)
        .filter((value): value is mongoose.Types.ObjectId => Boolean(value))
        .map((value) => String(value))
    ),
  ];
  const [tasks, categoryRows] = await Promise.all([
    projectIds.length
      ? Tasks.find({ project: { $in: projectIds } })
          .select("project assignedTo assignedBy status updatedAt")
          .lean()
      : Promise.resolve([]),
    categoryIds.length
      ? Categories.find({ _id: { $in: categoryIds } }).select("title").lean()
      : Promise.resolve([]),
  ]);

  const brandIdsForRows = [
    ...new Set(
      [
        ...projects.map((project) => (project as { brandId?: unknown }).brandId),
        ...servicingRequirements.map((req) => req.brandId),
      ]
        .map((value) => (value ? String(value) : ""))
        .filter((value) => mongoose.isValidObjectId(value))
    ),
  ];
  const brandRows = brandIdsForRows.length
    ? await Brands.find({ _id: { $in: brandIdsForRows } }).select("name").lean()
    : [];
  const brandNameById = new Map(
    brandRows.map((brand) => [String(brand._id), String(brand.name ?? "").trim()])
  );
  const fallbackBrandName =
    brands.length === 1 ? String(brands[0].name ?? "").trim() : "";
  const resolveBrandName = (brandId: unknown): string => {
    const name = brandId ? brandNameById.get(String(brandId)) : "";
    return name || fallbackBrandName || "—";
  };

  const categoryTitleById = new Map(
    categoryRows.map((category) => [String(category._id), category.title ?? ""])
  );

  const projectResourceStaffIds = [
    ...new Set(
      projects.flatMap((project) =>
        Array.isArray(project.resource)
          ? project.resource.map((id) => String(id)).filter(Boolean)
          : []
      )
    ),
  ];

  const staffIds = [
    ...new Set([
      ...tasks
        .map((task) => task.assignedTo)
        .filter((value): value is mongoose.Types.ObjectId => Boolean(value))
        .map((value) => String(value)),
      ...tasks
        .map((task) => task.assignedBy)
        .filter((value): value is mongoose.Types.ObjectId => Boolean(value))
        .map((value) => String(value)),
      ...requirementCsStaffIds,
      ...projectResourceStaffIds,
      ...(owner?.relationship_manager
        ? [String(owner.relationship_manager)]
        : []),
    ]),
  ];
  const staffRowsForAssignees = staffIds.length
    ? await Staff.find({
        _id: { $in: staffIds.map((id) => new mongoose.Types.ObjectId(id)) },
      })
        .select("userId")
        .lean()
    : [];
  const assigneeUserIds = staffRowsForAssignees
    .map((row) => row.userId)
    .filter((value): value is mongoose.Types.ObjectId => Boolean(value));
  const assigneeUsers = assigneeUserIds.length
    ? await Users.find({ _id: { $in: assigneeUserIds } }).select("name").lean()
    : [];
  const userNameById = new Map(
    assigneeUsers.map((user) => [String(user._id), String(user.name ?? "")])
  );
  const staffUserIdByStaffId = new Map(
    staffRowsForAssignees.map((row) => [String(row._id), String(row.userId ?? "")])
  );
  const staffName = (staffId: string): string => {
    if (!staffId) return "";
    const userId = staffUserIdByStaffId.get(staffId) ?? "";
    return userNameById.get(userId)?.trim() || "";
  };

  // ASSIGNED TO = resource/designer on the task (or project.resource fallback).
  const designerByProject = new Map<string, string>();
  for (const task of tasks) {
    const projectId = String(task.project);
    if (designerByProject.has(projectId)) continue;
    const name = staffName(task.assignedTo ? String(task.assignedTo) : "");
    if (name) designerByProject.set(projectId, name);
  }
  for (const project of projects) {
    const projectId = String(project._id);
    if (designerByProject.has(projectId)) continue;
    const resources = Array.isArray(project.resource) ? project.resource : [];
    for (const raw of resources) {
      const name = staffName(String(raw));
      if (name) {
        designerByProject.set(projectId, name);
        break;
      }
    }
  }

  // CREATED BY (CS) = CS who assigned the task, else requirement assignedCs, else RM.
  const csByProject = new Map<string, string>();
  for (const task of tasks) {
    const projectId = String(task.project);
    if (csByProject.has(projectId)) continue;
    const name = staffName(task.assignedBy ? String(task.assignedBy) : "");
    if (name) csByProject.set(projectId, name);
  }

  const csByRequirement = new Map<string, string>();
  for (const req of servicingRequirements) {
    const name = staffName(req.assignedCs ? String(req.assignedCs) : "");
    if (name) csByRequirement.set(String(req._id), name);
  }

  // If a project has no task.assignedBy yet, inherit CS from the matching requirement.
  for (const project of projects) {
    const projectId = String(project._id);
    if (csByProject.has(projectId)) continue;
    const projectTitle = normalizeRequestTitle(project.title);
    const brandId = (project as { brandId?: unknown }).brandId
      ? String((project as { brandId?: unknown }).brandId)
      : "";
    const productPath =
      (project as { productPath?: string | null }).productPath?.trim() || "";
    for (const req of servicingRequirements) {
      const reqCs = csByRequirement.get(String(req._id));
      if (!reqCs) continue;
      const scope = collabScopeKey(req.brandId, req.productPath);
      const projectScope = collabScopeKey(
        (project as { brandId?: unknown }).brandId,
        (project as { productPath?: string | null }).productPath
      );
      if (scope && projectScope && scope === projectScope) {
        csByProject.set(projectId, reqCs);
        break;
      }
      if (
        projectTitle &&
        normalizeRequestTitle(req.title) === projectTitle
      ) {
        csByProject.set(projectId, reqCs);
        break;
      }
      if (
        brandId &&
        productPath &&
        String(req.brandId ?? "") === brandId &&
        String(req.productPath ?? "") === productPath
      ) {
        csByProject.set(projectId, reqCs);
        break;
      }
    }
  }

  const defaultCsName =
    staffName(
      owner?.relationship_manager ? String(owner.relationship_manager) : ""
    ) ||
    managerUser?.name?.trim() ||
    "Unassigned";

  const uniqueBrandNames = [...new Set(brands.map((brand) => brand.name).filter(Boolean))];

  const planById = new Map(plans.map((plan) => [plan.plan_id, plan]));
  const sub = activeSubs[0];
  const plan = sub ? planById.get(sub.planId) : null;

  const memberSinceSource =
    (org as { createdAt?: Date | string }).createdAt ?? owner?.createdAt ?? null;

  const billableProjects = projects.filter((project) => !isDemoTitle(project.title));
  const aiTools = await resolveProjectAiProvidersBatch(billableProjects);

  // A studio project (created when CS assigns a designer) continues an earlier
  // AI/hybrid session for the same brand + service. Show them as ONE request:
  // the studio project's id, assignee and status, labelled Hybrid.
  const { studioSourceIndex, consumedAiIndexes } = pairStudioWithAiSessions(
    billableProjects as RequestProject[]
  );
  // Status per request: designer task status (studio project status is never
  // updated), else project status; an open staff escalation → Escalated.
  const requestRows = await buildRowsForProjects(billableProjects as RequestProject[]);
  const requestRowByProjectId = new Map(requestRows.map((row) => [row.projectId, row]));

  const projectRequests: AdminOrganizationRequestRow[] = billableProjects.flatMap(
    (project, index) => {
      if (consumedAiIndexes.has(index)) return [];
      const sourceIndex = studioSourceIndex.get(index);
      // AI work that was sent to the studio is Hybrid, whatever mode it began in.
      const aiRoute = sourceIndex != null ? "Hybrid" : mapProjectRoute(project);
      const categoryTitle = project.category
        ? categoryTitleById.get(String(project.category)) ?? ""
        : "";
      const projectId = String(project._id);
      const requestRow = requestRowByProjectId.get(projectId);
      const statusLabel = requestRow
        ? REQUEST_BUCKET_LABEL[requestRow.bucket]
        : mapProjectStatusLabel(project.status);
      const completedAt =
        statusLabel === "Completed"
          ? formatDisplayDate(
              requestRow?.completedAt ?? project.updatedAt ?? project.createdAt
            )
          : "—";
      return [{
        requestId: projectId,
        rawProjectId: projectId,
        brand: resolveBrandName((project as { brandId?: unknown }).brandId),
        service: resolveServiceLabel(project.title, categoryTitle),
        status: statusLabel,
        priority: "Normal",
        assignedTo: designerByProject.get(projectId) ?? "Unassigned",
        createdBy: csByProject.get(projectId) ?? defaultCsName,
        dateCreated: formatDisplayDate(project.createdAt),
        completed: completedAt,
        aiRoute,
        aiTool:
          (sourceIndex != null ? aiTools[sourceIndex] : aiTools[index]) ?? "—",
      }];
    }
  );

  // Human/hybrid intake briefs that do not yet have a matching Project.
  const uncoveredRequirements = uncoveredServicingRequirements(requirements, billableProjects);

  const requirementRequests: AdminOrganizationRequestRow[] = uncoveredRequirements.map(
    (req) => {
      const status = mapProjectStatusLabel(req.status);
      const categoryTitle = req.category
        ? categoryTitleById.get(String(req.category)) ?? ""
        : "";
      const createdAt = (req as { createdAt?: Date | string }).createdAt;
      const updatedAt = (req as { updatedAt?: Date | string }).updatedAt;
      const reqId = String(req._id);
      return {
        requestId: reqId,
        rawProjectId: reqId,
        brand: resolveBrandName(req.brandId),
        service: resolveServiceLabel(req.title, categoryTitle),
        status,
        priority: "Normal",
        // No designer task yet — CS owns the request until a resource is assigned.
        assignedTo: "Unassigned",
        createdBy: csByRequirement.get(reqId) ?? defaultCsName,
        dateCreated: formatDisplayDate(createdAt),
        completed:
          status === "Completed" ? formatDisplayDate(updatedAt ?? createdAt) : "—",
        aiRoute: mapRequirementRoute(req.creationMode),
        aiTool: "—",
      };
    }
  );

  const requests = [...requirementRequests, ...projectRequests];
  const requestOrder = new Map<string, number>();
  for (const req of uncoveredRequirements) {
    const createdAt = (req as { createdAt?: Date | string }).createdAt;
    requestOrder.set(
      String(req._id),
      createdAt ? new Date(createdAt).getTime() : 0
    );
  }
  for (const project of billableProjects) {
    requestOrder.set(
      String(project._id),
      project.createdAt ? new Date(project.createdAt).getTime() : 0
    );
  }
  requests.sort(
    (a, b) => (requestOrder.get(b.requestId) ?? 0) - (requestOrder.get(a.requestId) ?? 0)
  );

  const activeReq = requests.filter((request) => isActiveStatus(request.status)).length;

  const row: AdminOrganizationRow = {
    organizationId,
    customerUserId,
    companyName: org.companyName ?? owner?.name ?? "Unknown org",
    industry: org.industry ?? "—",
    contactPerson: org.contactPerson || owner?.name || "—",
    contactEmail: org.contactEmail || owner?.email || "—",
    ownerName: owner?.name ?? "—",
    managerName: managerUser?.name ?? "Unassigned",
    memberSince: memberSinceSource ? new Date(memberSinceSource).toISOString() : "",
    activeReq,
    membership: mapPlanBillingPeriod(plan),
    revenueMtd: billingRow?.revenue ?? 0,
    aiCostMtd: billingRow?.aiCost ?? 0,
    humanCostMtd: billingRow?.humanCost ?? 0,
    memberCount: Math.max(teamRows.length, 1),
  };

  return {
    ...row,
    companyType: org.companyType || "—",
    website: org.website || "—",
    contactMobile: org.contactMobile || "—",
    companyAddress: org.companyAddress || "—",
    companyHeadquarters: org.companyHeadquaters || "—",
    gst: org.GST || "—",
    orgStatus: org.status || "active",
    brandCount: uniqueBrandNames.length,
    fileCount,
    businessAge: resolveOrganizationBusinessAge(
      org as Record<string, unknown>,
      memberSinceSource
    ),
    targetAudience: resolveOrganizationTargetAudience(org as Record<string, unknown>),
    about: resolveOrganizationAbout(org as Record<string, unknown>, {
      companyName: row.companyName,
      industry: row.industry,
      website: org.website,
      brandNames: uniqueBrandNames,
    }),
    requests,
  };
}
