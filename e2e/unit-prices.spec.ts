import { expect, test, type Locator } from "@playwright/test";
import { createUser, signIn } from "./support/supabase";
import { plainText } from "./support/text";
import { cartLink, createBusiness, uniqueSlug } from "./support/workspace";
import { seedProducts, seedTradeAccess, setUnit } from "./support/catalog";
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
      const smallest = example.line.match(/^\d+/)![0];
      const add = guest.getByRole("button", { name: `Add ${smallest} to cart` });
      await add.click();
      await expect(
        guest.getByLabel(`Quantity of ${example.product.name}`).filter({ visible: true }),
      ).toHaveValue(smallest);
      await expect(page.getByText(example.total, { exact: true })).toBeVisible();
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
    const html = plainText(await (await guest.goto(`/${store}/products`))!.text());
    for (const { trade } of examples) {
      for (const text of [trade.price, ...trade.sizes]) {
        expect(html).not.toContain(text.match(/Rs [\d,]+/)![0]);
      }
    }
    await guestContext.close();
  });
}

test("an order and its bill keep the unit the buyer reviewed", async ({ browser, baseURL }) => {
  test.slow();
  const sellerContext = await browser.newContext({ baseURL });
  const seller = await sellerContext.newPage();
  await signIn(sellerContext, await createUser("Unit Biller"), baseURL!);
  const store = uniqueSlug("unitkeep");
  await createBusiness(seller, "Unit Keepers", store);
  await seedProducts(store, [examples[2]!.product]);

  const buyerContext = await browser.newContext({ baseURL, viewport: { width: 360, height: 780 } });
  await buyerContext.route("https://wa.me/**", (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: "<title>WhatsApp</title>" }),
  );
  const buyer = await buyerContext.newPage();
  await signIn(buyerContext, await createUser("Unit Buyer"), baseURL!);
  await createBusiness(buyer, "Unit Buyers", uniqueSlug("unitbuyer"));
  await buyer.goto(`/${store}/products`);
  await buyer.getByRole("button", { name: "Add 6 × Soap to cart" }).click();
  await expect(cartLink(buyer, /^Cart, 1/)).toBeVisible();
  await buyer.goto(`/${store}/checkout`);
  await buyer.getByLabel("Full name").fill("Nimal Perera");
  await buyer.getByLabel("WhatsApp number").fill("077 123 4567");
  await buyer.getByRole("button", { name: "Review order" }).click();
  const seen = (text: string) => buyer.getByText(text).filter({ visible: true }).first();
  await expect(seen("6 boxes × Rs 2,000")).toBeVisible();

  // The seller changes the unit now: same price, same number, different goods.
  await setUnit(store, "Soap", "carton");
  await buyer.getByRole("button", { name: "Send order on WhatsApp" }).click();
  await expect(seen("A product is now sold by a different unit.")).toBeVisible();
  await expect(seen("6 cartons × Rs 2,000")).toBeVisible();
  await expectAccessible(buyer);
  const review = buyer.getByRole("button", { name: "Review order" });
  if (await review.isVisible()) await review.click();
  const chat = buyerContext.waitForEvent("page");
  await buyer.getByRole("button", { name: "Send order on WhatsApp" }).click();
  await expect(buyer.getByRole("heading", { name: /00001 is saved$/ })).toBeVisible();
  const whatsapp = await chat;
  await expect.poll(() => whatsapp.url()).toMatch(/^https:\/\/wa\.me\//);
  const message = new URL(whatsapp.url()).searchParams.get("text")!;
  expect(message).toContain(": 1 product, 6 cartons, total Rs 12,000.");

  // Nothing after that alters the order, its link or its bill.
  await setUnit(store, "Soap", "piece");
  await buyer.goto(new URL(message.match(/http\S+$/)![0]).pathname);
  await expect(seen("6 cartons × Rs 2,000")).toBeVisible();
  await expect(seen("1 product")).toBeVisible();
  await expectAccessible(buyer);

  await seller.goto(`/w/${store}/orders`);
  await seller.getByRole("link", { name: /00001/ }).filter({ visible: true }).click();
  const panel = seller.getByRole("dialog", { name: /00001$/ });
  await expect(panel.getByText("6 cartons × Rs 2,000")).toBeVisible();
  await panel.getByRole("button", { name: "Edit items" }).click();
  // The product's packs of 6 pieces are not asked of cartons.
  await panel.getByLabel("Quantity of Soap, in cartons").fill("5");
  await expectAccessible(seller);
  await panel.getByRole("button", { name: "Save changes" }).click();
  await expect(panel.getByText("5 cartons × Rs 2,000")).toBeVisible();
  await panel.getByRole("button", { name: "Confirm order" }).click();
  await panel.getByRole("button", { name: "Generate bill" }).click();
  await expect(seller.getByRole("heading", { name: /B00001/, level: 1 })).toBeVisible();
  await expect(seller.getByRole("cell", { name: "5 cartons", exact: true })).toBeVisible();
  await buyer.reload();
  await buyer.getByRole("link", { name: "View bill" }).click();
  await expect(seen("5 cartons × LKR 2,000.00")).toBeVisible();
  await expectAccessible(buyer);
  await sellerContext.close();
  await buyerContext.close();
});

test("a seller sees what one price covers in the form and in an import", async ({
  page,
  context,
  baseURL,
}) => {
  await signIn(context, await createUser("Unit Owner"), baseURL!);
  const slug = uniqueSlug("unitform");
  await createBusiness(page, "Unit Owners", slug);

  await page.goto(`/w/${slug}/products?new=1`);
  const form = page.getByRole("dialog");
  await form.getByLabel("Name").fill("USB cable");
  await form.getByLabel("Price for one piece (Rs)").fill("390");
  await form.getByLabel("Pack size").fill("12");
  await form.getByLabel("Minimum order").fill("20");
  await expect(form.getByText("Smallest order 24 pieces: Rs 9,360")).toBeVisible();
  await form.getByLabel("Unit").fill("pcs");
  await expect(form.getByLabel("Price for one pcs (Rs)")).toBeVisible();
  await form.getByRole("button", { name: "Use piece" }).click();
  await expect(form.getByLabel("Unit")).toHaveValue("piece");
  await expectAccessible(page);
  await form.getByLabel("Unit").fill("box");
  await expect(form.getByText("Smallest order 24 boxes: Rs 9,360")).toBeVisible();
  await form.getByRole("button", { name: "Add product" }).click();
  await expect(page.getByText("Product added").first()).toBeVisible();

  const choose = async (lines: string[]) => {
    // Through the link, so the page is ready before the file is chosen.
    await page.goto(`/w/${slug}/products`);
    await page.getByRole("link", { name: "Import" }).click();
    await page.getByLabel("Choose file").setInputFiles({
      name: "units.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(lines.join("\n")),
    });
  };
  const sample = page.getByRole("region", { name: "What buyers will read" });

  // No unit column: the seller says what new products are sold by.
  await choose(["Name,SKU,Price,Pack size", "Soap,SOAP-1,2000,6"]);
  await expect(page.getByText(/new products will be sold by the piece/)).toBeVisible();
  await page.getByLabel("Unit for new products").fill("box");
  await expect(page.getByText(/new products will be sold by the box/)).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("button", { name: "Check rows" }).click();
  await expect(sample).toContainText("Soap: Rs 2,000 / box. Sold in 6s: Rs 12,000.");
  await expectAccessible(page);
  await page.getByRole("button", { name: "Import 1 row" }).click();
  await expect(page.getByText("Import finished. 1 added, 0 updated.")).toBeVisible();

  // Short forms are changed only when the seller says so.
  await choose(["Name,SKU,Price,Unit", "Mug,MUG-1,450,pcs"]);
  await page.getByLabel("Save pc, pcs and nos as piece").check();
  await page.getByRole("button", { name: "Check rows" }).click();
  await expect(sample).toContainText("Mug: Rs 450 / piece.");
  await page.getByRole("button", { name: "Import 1 row" }).click();
  await expect(page.getByText("Import finished. 1 added, 0 updated.")).toBeVisible();

  await page.goto(`/${slug}/products`);
  const card = (name: string) => page.getByRole("article").filter({ hasText: name });
  await expect(card("Soap").getByText("Rs 2,000 / box")).toBeVisible();
  await expect(card("Mug").getByText("Rs 450 / piece")).toBeVisible();
});
