import { expect, test, type Page } from "@playwright/test";
import {
  seedProductPhoto,
  seedProducts,
  seedProductWithOptions,
  seedTradeAccess,
} from "./support/catalog";
import { createUser, signIn } from "./support/supabase";
import { createBusiness, uniqueSlug } from "./support/workspace";

// Product cards side by side: prices and buttons in one line whatever the names' length, and
// whole photos (decision 0047).

const longName =
  "Heavy duty adjustable spanner and socket wrench set with ratchet handles in a carry case";

/** Where each card's name, price and button are, by the line of the grid the card is in. */
async function lines(page: Page) {
  const cards = await page
    .getByRole("article")
    .filter({ visible: true })
    .evaluateAll((articles) =>
      articles.map((article) => {
        const box = (element: Element | null | undefined) => element!.getBoundingClientRect();
        const price = [...article.querySelectorAll("p")].find((p) => /Rs/.test(p.textContent!));
        const action = article.querySelector("button, a[aria-label^='Select options']");
        const card = box(article);
        return {
          top: Math.round(card.top),
          height: Math.round(card.height),
          price: Math.round(box(price).top),
          action: Math.round(box(action).top),
          inside: article.scrollWidth <= article.clientWidth,
        };
      }),
    );
  return Map.groupBy(cards, (card) => card.top);
}

async function expectAligned(page: Page, perLine: number) {
  await expect(page.getByRole("article").filter({ visible: true })).toHaveCount(4);
  const rows = await lines(page);
  expect([...rows.values()][0]).toHaveLength(perLine);
  for (const row of rows.values()) {
    for (const card of row) {
      expect(card).toEqual(row[0]);
      expect(card.inside).toBe(true);
    }
  }
}

test("cards in a line keep prices and buttons level and show whole photos", async ({
  browser,
  baseURL,
}) => {
  test.slow();
  const sellerContext = await browser.newContext();
  const seller = await sellerContext.newPage();
  await signIn(sellerContext, await createUser("Card Seller"), baseURL!);
  const store = uniqueSlug("cards");
  await createBusiness(seller, "Card Traders", store);
  await seedProducts(store, [
    { name: "Hammer", sku: "CARD-1", price: 245_000 },
    { name: longName, sku: "CARD-2", price: 1_470_000, minOrderQty: 24, packSize: 12 },
    { name: "Red lentils, split 1 kg", sku: "CARD-3", price: 64_000, packSize: 10 },
  ]);
  await seedProductWithOptions(store, {
    name: "Work gloves",
    optionNames: ["Size"],
    variants: [
      { options: { Size: "M" }, sku: "CARD-4M", price: 39_000 },
      { options: { Size: "L" }, sku: "CARD-4L", price: 42_000 },
    ],
  });
  await seedProductPhoto(store, "Hammer");
  await sellerContext.close();

  const guestContext = await browser.newContext({ baseURL });
  const guest = await guestContext.newPage();
  for (const [width, perLine] of [
    [360, 2],
    [390, 2],
    [820, 3],
    [1440, 4],
  ] as const) {
    await guest.setViewportSize({ width, height: 900 });
    await guest.goto(`/${store}/products`);
    await expectAligned(guest, perLine);
  }
  const photo = guest.getByRole("article").filter({ hasText: "Hammer" }).locator("img");
  await expect(photo).toHaveCSS("object-fit", "contain");

  // The quantity takes the place of Add without moving anything.
  await guest.setViewportSize({ width: 360, height: 900 });
  await guest.getByRole("button", { name: "Add Hammer to cart" }).click();
  await expect(guest.getByLabel("Quantity of Hammer")).toBeVisible();
  const [first] = (await lines(guest)).values();
  expect(new Set(first!.map((card) => card.height)).size).toBe(1);
  expect(first!.every((card) => card.inside)).toBe(true);
  await guestContext.close();

  // An approved buyer's card also has the list's label and the crossed-out Retail price.
  const buyerContext = await browser.newContext({ baseURL, viewport: { width: 360, height: 900 } });
  const buyer = await buyerContext.newPage();
  await signIn(buyerContext, await createUser("Card Buyer"), baseURL!);
  const buyerSlug = uniqueSlug("cardbuyer");
  await createBusiness(buyer, "Card Buyers", buyerSlug);
  await seedTradeAccess(store, buyerSlug, "Wholesale");
  await buyer.goto(`/${store}/products`);
  await expect(buyer.getByText("Wholesale price").filter({ visible: true }).first()).toBeVisible();
  await expectAligned(buyer, 2);
  await buyerContext.close();
});
