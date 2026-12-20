import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { expectAccessible } from "./support/axe";
import { seedProducts } from "./support/catalog";
import { createUser, signIn } from "./support/supabase";
import { createBusiness, uniqueSlug } from "./support/workspace";

test("products export as CSV and Excel", async ({ page, context, baseURL }) => {
  await signIn(context, await createUser("Nadee Owner"), baseURL!);
  const slug = uniqueSlug("nadee");
  await createBusiness(page, "Nadee Traders", slug);
  await seedProducts(slug, [
    { name: "Power bank 20000 mAh", sku: "PWB-20000", price: 579_000, stock: 300 },
    { name: "PD wall charger", sku: "CHR-PD-33W", price: 399_000, stock: 3 },
  ]);

  await page.goto(`/w/${slug}/products`);
  await page.getByRole("button", { name: "Export" }).click();
  await expectAccessible(page);
  const csvDownload = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: "CSV (.csv)" }).click();
  const csv = await csvDownload;
  expect(csv.suggestedFilename()).toMatch(
    new RegExp(`^${slug}-products-\\d{4}-\\d{2}-\\d{2}\\.csv$`),
  );
  const text = await readFile((await csv.path())!, "utf8");
  expect(text).toContain('"PWB-20000"');
  expect(text).toContain('"5790"');
  await expect(page.getByText("Exported 2 products").first()).toBeVisible();

  await page.goto(`/w/${slug}/products?q=charger`);
  await page.getByRole("button", { name: "Export" }).click();
  const xlsxDownload = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: "Excel (.xlsx)" }).click();
  expect((await xlsxDownload).suggestedFilename()).toMatch(/\.xlsx$/);
  await expect(page.getByText("Exported 1 product").first()).toBeVisible();
});
