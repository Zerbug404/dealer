import { describe, expect, it } from "vitest";
import { billListHref, parseBillListQuery, readBillSearch } from "./list-query";

describe("bill list query", () => {
  it("falls back to unpaid, page 1 and trims the search", () => {
    expect(parseBillListQuery({})).toEqual({ tab: "unpaid", search: "", page: 1 });
    expect(parseBillListQuery({ status: "void", page: "0", q: "  Kandy " })).toEqual({
      tab: "unpaid",
      search: "Kandy",
      page: 1,
    });
    expect(parseBillListQuery({ status: ["paid", "all"], page: "3" })).toMatchObject({
      tab: "paid",
      page: 3,
    });
  });

  it("writes only what differs from the default", () => {
    expect(billListHref({ tab: "unpaid", search: "", page: 1 })).toBe("");
    expect(billListHref({ tab: "part_paid", search: "HL-B1", page: 2 })).toBe(
      "?status=part_paid&q=HL-B1&page=2",
    );
  });

  it("reads bill and order numbers", () => {
    expect(readBillSearch("HL-B00012")).toMatchObject({ billNumber: 12, orderNumber: null });
    expect(readBillSearch("b7")).toMatchObject({ billNumber: 7, orderNumber: null });
    expect(readBillSearch("HL-00012")).toMatchObject({ billNumber: null, orderNumber: 12 });
    expect(readBillSearch("12")).toMatchObject({ orderNumber: 12 });
    expect(readBillSearch("Kandy Traders")).toMatchObject({ billNumber: null, orderNumber: null });
  });
});
