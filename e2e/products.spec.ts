import { expect, test } from "@playwright/test";
import { expectAccessible } from "./support/axe";
import { seedProducts } from "./support/catalog";
import { createUser, signIn } from "./support/supabase";
import { createBusiness, uniqueSlug } from "./support/workspace";

test("the products list finds, filters and pages through products", async ({
  page,
  context,
  baseURL,
}) => {
  await signIn(context, await createUser("Ruwan Owner"), baseURL!);
  const slug = uniqueSlug("ruwan");
  await createBusiness(page, "Ruwan Imports", slug);

  // A new business starts with no products.
  await page.getByRole("link", { name: "Products" }).first().click();
  await expect(page.getByRole("heading", { name: "No products yet" })).toBeVisible();
  await expectAccessible(page);

  await seedProducts(slug, [
    { name: "Power bank 20,000 mAh", sku: "PWB-20000", price: 579_000, stock: 300 },
    { name: "PD wall charger 33 W", sku: "CHR-PD-33W", price: 399_000, stock: 3 },
    { name: "Bluetooth speaker", sku: "SPK-BT-10W", price: 699_000, stock: 0, hidden: true },
    ...Array.from({ length: 27 }, (_, index) => ({
      name: `Screen protector ${index + 1}`,
      sku: `SCR-${index + 1}`,
      price: 49_000,
    })),
  ]);
  await page.reload();

  const totals = page.getByRole("list", { name: "Totals" });
  await expect(totals).toContainText("Products30");
  await expect(totals).toContainText("Low stock1");
  await expect(totals).toContainText("Out of stock1");
  await expect(page.getByText("Showing 1–25 of 30 products")).toBeVisible();
  await expectAccessible(page);

  // Search by SKU.
  await page.getByRole("searchbox", { name: "Search products" }).fill("chr-pd");
  await expect(page.getByText("Showing 1–1 of 1 product")).toBeVisible();
  await expect(page.getByText("PD wall charger 33 W").first()).toBeVisible();

  // Filters combine with the search, and a miss offers to clear them.
  await page.getByLabel("Status").selectOption("hidden");
  await expect(page.getByRole("heading", { name: "No products match" })).toBeVisible();
  await page.getByRole("link", { name: "Clear filters" }).click();
  await expect(page.getByText("Showing 1–25 of 30 products")).toBeVisible();

  await page.getByLabel("Stock").selectOption("out");
  await expect(page.getByText("Showing 1–1 of 1 product")).toBeVisible();
  await expect(page.getByText("Bluetooth speaker").first()).toBeVisible();
  await page.getByLabel("Stock").selectOption("");

  // The second page holds the rest.
  await page.getByRole("link", { name: "Next page" }).click();
  await expect(page.getByText("Showing 26–30 of 30 products")).toBeVisible();
  await expect(page.getByText("Page 2 of 2")).toBeVisible();
});

test("a product is added with variants, edited and deleted", async ({ page, context, baseURL }) => {
  await signIn(context, await createUser("Sachini Staff"), baseURL!);
  const slug = uniqueSlug("sachini");
  await createBusiness(page, "Sachini Textiles", slug);
  await page.goto(`/w/${slug}/products`);

  // Add a T-shirt in two sizes.
  await page.getByRole("link", { name: "Add product" }).click();
  const panel = page.getByRole("dialog", { name: "Add product" });
  await panel.getByRole("button", { name: "Add product" }).click();
  await expect(panel.getByText("Enter a product name.")).toBeVisible();
  await panel.getByLabel("Name", { exact: true }).fill("Classic T-shirt");
  await panel.getByLabel("This product has options").check();
  await panel.getByLabel("Option 1").fill("Size");
  await panel.getByLabel("Size", { exact: true }).fill("S");
  await panel.getByLabel("Price for one piece (Rs)").fill("1,500");
  await panel.getByRole("button", { name: "Add variant" }).click();
  await panel.getByLabel("Size", { exact: true }).nth(1).fill("M");
  await panel.getByLabel("Price for one piece (Rs)").nth(1).fill("1650.50");
  await panel.getByLabel("Stock", { exact: true }).nth(1).fill("3");
  await expectAccessible(page);
  await panel.getByRole("button", { name: "Add product" }).click();
  await expect(panel).toBeHidden();
  await expect(page.getByText("Showing 1–1 of 1 product")).toBeVisible();
  await expect(page.getByText("Rs 1,500 – Rs 1,650.50").first()).toBeVisible();

  // Edit: SKUs were made from the name and options.
  await page.getByRole("link", { name: "Classic T-shirt" }).first().click();
  const edit = page.getByRole("dialog", { name: "Edit product" });
  await expect(edit.getByLabel("SKU", { exact: true }).first()).toHaveValue("CLASSIC-T-SHIRT-S");
  await edit.getByLabel("Name", { exact: true }).fill("Classic tee");
  await edit.getByRole("button", { name: "Save product" }).click();
  await expect(edit).toBeHidden();
  await expect(page.getByRole("link", { name: "Classic tee" }).first()).toBeVisible();

  // Delete after confirming.
  await page.getByRole("button", { name: "Actions for Classic tee" }).first().click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Delete product" }).click();
  await expect(page.getByRole("heading", { name: "No products yet" })).toBeVisible();
});
