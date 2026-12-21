import { expect, test } from "@playwright/test";
import { expectAccessible } from "./support/axe";
import { seedProducts } from "./support/catalog";
import { createUser, signIn } from "./support/supabase";
import { createBusiness, uniqueSlug } from "./support/workspace";

test("a product gets an entered price in one list and the rule in another", async ({
  page,
  context,
  baseURL,
}) => {
  await signIn(context, await createUser("Lists Owner"), baseURL!);
  const slug = uniqueSlug("listprice");
  await createBusiness(page, "Listed Traders", slug);
  await seedProducts(slug, [
    { name: "Desk lamp", sku: "LMP-1", price: 450_000 },
    { name: "Floor fan", sku: "FAN-1", price: 800_000 },
  ]);

  // Two lists: entered prices, and 20 % off.
  await page.goto(`/w/${slug}/price-lists`);
  const dialog = page.getByRole("dialog", { name: "New price list" });
  for (const [name, percent] of [
    ["Reseller", ""],
    ["Wholesale", "20"],
  ] as const) {
    await page.getByRole("button", { name: "New price list" }).click();
    await dialog.getByLabel("Name").fill(name);
    if (percent) {
      await dialog.getByRole("radio", { name: "Percentage off Retail" }).check();
      await dialog.getByLabel("Percentage off", { exact: true }).fill(percent);
    }
    await dialog.getByRole("button", { name: "Add price list" }).click();
    await expect(dialog).toBeHidden();
  }

  await page.goto(`/w/${slug}/products`);
  await page.getByRole("link", { name: "Desk lamp" }).first().click();
  const edit = page.getByRole("dialog", { name: "Edit product" });
  await expect(edit.getByText("Leave empty to use Retail, Rs 4,500.")).toBeVisible();
  await expect(edit.getByText("Leave empty to use 20 % off Retail, Rs 3,600.")).toBeVisible();
  await expectAccessible(page);
  await edit.getByLabel("Reseller (Rs)").fill("abc");
  await edit.getByRole("button", { name: "Save product" }).click();
  await expect(edit.getByText("Enter a price.")).toBeVisible();
  await edit.getByLabel("Reseller (Rs)").fill("4,100");
  await edit.getByRole("button", { name: "Save product" }).click();
  await expect(edit).toBeHidden();

  // The entered price comes back; the empty list still shows its rule.
  await page.getByRole("link", { name: "Desk lamp" }).first().click();
  await expect(edit.getByLabel("Reseller (Rs)")).toHaveValue("4100");
  await expect(edit.getByText("Leave empty to use 20 % off Retail, Rs 3,600.")).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(edit).toBeHidden();

  // Price list columns, kept after a reload.
  await page.getByRole("button", { name: "Show prices" }).click();
  await page.getByRole("menuitemcheckbox", { name: "Reseller" }).click();
  await page.getByRole("menuitemcheckbox", { name: "Wholesale" }).click();
  await page.keyboard.press("Escape");
  await page.reload();
  const table = page.getByRole("table");
  await expect(table.getByRole("columnheader", { name: "Reseller" })).toBeVisible();
  const lamp = table.getByRole("row", { name: /Desk lamp/ });
  await expect(lamp).toContainText("Rs 4,100");
  await expect(lamp).toContainText("Rs 3,600");
  const fan = table.getByRole("row", { name: /Floor fan/ });
  await expect(fan).toContainText("Rs 8,000");
  await expect(fan).toContainText("Rs 6,400");
  await expectAccessible(page);

  // Only products with an entered Reseller price.
  await page.getByLabel("Price list").selectOption({ label: "Entered in Reseller" });
  await expect(page.getByText("Showing 1–1 of 1 product")).toBeVisible();
  await expect(table.getByRole("row", { name: /Floor fan/ })).toHaveCount(0);

  // The Price Lists page counts it.
  await page.goto(`/w/${slug}/price-lists`);
  await expect(page.getByRole("list", { name: "Price lists" })).toContainText(
    "Entered prices · 1 entered price",
  );
});

test("a list's prices change in bulk after a preview", async ({ page, context, baseURL }) => {
  await signIn(context, await createUser("Bulk Lists Owner"), baseURL!);
  const slug = uniqueSlug("bulkprice");
  await createBusiness(page, "Bulk Listed Traders", slug);
  await seedProducts(slug, [
    { name: "Desk lamp", sku: "LMP-1", price: 450_000 },
    { name: "Floor fan", sku: "FAN-1", price: 800_000 },
  ]);
  await page.goto(`/w/${slug}/price-lists`);
  await page.getByRole("button", { name: "New price list" }).click();
  const create = page.getByRole("dialog", { name: "New price list" });
  await create.getByLabel("Name").fill("Reseller");
  await create.getByRole("button", { name: "Add price list" }).click();
  await expect(create).toBeHidden();

  await page.goto(`/w/${slug}/products`);
  const bar = page.getByRole("region", { name: "Selected products" });
  const dialog = page.getByRole("dialog");
  await page.getByRole("checkbox", { name: "Select all products on this page" }).first().check();
  await bar.getByRole("button", { name: "Edit selected" }).click();
  await page.getByRole("menuitem", { name: "Set list price" }).click();
  await dialog.getByRole("combobox", { name: "Price list" }).selectOption({ label: "Reseller" });
  await dialog.getByRole("textbox", { name: "Price (Rs)" }).fill("3000");
  await dialog.getByRole("button", { name: "Preview changes" }).click();
  await expect(dialog.getByRole("status")).toContainText("2 prices will change");
  await expect(dialog.getByRole("row", { name: /Floor fan/ })).toContainText("Rs 8,000");
  await expect(dialog.getByRole("row", { name: /Floor fan/ })).toContainText("Rs 3,000");
  await expectAccessible(page);

  // Editing a value asks for a new preview before anything is saved.
  await dialog.getByRole("textbox", { name: "Price (Rs)" }).fill("3500");
  await expect(dialog.getByRole("button", { name: "Preview changes" })).toBeVisible();
  await dialog.getByRole("button", { name: "Preview changes" }).click();
  await dialog.getByRole("button", { name: "Apply to 2 prices" }).click();
  await expect(page.getByText("Updated 2 prices").first()).toBeVisible();

  // Lower only the entered prices by 10 %.
  await page.getByRole("checkbox", { name: "Select Desk lamp" }).first().check();
  await bar.getByRole("button", { name: "Edit selected" }).click();
  await page.getByRole("menuitem", { name: "Change list prices by percentage" }).click();
  await dialog.getByRole("combobox", { name: "Change" }).selectOption("lower");
  await dialog.getByRole("textbox", { name: "Percentage" }).fill("10");
  await dialog.getByRole("button", { name: "Preview changes" }).click();
  await expect(dialog.getByRole("status")).toContainText("1 price will change");
  await dialog.getByRole("button", { name: "Apply to 1 price" }).click();
  await expect(page.getByText("Updated 1 price").first()).toBeVisible();

  await page.getByRole("button", { name: "Show prices" }).click();
  await page.getByRole("menuitemcheckbox", { name: "Reseller" }).click();
  await page.keyboard.press("Escape");
  const table = page.getByRole("table");
  await expect(table.getByRole("row", { name: /Desk lamp/ })).toContainText("Rs 3,150");
  await expect(table.getByRole("row", { name: /Floor fan/ })).toContainText("Rs 3,500");
});

test("an import sets and removes prices in a list by column", async ({
  page,
  context,
  baseURL,
}) => {
  await signIn(context, await createUser("Import Lists Owner"), baseURL!);
  const slug = uniqueSlug("importprice");
  await createBusiness(page, "Imported Lists Traders", slug);
  await page.goto(`/w/${slug}/price-lists`);
  await page.getByRole("button", { name: "New price list" }).click();
  const create = page.getByRole("dialog", { name: "New price list" });
  await create.getByLabel("Name").fill("Reseller");
  await create.getByRole("button", { name: "Add price list" }).click();
  await expect(create).toBeHidden();

  await page.goto(`/w/${slug}/products/import`);
  const file = {
    name: "prices.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      ["SKU,Name,Price,Price: Reseller", "LMP-1,Desk lamp,4500,4100", "FAN-1,Floor fan,8000,"].join(
        "\n",
      ),
    ),
  };
  // A file picked before the page hydrates is lost, so pick it again until it shows.
  const mapping = page.getByRole("heading", { name: "Match your columns" });
  await expect(async () => {
    if (!(await mapping.isVisible())) {
      await page.getByLabel("Choose file").setInputFiles(file, { timeout: 2_000 });
    }
    await expect(mapping).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
  await expect(page.getByLabel("Price: Reseller")).toHaveValue("3");
  await expect(page.getByText("an empty cell keeps the current price")).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("button", { name: "Check rows" }).click();
  await page.getByRole("button", { name: "Import 2 rows" }).click();
  await expect(page.getByText("Import finished. 2 added, 0 updated.")).toBeVisible();

  await page.goto(`/w/${slug}/products`);
  await page.getByRole("link", { name: "Desk lamp" }).first().click();
  await expect(
    page.getByRole("dialog", { name: "Edit product" }).getByLabel("Reseller (Rs)"),
  ).toHaveValue("4100");
});
