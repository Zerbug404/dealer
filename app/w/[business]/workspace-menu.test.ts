import { describe, expect, it } from "vitest";
import { workspaceMenu, type WorkspaceMenuInput } from "./workspace-menu";

const input: WorkspaceMenuInput = {
  slug: "acme",
  role: "owner",
  sells: true,
  storeOpen: true,
  pathname: "/w/acme",
  pendingOrders: 3,
  openTradeRequests: 1,
  helpEmail: "help@dealer.test",
};

/** The menu as people read it: each group with its items, then the bottom. */
function shown(changes: Partial<WorkspaceMenuInput> = {}) {
  const { groups, footer } = workspaceMenu({ ...input, ...changes });
  return [
    ...groups.map((group) => [group.label ?? "", ...group.items.map((item) => item.label)]),
    footer.map((item) => item.label),
  ];
}

function active(pathname: string) {
  const { groups, footer } = workspaceMenu({ ...input, pathname });
  return [...groups.flatMap((group) => group.items), ...footer]
    .filter((item) => item.active)
    .map((item) => item.label);
}

describe("workspaceMenu", () => {
  it("groups every page for an owner who sells", () => {
    expect(shown()).toEqual([
      ["", "Overview"],
      ["Selling", "Orders", "Bills", "Customers"],
      ["Catalogue", "Products", "Price lists"],
      ["Online store", "Storefront", "Analytics", "View store"],
      ["Buying", "Purchases"],
      ["Settings", "Help and feedback"],
    ]);
  });

  it("leaves out owner pages for staff", () => {
    expect(shown({ role: "staff" })).toEqual([
      ["", "Overview"],
      ["Selling", "Orders", "Bills"],
      ["Catalogue", "Products"],
      ["Online store", "Analytics", "View store"],
      ["Buying", "Purchases"],
      ["Team", "Help and feedback"],
    ]);
  });

  it("stays short for a business that only buys", () => {
    expect(shown({ sells: false })).toEqual([
      ["", "Purchases", "Team", "Settings"],
      ["Help and feedback"],
    ]);
    expect(shown({ sells: false, role: "staff" })).toEqual([
      ["", "Purchases", "Team"],
      ["Help and feedback"],
    ]);
  });

  it("offers a preview until the store is open", () => {
    expect(shown({ storeOpen: false })[3]).toContain("Preview store");
    expect(shown({ storeOpen: false })[3]).not.toContain("View store");
  });

  it("has no help item without an address to write to", () => {
    expect(shown({ helpEmail: null }).at(-1)).toEqual(["Settings"]);
  });

  it("marks one item, also on the pages below it", () => {
    expect(active("/w/acme")).toEqual(["Overview"]);
    expect(active("/w/acme/products/import")).toEqual(["Products"]);
    expect(active("/w/acme/bills/1")).toEqual(["Bills"]);
    expect(active("/w/acme/settings/bills")).toEqual(["Settings"]);
    expect(active("/w/acme/bills")).toEqual(["Bills"]);
    // Tabs that keep an older address.
    expect(active("/w/acme/team")).toEqual(["Settings"]);
    expect(active("/w/acme/trade-requests")).toEqual(["Customers"]);
    expect(active("/w/acme/checkout")).toEqual(["Storefront"]);
  });

  it("says what each count means", () => {
    const selling = workspaceMenu(input).groups[1]!.items;
    expect(selling.filter((item) => item.count).map((item) => item.countLabel)).toEqual([
      "3 pending orders",
      "1 open request",
    ]);
  });
});
