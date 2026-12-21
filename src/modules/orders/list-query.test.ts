import { describe, expect, it } from "vitest";
import { orderListHref, parseOrderListQuery, readOrderSearch } from "./list-query";

describe("parseOrderListQuery", () => {
  it("defaults to pending orders, page 1", () => {
    expect(parseOrderListQuery({})).toEqual({
      tab: "pending",
      search: "",
      from: null,
      to: null,
      page: 1,
    });
  });

  it("reads every field and ignores malformed ones", () => {
    expect(
      parseOrderListQuery({
        status: "all",
        q: "  nimal ",
        from: "2026-12-01",
        to: "2026-12-20",
        page: "3",
      }),
    ).toEqual({ tab: "all", search: "nimal", from: "2026-12-01", to: "2026-12-20", page: 3 });
    expect(
      parseOrderListQuery({ status: "deleted", from: "2026-02-30", to: "yesterday", page: "0" }),
    ).toMatchObject({ tab: "pending", from: null, to: null, page: 1 });
    expect(parseOrderListQuery({ q: "x".repeat(300) }).search).toHaveLength(100);
  });

  it("swaps dates given the wrong way round", () => {
    expect(parseOrderListQuery({ from: "2026-12-20", to: "2026-12-01" })).toMatchObject({
      from: "2026-12-01",
      to: "2026-12-20",
    });
  });
});

describe("orderListHref", () => {
  it("leaves out defaults and round-trips", () => {
    expect(orderListHref(parseOrderListQuery({}))).toBe("");
    const query = parseOrderListQuery({ status: "declined", q: "HL-1", page: "2" });
    expect(orderListHref(query)).toBe("?status=declined&q=HL-1&page=2");
  });
});

describe("readOrderSearch", () => {
  it("reads order numbers with or without the prefix", () => {
    expect(readOrderSearch("HL-00012").number).toBe(12);
    expect(readOrderSearch("12").number).toBe(12);
    expect(readOrderSearch("#7").number).toBe(7);
    expect(readOrderSearch("Nimal").number).toBeNull();
  });

  it("reads phone digits only from phone-like text", () => {
    expect(readOrderSearch("077 123 4567").phoneDigits).toBe("771234567");
    expect(readOrderSearch("123").phoneDigits).toBeNull();
    expect(readOrderSearch("Shop 1234").phoneDigits).toBeNull();
  });
});
