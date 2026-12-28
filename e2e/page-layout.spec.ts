import { expect, test } from "@playwright/test";
import { seedGuestOrder, seedProducts } from "./support/catalog";
import { createUser, signIn } from "./support/supabase";
import { createBusiness, uniqueSlug } from "./support/workspace";

// One page layout (decision 0038): moving between menu items must not move the title,
// the page's buttons or the edges of its lists.

const pages = [
  "orders?status=all",
  "bills",
  "customers",
  "customers?show=guests",
  "customers?show=ended",
  "trade-requests",
  "products",
  "price-lists",
  "storefront",
  "checkout",
  "analytics",
  "purchases",
  "settings",
  "settings/bills",
  "team",
];
/** Pages whose first card is a list, which fills the page. */
const lists = [
  "orders?status=all",
  "bills",
  "customers",
  "customers?show=guests",
  "trade-requests",
  "purchases",
];

test("every seller page shares one layout", async ({ page, context, baseURL }) => {
  test.slow();
  await signIn(context, await createUser("Nimal Perera"), baseURL!);
  const slug = uniqueSlug("layout");
  await createBusiness(page, "Layout Traders", slug);
  await seedProducts(slug, [{ name: "Ceylon tea", sku: "TEA-1", price: 125000, stock: 12 }]);
  await seedGuestOrder(slug, "Ceylon tea");

  const main = page.getByRole("main");
  const title = main.getByRole("heading", { level: 1 });
  for (const path of pages) {
    await test.step(path, async () => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(`/w/${slug}/${path}`);
      await expect(title).toBeVisible();
      const top = (await title.boundingBox())!;
      // The menu is 264 px and the gutter 24 px; the bar above is 64 px and the page starts 32 px below.
      expect({ x: top.x, y: Math.round(top.y) }).toEqual({ x: 288, y: 96 });
      if (lists.includes(path)) {
        const card = (await main.locator(".rounded-lg.bg-surface").first().boundingBox())!;
        expect({ x: card.x, right: card.x + card.width }).toEqual({ x: 288, right: 1416 });
      }

      // On a small laptop the buttons still stand beside the title.
      await page.setViewportSize({ width: 1024, height: 768 });
      const action = main.getByRole("link", { name: "Add product" });
      if (path === "products") {
        const button = (await action.boundingBox())!;
        expect(button.y).toBeLessThan((await title.boundingBox())!.y + 60);
      }

      await page.setViewportSize({ width: 360, height: 780 });
      await page.reload();
      await expect(title).toBeVisible();
      const sideways = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(sideways).toBeLessThanOrEqual(0);
      const current = main.locator('nav [aria-current="page"]').first();
      if (await current.count()) await expect(current).toBeInViewport({ ratio: 1 });
    });
  }
});
