import {
  normalizeTaskPriority,
  priorityFromDeadline,
  priorityRank,
} from "../../src/utils/task-priority";

const now = new Date("2026-12-11T10:00:00Z");
const inHours = (h: number) => new Date(now.getTime() + h * 3600_000);

describe("priorityFromDeadline", () => {
  it("overdue is critical", () => expect(priorityFromDeadline(inHours(-5), now)).toBe("critical"));
  it("within 24h is critical", () => expect(priorityFromDeadline(inHours(24), now)).toBe("critical"));
  it("just over 24h is high", () => expect(priorityFromDeadline(inHours(25), now)).toBe("high"));
  it("3 days is high", () => expect(priorityFromDeadline(inHours(72), now)).toBe("high"));
  it("over 3 days is normal (medium)", () => expect(priorityFromDeadline(inHours(73), now)).toBe("medium"));
  it("accepts ISO strings", () => expect(priorityFromDeadline(inHours(48).toISOString(), now)).toBe("high"));
  it("invalid → null", () => {
    expect(priorityFromDeadline("nope", now)).toBeNull();
    expect(priorityFromDeadline(undefined, now)).toBeNull();
  });
});

describe("normalizeTaskPriority / priorityRank", () => {
  it("maps UI labels", () => {
    expect(normalizeTaskPriority("Critical")).toBe("critical");
    expect(normalizeTaskPriority("Normal")).toBe("medium");
    expect(normalizeTaskPriority("urgent")).toBeNull();
  });
  it("ranks", () => expect(priorityRank("critical")).toBeGreaterThan(priorityRank("high")));
});
