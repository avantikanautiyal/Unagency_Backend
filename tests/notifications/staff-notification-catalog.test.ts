import {
  STAFF_NOTIFICATION_CATALOG,
  renderStaffContext,
  renderStaffText,
  staffTemplate,
} from "../../src/notifications/staff/staff-notification-catalog";
import { STAFF_EVENTS } from "../../src/notifications/staff/staff-events";

describe("staff notification catalog", () => {
  it("has every PDF row, numbered without gaps", () => {
    const expected = { cs: 127, resource: 115, admin: 99, superadmin: 116 } as const;
    for (const [role, size] of Object.entries(expected)) {
      const rows = STAFF_NOTIFICATION_CATALOG[role as keyof typeof expected];
      expect(rows.size).toBe(size);
      expect([...rows.keys()]).toEqual(Array.from({ length: size }, (_, i) => i + 1));
    }
  });

  it("maps every event to an existing row", () => {
    for (const targets of Object.values(STAFF_EVENTS)) {
      for (const [role, row] of targets) expect(() => staffTemplate(role, row)).not.toThrow();
    }
  });

  it("renders placeholders and drops unknown context segments", () => {
    const tpl = staffTemplate("cs", 13);
    expect(renderStaffText(tpl.description, { Organisation: "Acme" })).toContain("from Acme.");
    expect(renderStaffText(tpl.description, {})).toContain("from the client.");
    expect(renderStaffContext(tpl.context, { "Project Name": "Launch", "REQ ID": "REQ-1" })).toBe(
      "Launch · REQ-1"
    );
  });
});
