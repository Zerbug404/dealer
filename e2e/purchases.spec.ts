import { expect, test } from "@playwright/test";
import { expectAccessible } from "./support/axe";
import { createUser, signIn } from "./support/supabase";
import { createBusiness, uniqueSlug } from "./support/workspace";

// Purchases (docs/specs/M4-orders.md, ticket 6): reached from the sidebar; empty until
// the business orders from another store. Listing is covered by the database tests.

test("a new business has no purchases yet", async ({ page, context, baseURL }) => {
  await signIn(context, await createUser("Purchases Owner"), baseURL!);
  const slug = uniqueSlug("purchases");
  await createBusiness(page, "Purchase Traders", slug);
  await page.getByRole("link", { name: "Purchases" }).first().click();
  await expect(page).toHaveTitle("Purchases · DEALER");
  await expect(page.getByRole("heading", { name: "No purchases yet" })).toBeVisible();
  await expectAccessible(page);
});
