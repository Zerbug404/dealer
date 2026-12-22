import { expect, test } from "@playwright/test";
import { expectAccessible } from "./support/axe";
import {
  countStoreEvents,
  hideProduct,
  seedProductWithOptions,
  seedProducts,
} from "./support/catalog";
import { createUser, signIn } from "./support/supabase";
import { createBusiness, uniqueSlug } from "./support/workspace";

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
    await expect(
      guest.getByRole("banner").getByRole("link", { name: /^Cart, 1 item/ }),
    ).toBeVisible();

    // A product with options opens its page to choose.
    await products.getByRole("link", { name: "Choose options for Polo shirt" }).click();
    await expect(guest).toHaveURL(new RegExp(`/${slug}/products/${shirt}$`));
    await guest.getByRole("button", { name: "M", exact: true }).click();
    await guest.getByRole("button", { name: "More Polo shirt, Size: M" }).click();
    await expect(guest.getByText("Quantity 3")).toBeVisible();
    await guest.getByRole("button", { name: "Add to cart" }).click();
    await expect(guest.getByText("3 × Polo shirt, Size: M added to your cart.")).toBeVisible();
    await expect(
      guest.getByRole("banner").getByRole("link", { name: /^Cart, 2 items/ }),
    ).toBeVisible();
    await guest.getByRole("link", { name: "View cart" }).click();

    const cart = guest.locator("main").filter({ visible: true });
    await expect(cart.getByText("Rs 5,790", { exact: true })).toBeVisible();
    await expect(cart.getByText("Rs 4,800", { exact: true })).toBeVisible();
    await expect(cart.getByText("Rs 1,600 each")).toBeVisible();
    await expectAccessible(guest);

    // Fewer stops at the minimum order and keeps focus there.
    const fewer = cart.getByRole("button", { name: "Fewer Polo shirt, Size: M" });
    await fewer.click();
    await expect(cart.getByText("Rs 4,190", { exact: true })).toBeVisible();
    // At the minimum (2) the button stays focusable but is marked disabled, and
    // Playwright does not click aria-disabled buttons; pressing Enter does nothing.
    await expect(fewer).toHaveAttribute("aria-disabled", "true");
    await fewer.press("Enter");
    await expect(cart.getByText("Rs 4,190", { exact: true })).toBeVisible();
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
  await expect(
    guest.getByRole("banner").getByRole("link", { name: /^Cart, 1 item/ }),
  ).toBeVisible();

  // The seller hides it; the next cart view leaves it out and says so.
  await hideProduct(slug, "Old lamp");

  await guest.goto(`/${slug}/cart`);
  await expect(
    guest.getByText("1 item was removed because it is no longer available."),
  ).toBeVisible();
  await expect(guest.getByRole("heading", { name: "Your cart is empty" })).toBeVisible();
  await guestContext.close();
});
