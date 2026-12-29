import { expect, test } from "@playwright/test";
import { expectAccessible } from "./support/axe";
import { seedProductWithOptions, seedProducts, seedTradeAccess } from "./support/catalog";
import { createUser, signIn } from "./support/supabase";
import { createBusiness, uniqueSlug } from "./support/workspace";

// The product page (decision 0044): one bar at the bottom of phones, sold-out options, and the
// invitation to ask for business pricing with the seller's switch.

const phone = { width: 360, height: 780 };

test("on phones the product page has one bar, from adding to the cart", async ({
  browser,
  page,
  context,
  baseURL,
}) => {
  await signIn(context, await createUser("Bar Owner"), baseURL!);
  const slug = uniqueSlug("bar");
  await createBusiness(page, "Bar Traders", slug);
  await seedProducts(slug, [
    { name: "Cable", sku: "BAR-1", price: 39_000, minOrderQty: 24, packSize: 12 },
    { name: "Fan", sku: "BAR-2", price: 1_030_000 },
    { name: "Old lamp", sku: "BAR-3", price: 50_000, stock: 0 },
  ]);
  const guestContext = await browser.newContext({ viewport: phone });
  const guest = await guestContext.newPage();
  const menu = guest.getByRole("navigation", { name: "Store shortcuts" });
  const bar = guest.getByRole("region", { name: "Buy this product" });
  const open = (name: string) =>
    guest.getByRole("link", { name, exact: true }).filter({ visible: true }).click();

  await guest.goto(`/${slug}/products`);
  await expect(menu).toBeVisible();
  await open("Cable");
  await expect(bar).toContainText("Rs 390");
  await expect(bar).toContainText("per piece");
  await expect(menu).toHaveCount(0);
  await expectAccessible(guest);

  // One tap adds the minimum once; from there the quantity moves in packs.
  await bar.getByRole("button", { name: "Add 24 to cart" }).click();
  await expect(bar.getByRole("link", { name: "View cart, 1 product, Rs 9,360" })).toBeVisible();
  await bar.getByRole("button", { name: "More Cable" }).click();
  const quantity = bar.getByLabel("Quantity of Cable");
  await expect(quantity).toHaveValue("36");
  await expect(bar.getByRole("link", { name: "View cart, 1 product, Rs 14,040" })).toBeVisible();
  // A typed number becomes the nearest one it is sold in.
  await quantity.fill("100");
  await quantity.press("Enter");
  await expect(quantity).toHaveValue("96");
  await expectAccessible(guest);

  // Another product: the cart is one tap away beside its own Add.
  await guest.goBack();
  await expect(menu).toBeVisible();
  await expect(bar).toHaveCount(0);
  // The card shows what is in the cart and changes it.
  await expect(guest.getByLabel("Quantity of Cable").filter({ visible: true })).toHaveValue("96");
  await open("Fan");
  await expect(bar.getByRole("link", { name: "View cart, 1 product" })).toBeVisible();
  await expect(bar.getByRole("button", { name: "Add to cart" })).toBeVisible();

  // Nothing to buy: the store's menu stays.
  await guest.goBack();
  await open("Old lamp");
  await expect(guest.getByText("Out of stock").filter({ visible: true })).toBeVisible();
  await expect(menu).toBeVisible();
  await expect(bar).toHaveCount(0);

  // Removing from the bar brings Add back, with the focus.
  await guest.goto(`/${slug}/products`);
  await open("Cable");
  await bar.getByLabel("Quantity of Cable").fill("24");
  await bar.getByLabel("Quantity of Cable").press("Enter");
  await bar.getByRole("button", { name: "Remove Cable" }).click();
  await expect(bar.getByRole("button", { name: "Add 24 to cart" })).toBeFocused();

  // A double tap on Add adds once and does not reach the bin that takes its place.
  const add = (await bar.getByRole("button", { name: "Add 24 to cart" }).boundingBox())!;
  await guest.mouse.dblclick(add.x + 4, add.y + add.height / 2);
  await expect(bar.getByLabel("Quantity of Cable")).toHaveValue("24");
  await guest.waitForTimeout(600);
  await bar.getByRole("button", { name: "Remove Cable" }).click();

  // Large text: a phone at 150% is a 240 px page. Nothing runs past its side.
  await guest.setViewportSize({ width: 240, height: 520 });
  await bar.getByRole("button", { name: "Add 24 to cart" }).click();
  await expect(bar.getByRole("link", { name: /^View cart/ })).toBeVisible();
  const sideways = () =>
    guest.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(await sideways()).toBeLessThanOrEqual(0);
  await guestContext.close();
});

test("quantities on cards leave the filters alone", async ({ browser, page, context, baseURL }) => {
  await signIn(context, await createUser("Card Owner"), baseURL!);
  const slug = uniqueSlug("cardqty");
  await createBusiness(page, "Card Traders", slug);
  await seedProducts(slug, [
    { name: "Soap", sku: "CARD-1", price: 20_000, packSize: 6 },
    { name: "Brush", sku: "CARD-2", price: 30_000 },
  ]);
  const guestContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const guest = await guestContext.newPage();
  await guest.goto(`/${slug}/products`);
  const list = guest.locator("main").filter({ visible: true });
  await list.getByRole("button", { name: "Add 6 × Soap to cart" }).click();
  const quantity = list.getByLabel("Quantity of Soap");
  await quantity.fill("20");
  await quantity.press("Enter");
  await expect(quantity).toHaveValue("18");
  await expect(guest).toHaveURL(new RegExp(`/${slug}/products$`));
  // Sorting changes the address and the form's own fields, never a quantity.
  await guest.getByLabel("Sort").selectOption("price_desc");
  await expect(guest).toHaveURL(/sort=price_desc/);
  await expect(quantity).toHaveValue("18");
  await guest.goBack();
  await expect(guest).toHaveURL(new RegExp(`/${slug}/products$`));
  await expect(quantity).toHaveValue("18");
  await guestContext.close();
});

test("sold-out options say so before they are picked", async ({
  browser,
  page,
  context,
  baseURL,
}) => {
  await signIn(context, await createUser("Option Owner"), baseURL!);
  const slug = uniqueSlug("soldout");
  await createBusiness(page, "Option Traders", slug);
  const id = await seedProductWithOptions(slug, {
    name: "Cable",
    optionNames: ["Colour", "Length"],
    variants: [
      { sku: "OPT-1", price: 100_000, options: { Colour: "Black", Length: "1 m" }, stock: 5 },
      { sku: "OPT-2", price: 120_000, options: { Colour: "Black", Length: "2 m" }, stock: 0 },
      { sku: "OPT-3", price: 100_000, options: { Colour: "White", Length: "1 m" }, stock: 0 },
    ],
  });
  const guestContext = await browser.newContext({ viewport: phone });
  const guest = await guestContext.newPage();
  await guest.goto(`/${slug}/products/${id}`);
  const bar = guest.getByRole("region", { name: "Buy this product" });
  await expect(bar).toContainText("Black, 1 m");
  await expect(guest.getByRole("button", { name: "1 m", exact: true })).toBeVisible();
  await expect(guest.getByRole("button", { name: "White Sold out" })).toBeVisible();
  await expectAccessible(guest);
  await guest.getByRole("button", { name: "2 m Sold out" }).click();
  await expect(bar).toContainText("Rs 1,200");
  await expect(bar).toContainText("Sold out");
  await expect(bar.getByRole("button")).toHaveCount(0);
  await guestContext.close();
});

test("a seller's switch hides the invitation but not an approved buyer's price", async ({
  browser,
  page,
  context,
  baseURL,
}) => {
  await signIn(context, await createUser("Switch Owner"), baseURL!);
  const slug = uniqueSlug("switch");
  await createBusiness(page, "Switch Traders", slug);
  await seedProducts(slug, [{ name: "Desk lamp", sku: "SW-1", price: 100_000 }]);
  await page.goto(`/w/${slug}/trade-requests`);
  const toggle = page.getByRole("switch", { name: "Invite buyers to ask for business pricing" });
  // Nothing to ask for until there is a price list besides Retail.
  await expect(page.getByRole("heading", { name: "Customers" })).toBeVisible();
  await expect(toggle).toHaveCount(0);

  const buyerContext = await browser.newContext({ viewport: phone });
  const buyer = await buyerContext.newPage();
  await signIn(buyerContext, await createUser("Switch Buyer"), baseURL!);
  const buyerSlug = uniqueSlug("swbuyer");
  await createBusiness(buyer, "Galle Electric", buyerSlug);
  await seedTradeAccess(slug, buyerSlug, "Wholesale");

  const guestContext = await browser.newContext({ viewport: phone });
  const guest = await guestContext.newPage();
  const invitation = guest.getByRole("link", { name: "Request pricing" }).filter({ visible: true });
  await guest.goto(`/${slug}/products`);
  await expect(invitation).toBeVisible();
  await guest.getByRole("link", { name: "Desk lamp", exact: true }).click();
  await expect(
    guest.getByText("Business pricing available").filter({ visible: true }),
  ).toBeVisible();
  await expect(invitation).toBeVisible();
  await expectAccessible(guest);

  await page.reload();
  await expect(toggle).toBeChecked();
  await expectAccessible(page);
  await toggle.click();
  await expect(page.getByText("Pricing requests turned off").first()).toBeVisible();
  await page.reload();
  await expect(toggle).not.toBeChecked();
  await expect(page.getByText("Your store is not taking pricing requests.")).toBeVisible();

  for (const path of [`/${slug}`, `/${slug}/products`, new URL(guest.url()).pathname]) {
    await guest.goto(path);
    await expect(guest.getByText("Desk lamp").filter({ visible: true }).first()).toBeVisible();
    await expect(guest.getByText(/business pricing|request pricing/i)).toHaveCount(0);
  }
  await guest.goto(`/${slug}/trade`);
  await expect(guest.getByText("is not taking requests for business pricing now")).toBeVisible();

  // The approved buyer keeps their price and can still read their status.
  await buyer.goto(`/${slug}/products`);
  await expect(buyer.getByText("Rs 800", { exact: true })).toBeVisible();
  await buyer.goto(`/${slug}/trade`);
  await expect(buyer.getByRole("status").getByText("Approved", { exact: true })).toBeVisible();
  await buyerContext.close();
  await guestContext.close();
});
