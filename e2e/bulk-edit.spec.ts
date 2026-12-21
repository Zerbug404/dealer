import { expect, test } from "@playwright/test";
import { expectAccessible } from "./support/axe";
import { seedProducts } from "./support/catalog";
import { createUser, signIn } from "./support/supabase";
import { createBusiness, uniqueSlug } from "./support/workspace";

test("selected products are changed and deleted in bulk", async ({ page, context, baseURL }) => {
  await signIn(context, await createUser("Ruwan Owner"), baseURL!);
  const slug = uniqueSlug("ruwan");
  await createBusiness(page, "Ruwan Stores", slug);
  await seedProducts(slug, [
    { name: "Power bank 20000 mAh", sku: "PWB-20000", price: 500_000, stock: 300 },
    { name: "PD wall charger", sku: "CHR-PD-33W", price: 400_000, stock: 3 },
    { name: "Phone stand", sku: "PHONE-STAND", price: 125_050, stock: 20 },
  ]);

  await page.goto(`/w/${slug}/products`);
  await page.getByRole("checkbox", { name: "Select Power bank 20000 mAh" }).first().check();
  await page.getByRole("checkbox", { name: "Select PD wall charger" }).first().check();
  const bar = page.getByRole("region", { name: "Selected products" });
  await expect(bar).toContainText("2 selected");
  await expectAccessible(page);

  await bar.getByRole("button", { name: "Edit selected" }).click();
  await page.getByRole("menuitem", { name: "Change Retail price by percentage" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "Change" }).selectOption("lower");
  await dialog.getByRole("textbox", { name: "Percentage" }).fill("10");
  await expectAccessible(page);
  await dialog.getByRole("button", { name: "Apply to 2 products" }).click();
  await expect(page.getByText("Updated 2 products").first()).toBeVisible();
  await expect(page.getByText("Rs 4,500").first()).toBeVisible();
  await expect(page.getByText("Rs 3,600").first()).toBeVisible();
  await expect(page.getByText("Rs 1,250.50").first()).toBeVisible();

  await page.getByRole("checkbox", { name: "Select all products on this page" }).first().check();
  await bar.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("dialog")).toContainText("Delete 3 products?");
  await expect(page.getByRole("button", { name: "Keep products" })).toBeFocused();
  await page.getByRole("button", { name: "Delete 3 products" }).click();
  await expect(page.getByText("Deleted 3 products").first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "No products yet" })).toBeVisible();
});
