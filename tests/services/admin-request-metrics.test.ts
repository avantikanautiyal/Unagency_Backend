/**
 * Every admin count uses one definition of a request: AI session + studio
 * follow-up = one Hybrid request; status from the designer task when there is
 * one; open staff escalation → Escalated; SLA AI 2 h / Hybrid 48 h / Human 72 h.
 */
import {
  buildRequestRows,
  projectStatusBucket,
  slaCompliance,
  slaOutcome,
  taskStatusBucket,
  type RequestProject,
  type RequestTask,
} from "../../src/platform/api/services/admin-request-metrics";

const H = 60 * 60 * 1000;
const T0 = new Date("2026-11-02T10:00:00Z");
const at = (hours: number) => new Date(T0.getTime() + hours * H);

function rows(
  projects: RequestProject[],
  tasks: Record<string, RequestTask[]> = {},
  escalations: Record<string, number> = {}
) {
  return buildRequestRows({
    projects,
    tasksByProject: new Map(Object.entries(tasks)),
    openEscalationsByProject: new Map(Object.entries(escalations)),
  });
}

describe("task / project status buckets", () => {
  it("maps every task status exactly", () => {
    expect(taskStatusBucket("todo")).toBe("in_progress");
    expect(taskStatusBucket("progress")).toBe("in_progress");
    expect(taskStatusBucket("revision")).toBe("in_progress");
    expect(taskStatusBucket("feedback")).toBe("in_progress");
    expect(taskStatusBucket("submitted")).toBe("pending_review");
    expect(taskStatusBucket("admin_qc")).toBe("pending_review");
    expect(taskStatusBucket("client_review")).toBe("with_client");
    expect(taskStatusBucket("approved")).toBe("completed");
    expect(taskStatusBucket("completed")).toBe("completed");
  });

  it("maps project statuses", () => {
    expect(projectStatusBucket("initiated")).toBe("in_progress");
    expect(projectStatusBucket("revision")).toBe("in_progress");
    expect(projectStatusBucket("approved")).toBe("completed");
    expect(projectStatusBucket("delivered")).toBe("completed");
  });
});

describe("buildRequestRows", () => {
  const org = "64b000000000000000000001";

  it("merges an AI session and its studio project into one Hybrid request", () => {
    const result = rows(
      [
        { _id: "ai1", orgId: org, origin: "ai_creative", executionId: "e1", brandId: "b1", productPath: "social/post", status: "approved", createdAt: at(0) },
        { _id: "st1", orgId: org, origin: "studio", brandId: "b1", productPath: "social/post", status: "initiated", createdAt: at(5) },
      ],
      { st1: [{ project: "st1", status: "client_review", updatedAt: at(20) }] }
    );
    expect(result).toHaveLength(1);
    expect(result[0].route).toBe("hybrid");
    expect(result[0].projectIds.sort()).toEqual(["ai1", "st1"]);
    // Studio project status ("initiated") is ignored in favour of the task.
    expect(result[0].bucket).toBe("with_client");
    // Clock starts at the client's AI session.
    expect(result[0].createdAt).toEqual(at(0));
  });

  it("does not pair projects from different orgs", () => {
    const result = rows([
      { _id: "ai1", orgId: org, origin: "ai_creative", brandId: "b1", productPath: "p", createdAt: at(0) },
      { _id: "st1", orgId: "64b000000000000000000002", origin: "studio", brandId: "b1", productPath: "p", createdAt: at(1) },
    ]);
    expect(result).toHaveLength(2);
  });

  it("marks unfinished work with an open escalation as Escalated, finished work stays Completed", () => {
    const result = rows(
      [
        { _id: "p1", orgId: org, origin: "studio", status: "initiated", createdAt: at(0) },
        { _id: "p2", orgId: org, origin: "studio", status: "initiated", createdAt: at(0) },
      ],
      {
        p1: [{ project: "p1", status: "progress" }],
        p2: [{ project: "p2", status: "approved", completionDate: at(10) }],
      },
      { p1: 1, p2: 1 }
    );
    const byId = new Map(result.map((r) => [r.projectId, r]));
    expect(byId.get("p1")?.bucket).toBe("escalated");
    expect(byId.get("p2")?.bucket).toBe("completed");
  });
});

describe("SLA", () => {
  const org = "64b000000000000000000001";
  const now = at(100);

  it("AI: met within 2 h, missed after", () => {
    const [fast] = rows([{ _id: "a", orgId: org, origin: "ai_creative", status: "approved", createdAt: at(0), approvedAt: at(1.5) }]);
    const [slow] = rows([{ _id: "b", orgId: org, origin: "ai_creative", status: "approved", createdAt: at(0), approvedAt: at(3) }]);
    expect(slaOutcome(fast, now)).toBe("met");
    expect(slaOutcome(slow, now)).toBe("missed");
  });

  it("Human: uses the task deadline when set, else 72 h", () => {
    const [withDeadline] = rows(
      [{ _id: "h", orgId: org, origin: "studio", createdAt: at(0) }],
      { h: [{ project: "h", status: "approved", deadline: at(24), completionDate: at(30) }] }
    );
    expect(slaOutcome(withDeadline, now)).toBe("missed");
    const [noDeadline] = rows(
      [{ _id: "h2", orgId: org, origin: "studio", createdAt: at(0) }],
      { h2: [{ project: "h2", status: "approved", completionDate: at(30) }] }
    );
    expect(slaOutcome(noDeadline, now)).toBe("met");
  });

  it("open requests count as missed only once past their limit", () => {
    const result = rows([
      { _id: "late", orgId: org, origin: "ai_creative", status: "initiated", createdAt: at(0) },
      { _id: "fresh", orgId: org, origin: "ai_creative", status: "initiated", createdAt: at(99.5) },
    ]);
    const sla = slaCompliance(result, now);
    expect(sla).toEqual({ rate: 0, met: 0, missed: 1 });
  });
});
