import { expect, test } from "@playwright/test";
import { expectAccessible } from "./support/axe";
import { createUser, signIn } from "./support/supabase";
import { createBusiness, uniqueSlug } from "./support/workspace";

test("an owner creates, edits and deletes price lists", async ({ page, context, baseURL }) => {
  await signIn(context, await createUser("Price Owner"), baseURL!);
  const slug = uniqueSlug("prices");
  await createBusiness(page, "Priced Traders", slug);

  // The Overview asks for a price list until the business has one besides Retail.
  await page.getByRole("link", { name: "Add price list" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Price lists" })).toBeVisible();
  const lists = page.getByRole("list", { name: "Price lists" });
  await expect(lists.getByRole("listitem")).toHaveCount(1);
  await expect(lists).toContainText("Retail");
  await expect(page.getByText("No trade price lists yet")).toBeVisible();
  await expectAccessible(page);

  // A percentage list, with a mistake first.
  await page.getByRole("button", { name: "New price list" }).click();
  const dialog = page.getByRole("dialog", { name: "New price list" });
  await dialog.getByLabel("Name").fill("Wholesale");
  await dialog.getByLabel("Label for buyers").fill("Wholesale price");
  await dialog.getByRole("radio", { name: "Percentage off Retail" }).check();
  await dialog.getByLabel("Percentage off", { exact: true }).fill("120");
  await dialog.getByRole("button", { name: "Add price list" }).click();
  await expect(dialog.getByText("Enter a percentage from 0.01 to 99.99.")).toBeVisible();
  await dialog.getByLabel("Percentage off", { exact: true }).fill("20");
  await expect(dialog.getByText("A Rs 1,000 product shows at Rs 800.")).toBeVisible();
  await dialog.getByRole("checkbox", { name: /^Show Retail crossed out/ }).check();
  await expectAccessible(page);
  await dialog.getByRole("button", { name: "Add price list" }).click();
  await expect(page.getByText("Price list added").first()).toBeVisible();
  await expect(lists.getByRole("listitem")).toHaveCount(2);
  await expect(lists).toContainText("20 % off Retail · Retail crossed out");

  // An entered-prices list; Retail and duplicate names are refused.
  await page.getByRole("button", { name: "New price list" }).click();
  // The dialog starts empty again.
  await expect(dialog.getByLabel("Name")).toHaveValue("");
  await expect(dialog.getByLabel("Label for buyers")).toHaveValue("");
  await expect(dialog.getByRole("radio", { name: "Entered prices" })).toBeChecked();
  await dialog.getByLabel("Name").fill("retail");
  await dialog.getByRole("button", { name: "Add price list" }).click();
  await expect(
    dialog.getByText("Retail is your standard list. Choose another name."),
  ).toBeVisible();
  await dialog.getByLabel("Name").fill("wholesale");
  await dialog.getByRole("button", { name: "Add price list" }).click();
  await expect(dialog.getByText("A price list with this name already exists.")).toBeVisible();
  await dialog.getByLabel("Name").fill("Reseller");
  await dialog.getByRole("button", { name: "Add price list" }).click();
  await expect(lists.getByRole("listitem")).toHaveCount(3);
  await expect(lists.getByRole("listitem").nth(1)).toContainText("Reseller");
  await expect(lists.getByRole("listitem").nth(1)).toContainText("Entered prices");

  // Edit keeps the saved values and changes the rule.
  await page.getByRole("button", { name: "Actions for Wholesale" }).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  const edit = page.getByRole("dialog", { name: "Edit Wholesale" });
  await expect(edit.getByLabel("Percentage off", { exact: true })).toHaveValue("20");
  await edit.getByLabel("Percentage off", { exact: true }).fill("12.5");
  await edit.getByRole("button", { name: "Save price list" }).click();
  await expect(page.getByText("Price list saved").first()).toBeVisible();
  await expect(lists).toContainText("12.5 % off Retail");

  // Delete asks first.
  await page.getByRole("button", { name: "Actions for Reseller" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  const remove = page.getByRole("dialog", { name: "Delete Reseller?" });
  await expect(remove.getByRole("button", { name: "Keep price list" })).toBeFocused();
  await remove.getByRole("button", { name: "Delete price list" }).click();
  await expect(page.getByText("Price list deleted").first()).toBeVisible();
  await expect(lists.getByRole("listitem")).toHaveCount(2);

  await page.goto(`/w/${slug}`);
  await expect(page.getByText("Create a price list, done", { exact: false })).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Add price list" })).toHaveCount(0);
});
