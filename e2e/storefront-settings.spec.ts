import { expect, test } from "@playwright/test";
import { expectAccessible } from "./support/axe";
import { seedProducts } from "./support/catalog";
import { createUser, signIn } from "./support/supabase";
import { createBusiness, uniqueSlug } from "./support/workspace";

test("an owner styles the store and buyers see it", async ({ page, context, browser, baseURL }) => {
  await signIn(context, await createUser("Storefront Owner"), baseURL!);
  const slug = uniqueSlug("style");
  await createBusiness(page, "Styled Traders", slug);
  await seedProducts(slug, [{ name: "Desk lamp", sku: "LMP-1", price: 450_000 }]);

  // The Overview asks the owner to style the store until they save once.
  const styleStep = page.getByRole("link", { name: "Style store" });
  await expect(styleStep).toBeVisible();
  await styleStep.click();
  await expect(page.getByRole("heading", { level: 1, name: "Storefront" })).toBeVisible();
  await expectAccessible(page);

  await page.getByText("Blue", { exact: true }).click();
  await page.getByLabel("Announcement text").fill("Open on Sundays");
  await page.getByRole("button", { name: "Move New arrivals up" }).click();
  await page.getByRole("checkbox", { name: /^Categories/ }).uncheck();
  // Banners are optional and off by default; turning them on with none shows nothing.
  await expect(page.getByLabel("Show banners on the store home")).not.toBeChecked();
  await expect(page.getByRole("button", { name: "Add banner" })).toBeVisible();
  await page.getByLabel("Show banners on the store home").check();
  await page.getByRole("button", { name: "Save storefront" }).click();
  await expect(page.getByText("Storefront saved").first()).toBeVisible();

  // The saved choices come back after a reload.
  await page.reload();
  await expect(page.getByLabel("Announcement text")).toHaveValue("Open on Sundays");
  await expect(page.getByRole("radio", { name: "Blue" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: /^Categories/ })).not.toBeChecked();
  await expect(page.getByLabel("Show banners on the store home")).toBeChecked();

  await page.goto(`/w/${slug}`);
  await expect(page.getByText("Style your store, done", { exact: false })).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Style store" })).toHaveCount(0);

  const guestContext = await browser.newContext();
  const guest = await guestContext.newPage();
  await guest.goto(`/s/${slug}`);
  await expect(guest.getByText("Open on Sundays")).toBeVisible();
  await expect(guest.locator('[data-accent="blue"]')).toHaveCount(1);
  await expect(guest.getByRole("heading", { name: "New arrivals" })).toBeVisible();
  await expect(guest.getByRole("region", { name: "Store banners" })).toHaveCount(0);
  await guestContext.close();
});
