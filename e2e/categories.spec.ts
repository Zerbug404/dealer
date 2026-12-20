import { expect, test } from "@playwright/test";
import { expectAccessible } from "./support/axe";
import { createUser, signIn } from "./support/supabase";
import { createBusiness, uniqueSlug } from "./support/workspace";

test("categories can be added, renamed, reordered and deleted", async ({
  page,
  context,
  baseURL,
}) => {
  await signIn(context, await createUser("Nadee Owner"), baseURL!);
  const slug = uniqueSlug("nadee");
  await createBusiness(page, "Nadee Traders", slug);

  await page.getByRole("link", { name: "Products" }).first().click();
  await page.getByRole("link", { name: "Categories" }).click();
  await expect(page.getByRole("heading", { name: "No categories yet" })).toBeVisible();
  await expectAccessible(page);

  const name = page.getByLabel("Name", { exact: true });
  for (const category of ["Cables", "Chargers", "Cases"]) {
    await name.fill(category);
    await page.getByRole("button", { name: "Add category" }).click();
    await expect(page.getByText(category, { exact: true })).toBeVisible();
  }
  await expect(page.getByText("3 categories")).toBeVisible();

  // Names are unique regardless of letter case.
  await name.fill("cables");
  await page.getByRole("button", { name: "Add category" }).click();
  await expect(page.getByText("A category with this name already exists.")).toBeVisible();

  const rows = page.getByRole("list", { name: "Categories" }).getByRole("listitem");
  await page.getByRole("button", { name: "Move Cases up" }).click();
  await expect(rows.nth(1)).toContainText("Cases");
  await expect(page.getByRole("button", { name: "Move Cases up" })).toBeFocused();
  await expectAccessible(page);

  await page.getByRole("button", { name: "Actions for Chargers" }).click();
  await page.getByRole("menuitem", { name: "Rename" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name").fill("Wall chargers");
  await dialog.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByText("Wall chargers", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Actions for Cables" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await expect(page.getByRole("button", { name: "Keep category" })).toBeFocused();
  await page.getByRole("button", { name: "Delete category" }).click();
  await expect(page.getByText("2 categories")).toBeVisible();
  await expect(page.getByText("Cables", { exact: true })).toHaveCount(0);
});
