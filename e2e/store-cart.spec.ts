import { expect, test } from "@playwright/test";
import { expectAccessible } from "./support/axe";
import {
  countStoreEvents,
  hideProduct,
  seedProductWithOptions,
  seedProducts,
  setOrderRule,
} from "./support/catalog";
import { createUser, signIn } from "./support/supabase";
import { cartLink, createBusiness, uniqueSlug } from "./support/workspace";

// The cart (docs/specs/M4-orders.md, ticket 4): add from a card and from a product
// page, change and remove lines, with prices from the server.

for (const [label, viewport] of [
  ["phone", { width: 360, height: 780 }],
  ["desktop", { width: 1440, height: 900 }],
] as const) {
  test(`a guest fills and changes a cart (${label})`, async ({
    browser,
    page,
    context,
    baseURL,
  }) => {
    await signIn(context, await createUser("Cart Owner"), baseURL!);
    const slug = uniqueSlug("cart");
    await createBusiness(page, "Cart Traders", slug);
    await seedProducts(slug, [{ name: "Desk lamp", sku: "LAMP-1", price: 99_000 }]);
    const shirt = await seedProductWithOptions(slug, {
      name: "Polo shirt",
      optionNames: ["Size"],
      minOrderQty: 2,
      variants: [
        { sku: "POLO-S", price: 150_000, options: { Size: "S" } },
        { sku: "POLO-M", price: 160_000, options: { Size: "M" } },
      ],
    });

    const guestContext = await browser.newContext({ viewport });
    const guest = await guestContext.newPage();
    await guest.goto(`/${slug}/cart`);
    await expect(guest.getByRole("heading", { name: "Your cart is empty" })).toBeVisible();
    await expectAccessible(guest);

    await guest.getByRole("link", { name: "Browse products" }).click();
    // Adds count only within a counted visit; wait for the visit first.
    await expect.poll(async () => (await countStoreEvents(slug)).visit ?? 0).toBe(1);
    const products = guest.locator("main").filter({ visible: true });
    await products.getByRole("button", { name: "Add Desk lamp to cart" }).click();
    await expect(cartLink(guest, /^Cart, 1 product/)).toBeVisible();

    // A product with options opens its page to choose.
    await products.getByRole("link", { name: "Select options for Polo shirt" }).click();
    await expect(guest).toHaveURL(new RegExp(`/${slug}/products/${shirt}$`));
    await guest.getByRole("button", { name: "M", exact: true }).click();
    // The button says how many it adds, then becomes the quantity in the cart.
    await guest.getByRole("button", { name: "Add 2 to cart" }).click();
    await expect(guest.getByText("2 × Polo shirt, Size: M added to your cart.")).toBeAttached();
    const more = guest.getByRole("button", { name: "More Polo shirt, Size: M" });
    await expect(more).toBeFocused();
    await more.click();
    await expect(
      guest.getByLabel("Quantity of Polo shirt, Size: M").filter({ visible: true }),
    ).toHaveValue("3");
    // Rs 990 for the lamp and 3 at Rs 1,600, priced by the server.
    await guest.getByRole("link", { name: "View cart, 2 products, Rs 5,790" }).click();

    const cart = guest.locator("main").filter({ visible: true });
    // The summary's total; on phones the bar at the bottom repeats it.
    const total = cart.getByRole("definition");
    await expect(total).toHaveText("Rs 5,790");
    await expect(cart.getByText("Rs 4,800", { exact: true })).toBeVisible();
    await expect(cart.getByText("3 pieces × Rs 1,600")).toBeVisible();
    await expectAccessible(guest);

    // Fewer stops at the minimum order and keeps focus there.
    const fewer = cart.getByRole("button", { name: "Fewer Polo shirt, Size: M" });
    await fewer.click();
    await expect(total).toHaveText("Rs 4,190");
    // At the minimum (2) the button stays focusable but is marked disabled, and
    // Playwright does not click aria-disabled buttons; pressing Enter does nothing.
    await expect(fewer).toHaveAttribute("aria-disabled", "true");
    await fewer.press("Enter");
    await expect(total).toHaveText("Rs 4,190");
    await expect(fewer).toBeFocused();

    // Removing a line moves focus to the next one; the cart survives a reload.
    await cart.getByRole("button", { name: "Remove Desk lamp" }).click();
    await expect(cart.getByRole("button", { name: "Remove Polo shirt, Size: M" })).toBeFocused();
    await guest.reload();
    await expect(cart.getByText("Rs 3,200", { exact: true }).first()).toBeVisible();
    await expect(cart.getByText("Desk lamp")).toHaveCount(0);

    await expect.poll(async () => (await countStoreEvents(slug)).add_to_cart ?? 0).toBe(2);
    await guestContext.close();
  });
}

test("the cart drops products the store stopped selling", async ({
  browser,
  page,
  context,
  baseURL,
}) => {
  await signIn(context, await createUser("Hidden Owner"), baseURL!);
  const slug = uniqueSlug("gone");
  await createBusiness(page, "Gone Traders", slug);
  await seedProducts(slug, [{ name: "Old lamp", sku: "OLD-1", price: 50_000 }]);
  const guestContext = await browser.newContext();
  const guest = await guestContext.newPage();
  await guest.goto(`/${slug}/products`);
  await guest.getByRole("button", { name: "Add Old lamp to cart" }).click();
  await expect(cartLink(guest, /^Cart, 1 product/)).toBeVisible();

  // The seller hides it; the next cart view leaves it out and says so.
  await hideProduct(slug, "Old lamp");

  await guest.goto(`/${slug}/cart`);
  await expect(
    guest.getByText("1 product was removed because it is no longer available."),
  ).toBeVisible();
  await expect(guest.getByRole("heading", { name: "Your cart is empty" })).toBeVisible();
  await guestContext.close();
});

test("a full cart says so instead of claiming the item was added", async ({
  browser,
  page,
  context,
  baseURL,
}) => {
  await signIn(context, await createUser("Full Owner"), baseURL!);
  const slug = uniqueSlug("full");
  await createBusiness(page, "Full Traders", slug);
  await seedProducts(slug, [
    { name: "First lamp", sku: "FULL-1", price: 50_000 },
    { name: "Second lamp", sku: "FULL-2", price: 60_000 },
  ]);
  const guestContext = await browser.newContext({ viewport: { width: 360, height: 780 } });
  const guest = await guestContext.newPage();
  await guest.goto(`/${slug}/products`);
  const products = guest.locator("main").filter({ visible: true });
  await products.getByRole("button", { name: "Add First lamp to cart" }).click();
  await expect(cartLink(guest, /^Cart, 1 product/)).toBeVisible();

  // Fill the rest of the cart in the browser, then try one more product.
  await guest.evaluate(() => {
    const key = Object.keys(localStorage).find((name) => name.startsWith("dealer:cart:"))!;
    const lines = JSON.parse(localStorage.getItem(key)!);
    while (lines.length < 100) lines.push({ variantId: crypto.randomUUID(), quantity: 1 });
    localStorage.setItem(key, JSON.stringify(lines));
  });
  await guest.reload();
  await products.getByRole("button", { name: "Add Second lamp to cart" }).click();
  await expect(products.getByText("Not added. Your cart is full (100 products).")).toBeVisible();
  await expect(products.getByRole("button", { name: "Add Second lamp to cart" })).toBeVisible();
  await expectAccessible(guest);

  await products.getByRole("link", { name: "Second lamp", exact: true }).click();
  // Other products are in the cart, so the phone bar has the way to it beside Add.
  const viewCart = guest.getByRole("link", { name: /^View cart, 100 products/ });
  await expect(viewCart).toBeVisible();
  await guest.getByRole("button", { name: "Add to cart", exact: true }).click();
  // The list the buyer came from stays in the page, hidden, so only visible text counts.
  const problem = guest
    .getByText("Not added. Your cart is full (100 products).")
    .filter({ visible: true });
  await expect(problem).toBeVisible();

  // The cart drops the products the store does not sell, so the old message must not come back.
  await viewCart.click();
  await expect(guest.getByText("99 products were removed")).toBeVisible();
  await guest.goBack();
  await expect(guest.getByRole("button", { name: "Add to cart", exact: true })).toBeVisible();
  await expect(problem).toHaveCount(0);
  await guestContext.close();
});

test("the cart and checkout say when the store's rules change a quantity", async ({
  browser,
  page,
  context,
  baseURL,
}) => {
  await signIn(context, await createUser("Rule Owner"), baseURL!);
  const slug = uniqueSlug("rule");
  await createBusiness(page, "Rule Traders", slug);
  await seedProducts(slug, [{ name: "Cable", sku: "RULE-1", price: 39_000 }]);
  const guestContext = await browser.newContext();
  const guest = await guestContext.newPage();
  await guest.goto(`/${slug}/products`);
  await guest.getByRole("button", { name: "Add Cable to cart" }).click();
  await expect(cartLink(guest, /^Cart, 1 product/)).toBeVisible();

  // The seller now sells it in packs of 12, from 24.
  await setOrderRule(slug, "Cable", { minOrderQty: 24, packSize: 12 });

  const note =
    "Cable: quantity changed from 1 to 24 to fit the store’s minimum order or pack size.";
  await guest.goto(`/${slug}/checkout`);
  await expect(guest.getByText(note)).toBeVisible();
  await guest.goto(`/${slug}/cart`);
  await expect(guest.getByText(note)).toBeVisible();
  await expect(guest.getByText("Rs 9,360", { exact: true }).first()).toBeVisible();
  await guestContext.close();
});
