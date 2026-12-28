import { describe, expect, it } from "vitest";
import { auditHref, businessListHref, parseAuditQuery, parseBusinessListQuery } from "./list-query";

describe("admin list addresses", () => {
  it("falls back to active businesses, page 1, for anything malformed", () => {
    const defaults = { tab: "active", search: "", page: 1 };
    expect(parseBusinessListQuery({})).toEqual(defaults);
    for (const page of ["0", "-1", "1.5", "x", "", "99999999"]) {
      expect(parseBusinessListQuery({ status: "deleted", page })).toEqual(defaults);
    }
    expect(
      parseBusinessListQuery({ status: ["suspended", "all"], q: "  Asha ", page: "3" }),
    ).toEqual({ tab: "suspended", search: "Asha", page: 3 });
    expect(parseBusinessListQuery({ status: "waiting" }).tab).toBe("waiting");
    expect(parseBusinessListQuery({ q: "a".repeat(900) }).search).toHaveLength(200);
  });

  it("writes only what differs from the default", () => {
    expect(businessListHref({ tab: "active", search: "", page: 1 })).toBe("/admin/businesses");
    expect(businessListHref({ tab: "all", search: "a&b", page: 2 })).toBe(
      "/admin/businesses?status=all&q=a%26b&page=2",
    );
    expect(auditHref({ businessId: null, page: 1 })).toBe("/admin/audit");
    expect(auditHref({ businessId: "x", page: 2 })).toBe("/admin/audit?business=x&page=2");
  });

  it("keeps a malformed business id, so it is not found instead of showing everything", () => {
    expect(parseAuditQuery({ business: "nope" })).toEqual({ businessId: "nope", page: 1 });
    expect(parseAuditQuery({ business: "", page: "2" })).toEqual({ businessId: null, page: 2 });
  });
});
