import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { createUser, signIn } from "./support/supabase";
import { createBusiness, uniqueSlug } from "./support/workspace";

// The M1 acceptance file: 2,000 rows with variants, categories, image links and
// exactly 20 deliberate errors (10 bad prices, 10 repeated SKUs).
function sampleCatalogue() {
  const lines = ["SKU,Name,Category,Price,Stock,Option 1 name,Option 1 value,Image URL"];
  const categories = ["Cables", "Chargers", "Audio", "Cases", "Wearables"];
  for (let index = 0; index < 1_200; index += 1) {
    const sku = index >= 1_190 ? `ITEM-${index - 1_190}` : `ITEM-${index}`; // 10 repeats
    const price = index >= 1_000 && index < 1_010 ? "abc" : String(100 + index); // 10 bad
    lines.push(
      `${sku},Item ${index},${categories[index % 5]},${price},${index % 50},,,https://images.example.com/item-${index}.jpg`,
    );
  }
  for (let index = 0; index < 400; index += 1) {
    for (const size of ["S", "M"]) {
      lines.push(`SHIRT-${index}-${size},Shirt ${index},Clothing,1500.50,10,Size,${size},`);
    }
  }
  return lines.join("\n");
}

test("a 2,000-row catalogue imports with exactly its 20 errors", async ({
  page,
  context,
  baseURL,
}) => {
  test.setTimeout(240_000);
  await signIn(context, await createUser("Large Import Owner"), baseURL!);
  const slug = uniqueSlug("large");
  await createBusiness(page, "Large Imports", slug);

  await page.goto(`/w/${slug}/products/import`);
  // A file picked before the page hydrates is ignored, so pick it again until
  // the wizard moves on.
  const file = {
    name: "catalogue.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(sampleCatalogue()),
  };
  const mapping = page.getByRole("heading", { name: "Match your columns" });
  await expect(async () => {
    if (!(await mapping.isVisible())) {
      await page.getByLabel("Choose file").setInputFiles(file, { timeout: 2_000 });
    }
    await expect(mapping).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
  await page.getByRole("button", { name: "Check rows" }).click();
  const totals = page.getByRole("list", { name: "Preview totals" });
  await expect(totals).toContainText("1,980New", { timeout: 120_000 });
  await expect(totals).toContainText("20Errors");

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download error report" }).click();
  const report = await readFile((await (await download).path())!, "utf8");
  const reportRows = report.trim().split(/\r?\n/).slice(1);
  expect(reportRows).toHaveLength(20);
  for (const index of [1_000, 1_009, 1_190, 1_199]) {
    expect(report).toContain(`"Item ${index}"`);
  }

  const started = Date.now();
  await page.getByRole("button", { name: "Import 1,980 rows" }).click();
  await expect(page.getByText("Import finished. 1,980 added, 0 updated.")).toBeVisible({
    timeout: 120_000,
  });
  expect(Date.now() - started).toBeLessThan(120_000);

  await page.getByRole("link", { name: "View products" }).click();
  await expect(page.getByText("Showing 1–25 of 1,580 products")).toBeVisible();
});
