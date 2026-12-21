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
