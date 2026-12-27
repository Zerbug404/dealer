import { expect, test, type Locator } from "@playwright/test";
import { createUser, signIn } from "./support/supabase";
import { createBusiness, uniqueSlug } from "./support/workspace";
import { seedProducts, seedTradeAccess } from "./support/catalog";
import { expectAccessible } from "./support/axe";

// What one price covers, on every store page (decision 0034): the unit beside the price, and
// the pack and minimum under it, for a guest and for an approved buyer's own price.

const examples = [
  {
    product: { name: "Desk fan", sku: "UNIT-1", price: 1_030_000, minOrderQty: 10 },
    price: "Rs 10,300 / piece",
    sizes: ["Min 10 pieces: Rs 103,000"],
    total: "Total for 10 pieces: Rs 103,000",
    line: "10 pieces × Rs 10,300",
    // 20 % off, the seeded Wholesale list.
    trade: { price: "Rs 8,240 / piece", sizes: ["Min 10 pieces: Rs 82,400"] },
  },
  {
    product: { name: "USB cable", sku: "UNIT-2", price: 39_000, minOrderQty: 24, packSize: 12 },
    price: "Rs 390 / piece",
    sizes: ["Pack of 12: Rs 4,680", "Min 24 pieces: Rs 9,360"],
    total: "24 pieces (2 packs): Rs 9,360",
    line: "24 pieces (2 packs) × Rs 390",
    trade: {
      price: "Rs 312 / piece",
      sizes: ["Pack of 12: Rs 3,744", "Min 24 pieces: Rs 7,488"],
    },
  },
  {
    product: { name: "Soap", sku: "UNIT-3", price: 200_000, unit: "box", packSize: 6 },
    price: "Rs 2,000 / box",
    sizes: ["Sold in 6s: Rs 12,000"],
    total: "6 boxes: Rs 12,000",
    line: "6 boxes × Rs 2,000",
    trade: { price: "Rs 1,600 / box", sizes: ["Sold in 6s: Rs 9,600"] },
  },
];

async function expectSizes(place: Locator, sizes: string[]) {
  await expect(place.getByRole("listitem").filter({ hasText: "Rs " })).toHaveText(sizes);
}

for (const [label, viewport] of [
  ["phone", { width: 360, height: 780 }],
  ["desktop", { width: 1440, height: 900 }],
] as const) {
  test(`every price names its unit and smallest order (${label})`, async ({ browser, baseURL }) => {
    const sellerContext = await browser.newContext();
    const seller = await sellerContext.newPage();
    await signIn(sellerContext, await createUser("Unit Seller"), baseURL!);
    const store = uniqueSlug("units");
    await createBusiness(seller, "Unit Traders", store);
    await seedProducts(
      store,
      examples.map((example) => example.product),
    );
    await sellerContext.close();

    const guestContext = await browser.newContext({ viewport });
    const guest = await guestContext.newPage();
    for (const example of examples) {
      await guest.goto(`/${store}/products`);
      const card = guest.getByRole("article").filter({ hasText: example.product.name });
      await expect(card.getByText(example.price)).toBeVisible();
      await expectSizes(card, example.sizes);
      await card.getByRole("link", { name: example.product.name, exact: true }).click();
      const page = guest.getByRole("article").filter({ visible: true });
      await expect(
        page.getByRole("heading", { level: 2, name: example.product.name }),
      ).toBeVisible();
      await expect(page.getByText(example.price)).toBeVisible();
      await expectSizes(page, example.sizes);
      await expect(page.getByText(example.total, { exact: true })).toBeVisible();
      await page.getByRole("button", { name: "Add to cart" }).click();
      await expect(page.getByText(/added to your cart/)).toBeVisible();
    }
    await guest.goto(`/${store}/products`);
    await expect(guest.getByRole("article")).toHaveCount(examples.length);
    await expectAccessible(guest);
    await guest.goto(`/${store}/cart`);
    const cart = guest.locator("main").filter({ visible: true });
    for (const example of examples) await expect(cart.getByText(example.line)).toBeVisible();
    await expectAccessible(guest);

    // An approved buyer's lines come from their own price.
    const buyerContext = await browser.newContext({ viewport });
    const buyer = await buyerContext.newPage();
    await signIn(buyerContext, await createUser("Unit Buyer"), baseURL!);
    const buyerSlug = uniqueSlug("unitbuyer");
    await createBusiness(buyer, "Unit Buyers", buyerSlug);
    await seedTradeAccess(store, buyerSlug, "Wholesale");
    await buyer.goto(`/${store}/products`);
    for (const { product, trade } of examples) {
      const card = buyer.getByRole("article").filter({ hasText: product.name });
      await expect(card.getByText(trade.price)).toBeVisible();
      await expectSizes(card, trade.sizes);
    }
    await buyerContext.close();

    // The guest's page data has none of those amounts.
    const html = await (await guest.goto(`/${store}/products`))!.text();
    for (const { trade } of examples) {
      for (const text of [trade.price, ...trade.sizes]) {
        expect(html).not.toContain(text.match(/Rs [\d,]+/)![0]);
      }
    }
    await guestContext.close();
  });
}
