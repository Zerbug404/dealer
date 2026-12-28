import { expect, test, type Browser, type Page } from "@playwright/test";
import { expectAccessible } from "./support/axe";
import { seedProducts, seedTradeAccess, storeOrders } from "./support/catalog";
import { createUser, signIn } from "./support/supabase";
import { createBusiness, uniqueSlug } from "./support/workspace";

// From the products to the cart, checkout and back (decision 0046): a strip above the phone's
// menu, one button at the bottom, and typed details that stay while the cart changes.

const viewports = {
  phone: { width: 360, height: 780 },
  desktop: { width: 1440, height: 900 },
} as const;

async function openStore(browser: Browser, baseURL: string) {
  const context = await browser.newContext({ baseURL });
  await signIn(context, await createUser("Steps Owner"), baseURL);
  const slug = uniqueSlug("steps");
  await createBusiness(await context.newPage(), "Steps Traders", slug);
  await seedProducts(slug, [
    { name: "Desk lamp", sku: "LAMP-1", price: 99_000 },
    { name: "Orange juice", sku: "OJ-1", price: 10_000, minOrderQty: 24, packSize: 12 },
  ]);
  // A second price list, so the store offers business pricing.
  const other = uniqueSlug("kandy");
  await signIn(context, await createUser("Kandy Owner"), baseURL);
  await createBusiness(await context.newPage(), "Kandy Traders", other);
  await seedTradeAccess(slug, other, "Wholesale");
  await context.close();
  return slug;
}

const seen = (page: Page) => page.locator("main").filter({ visible: true });

for (const [label, viewport] of Object.entries(viewports)) {
  test(`typed details stay while the buyer edits the cart and goes back (${label})`, async ({
    browser,
    baseURL,
  }) => {
    const slug = await openStore(browser, baseURL!);
    const context = await browser.newContext({ baseURL, viewport });
    await context.route("https://wa.me/**", (route) =>
      route.fulfill({ status: 200, contentType: "text/html", body: "<title>WhatsApp</title>" }),
    );
    await signIn(context, await createUser("Nimal Perera"), baseURL!);
    const page = await context.newPage();
    await page.goto(`/${slug}/products`);
    const main = seen(page);
    const menu = page.getByRole("navigation", { name: "Store shortcuts" });
    const strip = page.locator("[data-cart-strip]");
    await expect(main.getByRole("button", { name: "Add Desk lamp to cart" })).toBeVisible();
    await expect(strip).toHaveCount(0);
    await main.getByRole("button", { name: "Add Desk lamp to cart" }).click();
    await main.getByRole("button", { name: "Add 24 × Orange juice to cart" }).click();

    if (label === "phone") {
      await expect(strip).toHaveAccessibleName("View cart, 2 products, Rs 3,390");
      await expect(menu).toBeVisible();
      await expectAccessible(page);
      await strip.click();
    } else {
      await expect(strip).toHaveCount(0);
      await page.getByRole("link", { name: /^Cart, 2 products/ }).click();
    }

    // The cart: business pricing, and one button, at the bottom on phones instead of the menu.
    await expect(main.getByText("Buying for a business?")).toBeVisible();
    await expect(main.getByRole("link", { name: "Add more products" })).toBeVisible();
    await expect(menu).toBeHidden();
    await expect(strip).toHaveCount(0);
    const checkOut = main.getByRole("link", { name: "Check out", exact: true });
    await expect(checkOut).toHaveCount(1);
    await expect(checkOut).toBeInViewport({ ratio: 1 });
    await expectAccessible(page);
    await checkOut.click();

    await expect(main.getByRole("heading", { name: "Your details" })).toBeVisible();
    await main.getByLabel("Full name").fill("Nimal P.");
    await main.getByLabel("WhatsApp number").fill("077 123 4567");
    await main.getByLabel("Note for the store (optional)").fill("Call first");
    const order = main.getByRole("region", { name: "Your order" });
    await expect(order).toContainText("Orange juice");
    await expect(order).toContainText("Desk lamp");

    // Edit cart, change it, and come back.
    await main.getByRole("link", { name: "Edit cart" }).click();
    await main.getByRole("button", { name: "Remove Desk lamp" }).click();
    await main.getByRole("link", { name: "Back to checkout" }).click();
    await expect(main.getByLabel("Full name")).toHaveValue("Nimal P.");
    await expect(main.getByLabel("Note for the store (optional)")).toHaveValue("Call first");
    await expect(order).toContainText("Orange juice");
    await expect(order).not.toContainText("Desk lamp");

    // Back on the review returns to the details, with the same words in them.
    await main.getByRole("button", { name: "Review order" }).click();
    await expect(main.getByRole("heading", { name: "Check and send" })).toBeFocused();
    await expectAccessible(page);
    await page.goBack();
    await expect(main.getByRole("heading", { name: "Your details" })).toBeFocused();
    await expect(page).toHaveURL(new RegExp(`/${slug}/checkout$`));
    await expect(main.getByLabel("Full name")).toHaveValue("Nimal P.");
    await main.getByRole("button", { name: "Review order" }).click();
    await main.getByRole("button", { name: "Edit details" }).click();
    await expect(main.getByRole("heading", { name: "Your details" })).toBeFocused();
    await expect.poll(() => page.evaluate(() => history.state?.dealerCheckoutReview)).toBeFalsy();
    await expect(main.getByLabel("WhatsApp number")).toHaveValue("077 123 4567");

    // From the review to the cart and back in: the details first, so Back stays predictable.
    await main.getByRole("button", { name: "Review order" }).click();
    await main.getByRole("link", { name: "Cart", exact: true }).click();
    await main.getByRole("link", { name: "Back to checkout" }).click();
    await expect(main.getByRole("heading", { name: "Your details" })).toBeVisible();
    // Nothing personal is kept in the browser's storage.
    expect(
      await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }])),
    ).not.toMatch(/Nimal|Call first|077/);

    // Emptying the cart leaves checkout, and filling it again brings the details back.
    await main.getByRole("link", { name: "Edit cart" }).click();
    await main.getByRole("button", { name: "Remove Orange juice" }).click();
    await expect(main.getByRole("heading", { name: "Your cart is empty" })).toBeVisible();
    await expect(main.getByRole("link", { name: "Back to checkout" })).toHaveCount(0);
    if (label === "phone") await expect(menu).toBeVisible();
    await main.getByRole("link", { name: "Browse products" }).click();
    await main.getByRole("button", { name: "Add Desk lamp to cart" }).click();
    await page
      .getByRole("link", { name: /^Cart, 1 product/ })
      .filter({ visible: true })
      .click();
    await main.getByRole("link", { name: "Back to checkout" }).click();
    await expect(main.getByLabel("Note for the store (optional)")).toHaveValue("Call first");
    await main.getByRole("button", { name: "Review order" }).click();
    await main.getByRole("button", { name: "Send order on WhatsApp" }).click();
    await expect(main.getByRole("heading", { name: /is saved$/ })).toBeVisible();
    expect(await storeOrders(slug)).toHaveLength(1);

    // Shopping on without a reload starts a new order: not the sent one, and without its note.
    await main.getByRole("link", { name: "Back to the store" }).click();
    await main.getByRole("button", { name: "Add Desk lamp to cart" }).first().click();
    await page
      .getByRole("link", { name: /^Cart, 1 product/ })
      .filter({ visible: true })
      .click();
    await main.getByRole("link", { name: "Check out", exact: true }).click();
    await expect(main.getByRole("heading", { name: "Your details" })).toBeVisible();
    await expect(main.getByLabel("Note for the store (optional)")).toHaveValue("");
    await context.close();
  });
}

test("the store's own Back on the review returns to the details", async ({ browser, baseURL }) => {
  const slug = await openStore(browser, baseURL!);
  const context = await browser.newContext({ baseURL, viewport: viewports.phone });
  const page = await context.newPage();
  const main = seen(page);
  await page.goto(`/${slug}/products`);
  await main.getByRole("button", { name: "Add Desk lamp to cart" }).click();
  await expect(page.locator("[data-cart-strip]")).toBeVisible();
  // Arriving straight at checkout, with no page of the store before it.
  await page.goto(`/${slug}/checkout`);
  await main.getByLabel("Full name").fill("Nimal P.");
  await main.getByLabel("WhatsApp number").fill("077 123 4567");
  await main.getByRole("button", { name: "Review order" }).click();
  await expect(main.getByRole("heading", { name: "Check and send" })).toBeFocused();
  const back = page.getByRole("banner").getByRole("link", { name: "Back", exact: true });
  await back.click();
  await expect(main.getByRole("heading", { name: "Your details" })).toBeFocused();
  await expect(main.getByLabel("Full name")).toHaveValue("Nimal P.");
  await back.click();
  await expect(page).toHaveURL(new RegExp(`/${slug}/cart$`));
  await context.close();
});

test("the cart and checkout fit a phone with large text", async ({ browser, baseURL }) => {
  const slug = await openStore(browser, baseURL!);
  // Chrome on Android enlarges by page zoom: 360 px at 150% is a 240 px page.
  const context = await browser.newContext({ baseURL, viewport: { width: 240, height: 520 } });
  const page = await context.newPage();
  await page.goto(`/${slug}/products`);
  const main = seen(page);
  await main.getByRole("button", { name: "Add Desk lamp to cart" }).click();
  const fits = async () =>
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBeLessThanOrEqual(0);
  await expect(page.locator("[data-cart-strip]")).toHaveAccessibleName(
    "View cart, 1 product, Rs 990",
  );
  await fits();
  await page.goto(`/${slug}/cart`);
  const more = main.getByRole("button", { name: "More Desk lamp" });
  await expect(more).toBeVisible();
  const inside = await more.evaluate(
    (button) =>
      button.getBoundingClientRect().right <=
      button.closest("article")!.getBoundingClientRect().right,
  );
  expect(inside).toBe(true);
  await fits();
  await main.getByRole("link", { name: "Check out", exact: true }).click();
  await expect(main.getByRole("heading", { name: "Your details" })).toBeVisible();
  await fits();
  await main.getByLabel("Full name").fill("Nimal Perera");
  await main.getByLabel("WhatsApp number").fill("077 123 4567");
  await main.getByRole("button", { name: "Review order" }).click();
  const send = main.getByRole("button", { name: "Send order on WhatsApp" });
  await expect(send).toBeInViewport({ ratio: 1 });
  await fits();
  await context.close();
});
