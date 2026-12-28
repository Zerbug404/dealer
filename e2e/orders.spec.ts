import { expect, test } from "@playwright/test";
import { expectAccessible } from "./support/axe";
import { createUser, signIn } from "./support/supabase";
import { createBusiness, uniqueSlug } from "./support/workspace";

// The orders inbox (docs/specs/M4-orders.md, ticket 7). Listing, counts, search and
// export are covered by the database tests; the full flow runs in ticket 10.

test("a new store's orders inbox is empty and reachable from the sidebar", async ({
  page,
  context,
  baseURL,
}) => {
  await signIn(context, await createUser("Orders Owner"), baseURL!);
  const slug = uniqueSlug("orders");
  await createBusiness(page, "Order Traders", slug);
  await page.getByRole("link", { name: "Orders", exact: true }).first().click();
  await expect(page).toHaveTitle("Orders · DEALER");
  await expect(page.getByRole("link", { name: "Pending 0" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(page.getByRole("heading", { name: "No pending orders" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Export CSV" })).toHaveCount(0);
  await page.getByRole("searchbox", { name: "Search orders" }).fill("HL-1");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page).toHaveURL(/q=HL-1/);
  await expect(page.getByRole("heading", { name: "No orders match" })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("button", { name: "Notifications. Nothing needs you right now" }).click();
  await expect(page.getByText("Nothing needs you right now.")).toBeVisible();
});
