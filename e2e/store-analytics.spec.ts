import { expect, test } from "@playwright/test";
import { countStoreEvents, seedProducts } from "./support/catalog";
import { createUser, signIn } from "./support/supabase";
import { createBusiness, uniqueSlug } from "./support/workspace";

const phone =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

test("a guest visit counts once with each product view; bots and the owner do not count", async ({
  browser,
  page,
  context,
  baseURL,
}) => {
  await signIn(context, await createUser("Analytics Owner"), baseURL!);
  const slug = uniqueSlug("count");
  await createBusiness(page, "Counted Traders", slug);
  await seedProducts(slug, [
    { name: "Desk lamp", sku: "LMP-1", price: 450_000 },
    { name: "Floor lamp", sku: "LMP-2", price: 950_000 },
  ]);

  // The owner looking at their own store is not counted.
  await page.goto(`/${slug}`);
  await expect(page.getByRole("heading", { name: "New arrivals" })).toBeVisible();

  const guestContext = await browser.newContext({ userAgent: phone });
  const guest = await guestContext.newPage();
  await guest.goto(`/${slug}`);
  // Next keeps the previous page mounted but hidden after a client navigation,
  // so links are looked up inside the products list.
  const allProducts = guest.getByRole("region", { name: "All products" });
  await guest
    .getByRole("navigation", { name: "Store", exact: true })
    .getByRole("link", { name: "Products" })
    .click();
  await allProducts.getByRole("link", { name: "Desk lamp", exact: true }).click();
  await expect(guest.getByRole("heading", { level: 2, name: "Desk lamp" })).toBeVisible();
  await guest.getByRole("link", { name: "All products" }).click();
  await allProducts.getByRole("link", { name: "Floor lamp", exact: true }).click();
  await expect(guest.getByRole("heading", { level: 2, name: "Floor lamp" })).toBeVisible();
  await expect.poll(() => countStoreEvents(slug)).toEqual({ visit: 1, product_view: 2 });
  await guestContext.close();

  // Crawlers are not counted. (The desktop project sends a normal Chrome user
  // agent, so the bot names itself here.)
  const botContext = await browser.newContext({
    userAgent: "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
  });
  const bot = await botContext.newPage();
  await bot.goto(`/${slug}`);
  await expect(bot.getByRole("heading", { name: "New arrivals" })).toBeVisible();
  await bot.waitForTimeout(500);
  await botContext.close();
  expect(await countStoreEvents(slug)).toEqual({ visit: 1, product_view: 2 });
});
