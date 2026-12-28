import { expect, test } from "@playwright/test";
import { expectAccessible } from "./support/axe";
import { addStaff, seedGuestOrder, seedProductPhoto, seedProducts } from "./support/catalog";
import { createUser, signIn } from "./support/supabase";
import { createBusiness, uniqueSlug } from "./support/workspace";

// Release 8 of the quality plan: orders to confirm come first on the Overview, and the
// products list shows photos, with the first product on a phone's first screen.

const pixel = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

test("the Overview starts with the orders to confirm, for owners and staff", async ({
  page,
  context,
  browser,
  baseURL,
}) => {
  test.slow();
  await signIn(context, await createUser("Nimal Perera"), baseURL!);
  const slug = uniqueSlug("confirm");
  await createBusiness(page, "Confirm Traders", slug);
  await seedProducts(slug, [{ name: "Ceylon tea", sku: "TEA-1", price: 125_000, stock: 50 }]);
  for (let index = 0; index < 6; index += 1) await seedGuestOrder(slug, "Ceylon tea");
  const staff = await createUser("Kamala Silva");
  await addStaff(slug, staff.id);

  await page.goto(`/w/${slug}`);
  const main = page.getByRole("main");
  const heading = main.getByRole("heading", { name: "Orders to confirm" });
  await expect(heading).toBeVisible();
  await expect(main.getByText("The newest 5 of 6")).toBeVisible();
  await expect(main.getByRole("link", { name: /^Review order/ })).toHaveCount(5);
  // The card replaces the short link; the figures come after it.
  await expect(main.getByRole("link", { name: "6 pending orders" })).toHaveCount(0);
  const figures = main.getByText("Active products", { exact: true });
  expect((await heading.boundingBox())!.y).toBeLessThan((await figures.boundingBox())!.y);
  await expectAccessible(page);
  await main.getByRole("link", { name: /^Review order [A-Z]{2}-00006$/ }).click();
  await expect(page.getByRole("dialog", { name: /^Order [A-Z]{2}-00006$/ })).toBeVisible();

  // Staff may answer orders, so they get the card, and still nothing owners alone may do.
  const staffContext = await browser.newContext({ viewport: { width: 360, height: 780 } });
  await signIn(staffContext, staff, baseURL!);
  const staffPage = await staffContext.newPage();
  await staffPage.goto(`/w/${slug}`);
  await expect(staffPage.getByRole("link", { name: /^Review order/ })).toHaveCount(5);
  await expect(staffPage.getByRole("link", { name: "Create price list" })).toHaveCount(0);
  await expect(staffPage.getByText(/setup steps? left/)).toHaveCount(0);
  await expectAccessible(staffPage);
  await staffPage.getByRole("link", { name: "View all orders to confirm" }).click();
  await expect(staffPage).toHaveURL(new RegExp(`/w/${slug}/orders$`));
  await staffContext.close();
});

test("the products list shows photos, and products start on a phone's first screen", async ({
  page,
  context,
  baseURL,
}) => {
  test.slow();
  await signIn(context, await createUser("Nimal Perera"), baseURL!);
  const slug = uniqueSlug("photos");
  await createBusiness(page, "Photo Traders", slug);
  await seedProducts(slug, [
    { name: "Ceylon tea", sku: "TEA-1", price: 125_000, stock: 50 },
    { name: "Coconut oil", sku: "OIL-1", price: 98_000 },
    { name: "Cinnamon", sku: "CIN-1", price: 45_000 },
  ]);
  await seedProductPhoto(slug, "Ceylon tea");
  await seedProductPhoto(slug, "Coconut oil");
  // The first photo loads and the second does not.
  let served = 0;
  await context.route(/\/_next\/image\?.*product-images/, (route) =>
    served++ === 0
      ? route.fulfill({ contentType: "image/png", body: pixel })
      : route.fulfill({ status: 402 }),
  );

  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto(`/w/${slug}/products`);
  const rows = page
    .getByRole("main")
    .getByRole("listitem")
    .filter({ hasText: /TEA-1|OIL-1|CIN-1/ });
  await expect(rows).toHaveCount(3);
  // One of the two photos stays; the failed one and the product without one show the icon.
  await expect(rows.locator("img")).toHaveCount(1);
  // The bar at the bottom of the screen starts at about 716 px.
  const name = (await rows.first().getByRole("link", { name: "Ceylon tea" }).boundingBox())!;
  expect(name.y + name.height).toBeLessThan(716);
  await expectAccessible(page);
});
