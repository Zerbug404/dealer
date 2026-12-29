import { expect, test } from "@playwright/test";
import { expectAccessible } from "./support/axe";
import { revokeTradeAccess, seedProducts, seedTradeAccess } from "./support/catalog";
import { createUser, signIn } from "./support/supabase";
import { plainText } from "./support/text";
import { createBusiness, uniqueSlug } from "./support/workspace";

// Trade prices reach only the approved buyer, on every store page, and never a guest
// (docs/specs/M3-pricing.md, ticket 10). Rs 1,000 at 20 % off is Rs 800.

/** Card or picker data for trade prices, as it appears in the page's inline payload. */
const tradeData = /\\?"trade\\?":\{/;

/** Dynamic store responses must never be stored by a browser or a CDN. */
function expectPrivate(headers: Record<string, string>) {
  expect(headers["cache-control"]).toMatch(/private/);
  expect(headers["cache-control"]).toMatch(/no-store/);
}

test("an approved buyer sees their prices on the store and a guest sees Retail", async ({
  browser,
  baseURL,
}) => {
  const sellerContext = await browser.newContext();
  const seller = await sellerContext.newPage();
  await signIn(sellerContext, await createUser("Price Seller"), baseURL!);
  const store = uniqueSlug("prices");
  await createBusiness(seller, "Lanka Lighting", store);
  await seedProducts(store, [
    { name: "Desk lamp", sku: "LMP-1", price: 100_000 },
    { name: "Floor lamp", sku: "LMP-2", price: 300_000 },
  ]);
  await sellerContext.close();

  const buyerContext = await browser.newContext({ viewport: { width: 360, height: 780 } });
  const buyer = await buyerContext.newPage();
  await signIn(buyerContext, await createUser("Price Buyer"), baseURL!);
  const buyerSlug = uniqueSlug("buyer");
  await createBusiness(buyer, "Galle Electric", buyerSlug);
  await seedTradeAccess(store, buyerSlug, "Wholesale");

  // Products: the buyer's price, the list label and Retail crossed out.
  const response = await buyer.goto(`/${store}/products`);
  expectPrivate(response!.headers());
  const desk = buyer.getByRole("article").filter({ hasText: "Desk lamp" });
  await expect(desk.getByText("Rs 800", { exact: true })).toBeVisible();
  await expect(desk.getByText("Wholesale price")).toBeVisible();
  await expect(desk.locator("s")).toHaveText(/Rs\s1,000/);
  // The row that invites to ask is for people without access.
  await expect(buyer.getByRole("link", { name: "Request pricing" })).toHaveCount(0);
  await expectAccessible(buyer);

  // Price filters and sort use the buyer's prices: Rs 800 to Rs 900 finds the desk lamp only.
  await buyer.goto(`/${store}/products?min=800&max=900&sort=price_desc`);
  await expect(buyer.getByRole("article")).toHaveCount(1);
  await expect(buyer.getByRole("article").getByText("Desk lamp")).toBeVisible();

  // Product page, reached by a client navigation whose data request is private too.
  await buyer.goto(`/${store}/products`);
  const productHref = await desk
    .getByRole("link", { name: "Desk lamp", exact: true })
    .getAttribute("href");
  // The navigation's own data request, not a prefetch: prefetches carry only the
  // static shell (Retail), which may be cached.
  const rsc = buyer.waitForResponse((r) => {
    const headers = r.request().headers();
    return (
      r.url().includes(productHref!) && headers["rsc"] === "1" && !headers["next-router-prefetch"]
    );
  });
  await desk.getByRole("link", { name: "Desk lamp", exact: true }).click();
  expectPrivate((await rsc).headers());
  await expect(buyer.getByRole("heading", { level: 2, name: "Desk lamp" })).toBeVisible();
  // Next keeps the previous page mounted but hidden after a client navigation.
  await expect(
    buyer.getByRole("article").filter({ visible: true }).getByText("Rs 800", { exact: true }),
  ).toBeVisible();
  await expect(buyer.getByText("Wholesale price").filter({ visible: true })).toBeVisible();

  expectPrivate((await buyer.request.get(productHref!)).headers());

  // Home.
  expectPrivate((await buyer.goto(`/${store}`))!.headers());
  await expect(buyer.getByText("Rs 2,400", { exact: true })).toBeVisible();
  await buyerContext.close();

  // A guest gets Retail, and the trade price and label appear nowhere in the page data.
  const guestContext = await browser.newContext();
  const guest = await guestContext.newPage();
  for (const path of [`/${store}`, `/${store}/products`, productHref!]) {
    const page = await guest.goto(path);
    const html = plainText(await page!.text());
    expect(html).not.toContain("Wholesale price");
    expect(html).not.toContain("Rs 800");
    expect(html).not.toMatch(tradeData);
  }
  await expect(guest.getByText("Rs 1,000", { exact: true }).first()).toBeVisible();
  await guestContext.close();
});

test("trade prices stay with one store and end when access does", async ({ browser, baseURL }) => {
  // Two stores with the same lamp at Rs 1,000. Only Lanka Lighting approves the buyer,
  // on its Reseller list with an entered price of Rs 650.
  const sellerContext = await browser.newContext();
  const seller = await sellerContext.newPage();
  await signIn(sellerContext, await createUser("Two Stores Seller"), baseURL!);
  const store = uniqueSlug("approver");
  await createBusiness(seller, "Lanka Lighting", store);
  await seedProducts(store, [{ name: "Desk lamp", sku: "LMP-1", price: 100_000 }]);
  await sellerContext.close();
  const otherContext = await browser.newContext();
  const other = await otherContext.newPage();
  await signIn(otherContext, await createUser("Other Seller"), baseURL!);
  const otherStore = uniqueSlug("other");
  await createBusiness(other, "Kandy Lamps", otherStore);
  await seedProducts(otherStore, [{ name: "Desk lamp", sku: "LMP-1", price: 100_000 }]);
  await otherContext.close();

  const buyerContext = await browser.newContext();
  const buyer = await buyerContext.newPage();
  await signIn(buyerContext, await createUser("Reseller Buyer"), baseURL!);
  const buyerSlug = uniqueSlug("reseller");
  await createBusiness(buyer, "Matara Electric", buyerSlug);
  await seedTradeAccess(store, buyerSlug, "Reseller", [{ sku: "LMP-1", price: 65_000 }]);

  await buyer.goto(`/${store}/products`);
  const lamp = buyer.getByRole("article").filter({ hasText: "Desk lamp" });
  await expect(lamp.getByText("Rs 650", { exact: true })).toBeVisible();
  await expect(lamp.getByText("Reseller price")).toBeVisible();
  // Reseller does not cross out Retail.
  await expect(lamp.locator("s")).toHaveCount(0);

  // At a store that has not approved them, the same buyer gets Retail and no trade data.
  const elsewhere = await buyer.goto(`/${otherStore}/products`);
  const elsewhereHtml = plainText(await elsewhere!.text());
  expect(elsewhereHtml).not.toContain("Reseller price");
  expect(elsewhereHtml).not.toMatch(tradeData);
  await expect(buyer.getByText("Rs 1,000", { exact: true })).toBeVisible();

  // A signed-in person whose business has no access gets Retail too.
  const strangerContext = await browser.newContext();
  const stranger = await strangerContext.newPage();
  await signIn(strangerContext, await createUser("No Access"), baseURL!);
  await createBusiness(stranger, "Jaffna Traders", uniqueSlug("noaccess"));
  const strangerHtml = plainText(await (await stranger.goto(`/${store}/products`))!.text());
  expect(strangerHtml).not.toContain("Reseller price");
  expect(strangerHtml).not.toMatch(tradeData);
  await expect(stranger.getByRole("link", { name: "Request pricing" })).toBeVisible();
  await strangerContext.close();

  // Once the seller revokes access, the next page view is Retail.
  await revokeTradeAccess(store, buyerSlug);
  const revoked = await buyer.goto(`/${store}/products`);
  const revokedHtml = plainText(await revoked!.text());
  expect(revokedHtml).not.toContain("Reseller price");
  expect(revokedHtml).not.toMatch(tradeData);
  await expect(lamp.getByText("Rs 1,000", { exact: true })).toBeVisible();
  await buyerContext.close();
});
