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
  await expect(panel.getByLabel("Option 1")).toHaveValue("Size");
  // Values are typed once: one with Enter, one just typed.
  const sizes = panel.getByLabel("Size values");
  await sizes.fill("S");
  await sizes.press("Enter");
  await sizes.fill("M");
  await panel.getByLabel("Price (Rs)").first().fill("1,500");
  await panel.getByRole("group", { name: "M", exact: true }).getByLabel("Stock").fill("3");
  await panel.getByRole("button", { name: "Use Rs 1,500 for all" }).click();
  await panel.getByRole("group", { name: "M", exact: true }).getByLabel("Price").fill("1650.50");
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

  // Correcting a value keeps its SKU. A second option gives every combination.
  await page.getByRole("link", { name: "Classic tee" }).first().click();
  // A value still being typed is not lost without asking.
  await edit.getByLabel("Size values").fill("XL");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Discard your changes?" })).toBeVisible();
  await page.getByRole("button", { name: "Discard", exact: true }).click();
  await page.getByRole("link", { name: "Classic tee" }).first().click();
  await edit.getByLabel("Size: S", { exact: true }).fill("Small");
  await edit.getByLabel("Size: S", { exact: true }).press("Enter");
  await edit.getByRole("button", { name: "Add another option" }).click();
  await edit.getByLabel("Colour values").fill("Red, Black");
  await edit.getByLabel("Colour values").press("Enter");
  await expect(edit.getByRole("heading", { name: "4 combinations" })).toBeVisible();
  const row = (name: string) => edit.getByRole("group", { name, exact: true });
  await expect(row("Small / Red").getByLabel("SKU")).toHaveValue("CLASSIC-T-SHIRT-S");
  await expect(row("Small / Black").getByLabel("SKU")).toHaveValue("");
  // Taking a value away can be undone.
  await edit.getByRole("button", { name: "Remove Black" }).click();
  await expect(edit.getByText("Black removed, with 2 combinations.")).toBeVisible();
  await expect(edit.getByRole("button", { name: "Undo", exact: true })).toBeFocused();
  // What was typed since then stays, and a refused value goes back into its box.
  await row("M / Red").getByLabel("Stock").fill("9");
  await edit.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(row("M / Red").getByLabel("Stock")).toHaveValue("9");
  await expect(row("M / Black")).toBeVisible();
  const long = "A colour name that is far too long to be a real colour";
  await edit.getByLabel("Colour values").fill(long);
  await edit.getByLabel("Colour values").press("Enter");
  await expect(edit.getByText("Use 50 characters or fewer for a value.")).toBeVisible();
  await expect(edit.getByLabel("Colour values")).toHaveValue(long);
  await edit.getByLabel("Colour values").fill("");
  await expect(edit.getByRole("heading", { name: "4 combinations" })).toBeVisible();
  // One combination that is not sold.
  await edit.getByRole("button", { name: "More for M / Black" }).click();
  await edit.getByRole("button", { name: "Remove this combination" }).click();
  await expect(edit.getByText("1 combination of these values is not sold.")).toBeVisible();
  // The new one has no price yet, and the form says where.
  await edit.getByRole("button", { name: "Save product" }).click();
  await expect(row("Small / Black").getByLabel("Price (Rs)")).toBeFocused();
  await row("Small / Black").getByLabel("Price (Rs)").fill("1700");
  await row("Small / Black").getByRole("button", { name: /More/ }).click();
  // Low stock: a field behind More stays open while its error is corrected.
  await row("Small / Black").getByLabel("Low stock at").fill("few");
  await row("Small / Black").getByRole("button", { name: /Less/ }).click();
  await edit.getByRole("button", { name: "Save product" }).click();
  await expect(row("Small / Black").getByLabel("Low stock at")).toBeFocused();
  await row("Small / Black").getByLabel("Low stock at").fill("5");
  await expect(row("Small / Black").getByLabel("Low stock at")).toHaveValue("5");
  await row("Small / Black").getByLabel("Barcode").fill("4791234567890");
  await expectAccessible(page);
  await edit.getByRole("button", { name: "Save product" }).click();
  await expect(edit).toBeHidden();
  await expect(page.getByText("Rs 1,500 – Rs 1,700").first()).toBeVisible();

  // Delete after confirming.
  await page.getByRole("button", { name: "Actions for Classic tee" }).first().click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Delete product" }).click();
  await expect(page.getByRole("heading", { name: "No products yet" })).toBeVisible();
});
