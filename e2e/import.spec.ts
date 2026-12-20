import { expect, test } from "@playwright/test";
import { expectAccessible } from "./support/axe";
import { seedProducts } from "./support/catalog";
import { createUser, signIn } from "./support/supabase";
import { createBusiness, uniqueSlug } from "./support/workspace";

const csv = [
  "Item code,Item,MRP,Qty",
  "PWB-20000,Power bank 20000 mAh,5790,300",
  "PWB-20000,Power bank copy,5790,300",
  "CHR-PD-33W,PD wall charger,4100,3",
  ",Phone stand,1250.50,20",
  "LAMP-1,Desk lamp,,5",
].join("\n");

test("an import file is matched, previewed and saved", async ({ page, context, baseURL }) => {
  await signIn(context, await createUser("Kasun Owner"), baseURL!);
  const slug = uniqueSlug("kasun");
  await createBusiness(page, "Kasun Distributors", slug);
  await seedProducts(slug, [
    { name: "Power bank 20000 mAh", sku: "PWB-20000", price: 579_000, stock: 300 },
    { name: "PD wall charger", sku: "CHR-PD-33W", price: 399_000, stock: 3 },
  ]);

  await page.goto(`/w/${slug}/products`);
  await page.getByRole("link", { name: "Import" }).click();
  await expect(page.getByRole("heading", { name: "Choose a file" })).toBeVisible();
  await expectAccessible(page);

  await page.getByLabel("Choose file").setInputFiles({
    name: "stock.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(csv),
  });
  await expect(page.getByRole("heading", { name: "Match your columns" })).toBeVisible();
  await expect(page.getByLabel("Product name (required)")).toHaveValue("1");
  await expect(page.getByLabel("Retail price")).toHaveValue("2");
  await expectAccessible(page);

  await page.getByRole("button", { name: "Check rows" }).click();
  const totals = page.getByRole("list", { name: "Preview totals" });
  await expect(totals).toContainText("1New");
  await expect(totals).toContainText("1Updated");
  await expect(totals).toContainText("1No change");
  await expect(totals).toContainText("2Errors");
  await expect(page.getByText("SKU PWB-20000 is already used on row 2.")).toBeVisible();
  await expect(page.getByText("Add a Retail price for this new product.")).toBeVisible();
  await expectAccessible(page);

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download error report" }).click();
  expect((await download).suggestedFilename()).toBe("stock-errors.csv");

  await page.getByRole("button", { name: "Import 2 rows" }).click();
  await expect(page.getByText("Import finished. 1 added, 1 updated.")).toBeVisible();
  await expect(page.getByRole("list", { name: "Import totals" })).toContainText("2Errors");
  await expectAccessible(page);

  await page.getByRole("link", { name: "View products" }).click();
  await expect(page.getByText("Showing 1–3 of 3 products")).toBeVisible();
  await expect(page.getByText("PHONE-STAND").first()).toBeVisible();
  await expect(page.getByText("Rs 4,100").first()).toBeVisible();
});
