import { expect, test } from "@playwright/test";
import { expectAccessible } from "./support/axe";
import {
  addStaff,
  giveOrderToBuyer,
  seedAnotherBusiness,
  seedGuestOrder,
  seedProducts,
  seedTradeAccess,
} from "./support/catalog";
import { createUser, signIn } from "./support/supabase";
import { createBusiness, uniqueSlug } from "./support/workspace";

// Release 7 of the quality plan: the Customers page shows what each customer ordered.

test("the customers table shows orders, total and last order, to owners of this store only", async ({
  page,
  context,
  browser,
  baseURL,
}) => {
  test.slow();
  await signIn(context, await createUser("Nimal Perera"), baseURL!);
  const slug = uniqueSlug("figures");
  const buyer = uniqueSlug("mart");
  await createBusiness(page, "Figure Traders", slug);
  await seedProducts(slug, [{ name: "Ceylon tea", sku: "TEA-1", price: 125_000 }]);
  await seedAnotherBusiness(slug, { name: "Lakmini Mart", slug: buyer, whatsapp: "+94777654321" });
  await seedTradeAccess(slug, buyer, "Wholesale");
  for (const status of ["confirmed", "confirmed", "pending"] as const)
    await giveOrderToBuyer(await seedGuestOrder(slug, "Ceylon tea"), buyer, status);
  await seedGuestOrder(slug, "Ceylon tea");

  await page.goto(`/w/${slug}/customers`);
  const table = page.getByRole("table", { name: "Trade customers" });
  const row = table.getByRole("row", { name: /Lakmini Mart/ });
  await expect(row.getByRole("cell", { name: "3", exact: true })).toBeVisible();
  // The pending order counts as an order, not as money.
  await expect(row.getByRole("cell", { name: "Rs 2,500", exact: true })).toBeVisible();
  await expectAccessible(page);

  // Another price list is saved on purpose, and the phone rows show it too.
  const list = "Price list for Lakmini Mart";
  await row.getByLabel(list).selectOption({ label: "Reseller" });
  await row.getByRole("button", { name: `Save price list for Lakmini Mart` }).click();
  await expect(page.getByText("Lakmini Mart moved to Reseller").first()).toBeVisible();
  await expect(row.getByRole("button", { name: /^Save price list/ })).toHaveCount(0);
  await page.setViewportSize({ width: 360, height: 780 });
  const card = page.getByRole("main").getByRole("listitem").filter({ hasText: "Lakmini Mart" });
  await expect(card.getByLabel(list).locator("option:checked")).toHaveText("Reseller");
  await expect(card.getByText("Rs 2,500", { exact: true })).toBeVisible();
  await expectAccessible(page);

  await page.goto(`/w/${slug}/customers?show=guests`);
  const guest = page.getByRole("main").getByRole("listitem").filter({ hasText: "Nimal Perera" });
  await expect(guest.getByText("Rs 0", { exact: true })).toBeVisible();
  await expectAccessible(page);

  // Staff and other businesses' owners get no page and no figures.
  const staff = await createUser("Kamala Silva");
  await addStaff(slug, staff.id);
  for (const person of [staff, await createUser("Other Owner")]) {
    const other = await browser.newContext();
    await signIn(other, person, baseURL!);
    const response = await other.request.get(`${baseURL}/w/${slug}/customers`);
    expect(await response.text()).not.toContain("Lakmini Mart");
    await other.close();
  }
});
