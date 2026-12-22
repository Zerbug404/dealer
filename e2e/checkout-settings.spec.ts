import { expect, test } from "@playwright/test";
import { expectAccessible } from "./support/axe";
import { createUser, signIn } from "./support/supabase";
import { createBusiness, uniqueSlug } from "./support/workspace";

// Checkout settings (docs/specs/M4-orders.md, tickets 3 and 5): the owner reaches
// them from the sidebar and the Overview step, which is done once they are saved.

test("an owner sets up checkout from the Overview", async ({ page, context, baseURL }) => {
  await signIn(context, await createUser("Checkout Setup"), baseURL!);
  const slug = uniqueSlug("setup");
  await createBusiness(page, "Setup Traders", slug);
  await page.goto(`/w/${slug}`);
  await page.getByRole("link", { name: "Set up checkout" }).click();
  await expect(page.getByRole("heading", { name: "Checkout", level: 1 })).toBeVisible();
  await expect(
    page.getByRole("navigation", { name: "Workspace" }).getByRole("link", { name: "Checkout" }),
  ).toHaveAttribute("aria-current", "page");
  await expectAccessible(page);
  await page.getByRole("button", { name: "Save checkout" }).click();
  await expect(page.getByText("Checkout saved").first()).toBeVisible();

  await page.goto(`/w/${slug}`);
  await expect(page.getByText("Set up checkout, done", { exact: false })).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Set up checkout" })).toHaveCount(0);
});
