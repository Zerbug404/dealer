import { expect, test } from "@playwright/test";
import { expectAccessible } from "./support/axe";
import { createUser, signIn } from "./support/supabase";
import { createBusiness, uniqueSlug } from "./support/workspace";

// Billing settings (docs/specs/M5-billing.md, ticket 3): owners choose what bills
// are called, turn VAT on with a rate and number, and add a footer note.

test("an owner saves billing settings", async ({ page, context, baseURL }) => {
  await signIn(context, await createUser("Billing Owner"), baseURL!);
  const slug = uniqueSlug("billing");
  await createBusiness(page, "Billing Traders", slug);
  await page.goto(`/w/${slug}/settings/bills`);
  await expect(page.getByRole("heading", { name: "Billing" })).toBeVisible();

  await page.getByLabel("Document name").selectOption("invoice");
  await page.getByRole("checkbox", { name: /^Add VAT/ }).check();
  await expect(page.getByLabel("VAT rate (%)")).toHaveValue("18");
  await expect(page.getByText("Usually 18.")).toBeVisible();
  await page.getByRole("button", { name: "Save billing" }).click();
  await expect(page.getByText("Enter your VAT registration number.")).toBeVisible();
  await expect(page.getByLabel("VAT registration number")).toBeFocused();

  await page.getByLabel("VAT registration number").fill("123456789-7000");
  await page.getByLabel("VAT rate (%)").fill("12.5");
  await page.getByLabel(/^Note at the end of every bill/).fill("Bank: BOC 123");
  await expectAccessible(page);
  await page.getByRole("button", { name: "Save billing" }).click();
  await expect(page.getByText("Billing saved").first()).toBeVisible();

  await page.reload();
  await expect(page.getByLabel("Document name")).toHaveValue("invoice");
  await expect(page.getByLabel("VAT rate (%)")).toHaveValue("12.5");
  await expect(page.getByLabel("VAT registration number")).toHaveValue("123456789-7000");
  await expect(page.getByLabel(/^Note at the end of every bill/)).toHaveValue("Bank: BOC 123");
});
