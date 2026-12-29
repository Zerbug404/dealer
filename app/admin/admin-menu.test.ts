import { describe, expect, it } from "vitest";
import { adminMenu } from "./admin-menu";

const menu = (pathname: string, options = {}) =>
  adminMenu({ pathname, waitingStores: 0, newRegistrations: 0, showAccess: true, ...options });
const active = (pathname: string) =>
  menu(pathname).flatMap(({ items }) => items.filter((item) => item.active).map((i) => i.label));

describe("the Super Admin menu", () => {
  it("lists only the pages that exist, in groups", () => {
    expect(menu("/admin").map(({ label, items }) => [label, items.map((i) => i.href)])).toEqual([
      [undefined, ["/admin"]],
      [
        "Sellers",
        ["/admin/businesses", "/admin/registrations", "/admin/invitations", "/admin/demos"],
      ],
      ["Security", ["/admin/audit", "/admin/access"]],
    ]);
  });

  it("leaves the access log out for restricted admins", () => {
    const security = menu("/admin", { showAccess: false }).at(-1)!;
    expect(security.items.map((item) => item.label)).toEqual(["Audit log"]);
  });

  it("marks one item, also on a business's own page", () => {
    expect(active("/admin")).toEqual(["Overview"]);
    expect(active("/admin/businesses")).toEqual(["Businesses"]);
    expect(active("/admin/businesses/1")).toEqual(["Businesses"]);
    expect(active("/admin/access")).toEqual(["Admin access"]);
  });

  it("says how many stores wait", () => {
    const businesses = (waitingStores: number) => menu("/admin", { waitingStores })[1]!.items[0]!;
    expect(businesses(1)).toMatchObject({ count: 1, countLabel: "1 store waiting" });
    expect(businesses(2)).toMatchObject({ count: 2, countLabel: "2 stores waiting" });
  });

  it("says how many beta registrations are new", () => {
    const registrations = menu("/admin", { newRegistrations: 1 })[1]!.items[1]!;
    expect(registrations).toMatchObject({ count: 1, countLabel: "1 new registration" });
  });
});
