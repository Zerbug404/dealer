import { expect, test, type Browser, type Page } from "@playwright/test";
import { expectAccessible } from "./support/axe";
import {
  seedAnotherBusiness,
  seedProducts,
  seedTradeAccess,
  setBusinessStatus,
  storeOrderPricing,
  storeOrders,
} from "./support/catalog";
import { createUser, signIn } from "./support/supabase";
import { cartLink, createBusiness, uniqueSlug } from "./support/workspace";

// Which business an order is for (decision 0033). One person has two businesses: Galle
// Hardware pays Retail (Rs 1,000) and Kandy Traders is approved at 20 % off (Rs 800).

const viewports = {
  phone: { width: 360, height: 780 },
  desktop: { width: 1440, height: 900 },
} as const;

async function openStore(browser: Browser, baseURL: string) {
  const context = await browser.newContext({ baseURL });
  await signIn(context, await createUser("Choice Seller"), baseURL);
  const slug = uniqueSlug("choice");
  await createBusiness(await context.newPage(), "Lanka Lighting", slug);
  await seedProducts(slug, [{ name: "Desk lamp", sku: "LAMP-1", price: 100_000 }]);
  await context.close();
  return slug;
}

async function openBuyer(
  browser: Browser,
  baseURL: string,
  store: string,
  viewport: { width: number; height: number },
) {
  const context = await browser.newContext({ baseURL, viewport });
  await context.route("https://wa.me/**", (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: "<title>WhatsApp</title>" }),
  );
  await signIn(context, await createUser("Nimal Perera"), baseURL);
  const page = await context.newPage();
  const galle = uniqueSlug("galle");
  const kandy = uniqueSlug("kandy");
  await createBusiness(page, "Galle Hardware", galle);
  await seedAnotherBusiness(galle, {
    name: "Kandy Traders",
    slug: kandy,
    whatsapp: "+94712223334",
  });
  await seedTradeAccess(store, kandy, "Wholesale");
  return { context, page, galle, kandy };
}

// Next keeps the page before this one mounted but hidden, so only visible text counts.
const seen = (page: Page, text: string) =>
  page.getByText(text, { exact: true }).filter({ visible: true });
const change = (page: Page) =>
  page.getByRole("button", { name: "Change the business this order is for" });

async function addLamp(page: Page, store: string) {
  await page.goto(`/${store}/products`);
  await page.getByRole("button", { name: "Add Desk lamp to cart" }).click();
  await expect(cartLink(page, /^Cart, [1-9]/)).toBeVisible();
}

async function choose(page: Page, name: string) {
  await page.getByRole("menuitemcheckbox", { name }).click();
}

const savedHeading = (page: Page, number: number) =>
  page.getByRole("heading", { name: new RegExp(`^Order [A-Z]{2}-0000${number} is saved$`) });

for (const [label, viewport] of Object.entries(viewports)) {
  test(`a person with two businesses orders for each at its own prices (${label})`, async ({
    browser,
    baseURL,
  }) => {
    const store = await openStore(browser, baseURL!);
    const { context, page, galle, kandy } = await openBuyer(browser, baseURL!, store, viewport);

    // Nothing is chosen for them: Retail prices, and checkout does not go on.
    await addLamp(page, store);
    await page.goto(`/${store}/cart`);
    await page.getByRole("link", { name: "Check out", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Your details" })).toBeVisible();
    await expect(seen(page, "Which business is this order for?")).toBeVisible();
    await expect(seen(page, "Rs 1,000").first()).toBeVisible();
    await page.getByRole("button", { name: "Review order" }).click();
    await expect(page.getByText("Choose which business this order is for.")).toBeVisible();
    const chooser = page.getByRole("button", { name: "Choose a business" });
    await expect(chooser).toBeFocused();
    await expectAccessible(page);

    // Chosen in the cart, by keyboard.
    await page.goto(`/${store}/cart`);
    await chooser.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("menuitemcheckbox", { name: "Galle Hardware" })).toBeFocused();
    await expectAccessible(page);
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(page.getByText("Ordering for Kandy Traders")).toBeVisible();
    await expect(
      page.getByText("Prices changed for Kandy Traders. Check the new total."),
    ).toBeVisible();
    await expect(seen(page, "Rs 800").first()).toBeVisible();
    await expect(seen(page, "Wholesale price")).toBeVisible();
    await expect(change(page)).toBeFocused();
    await expectAccessible(page);

    // What was said about one business is not said about the next before its prices are here.
    let calls = 0;
    await page.route("**/cart", async (route) => {
      // The first call saves the choice; the second asks for the prices.
      if (route.request().method() === "POST" && ++calls === 2) {
        await new Promise((resolve) => setTimeout(resolve, 1_500));
      }
      await route.continue().catch(() => {});
    });
    await change(page).click();
    await choose(page, "Galle Hardware");
    await expect(page.getByText("Ordering for Galle Hardware")).toBeVisible();
    await expect(page.getByText("Updating prices.")).toBeVisible();
    await expect(page.getByText(/^Prices changed/)).toHaveCount(0);
    await expect(page.getByText("Prices changed for Galle Hardware.")).toBeVisible();
    await page.unrouteAll({ behavior: "wait" });
    await change(page).click();
    await choose(page, "Kandy Traders");
    await expect(seen(page, "Rs 800").first()).toBeVisible();

    // Checkout has the same buyer, and their number.
    await page.getByRole("link", { name: "Check out", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Your details" })).toBeVisible();
    await expect(seen(page, "Kandy Traders")).toBeVisible();
    await expect(page.getByLabel("WhatsApp number")).toHaveValue("+94 71 222 3334");
    await page.getByLabel("Full name").fill("Nimal P.");
    await page.getByLabel("Note for the store (optional)").fill("Call first");

    // While the prices of another business load, no price and no way on are shown.
    await page.route("**/checkout", async (route) => {
      if (route.request().method() === "POST") {
        await new Promise((resolve) => setTimeout(resolve, 700));
      }
      await route.continue().catch(() => {});
    });
    await change(page).click();
    await choose(page, "Galle Hardware");
    await expect(seen(page, "Rs 800")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Review order" })).toHaveCount(0);
    await expect(seen(page, "Rs 1,000").first()).toBeVisible();
    await page.unrouteAll({ behavior: "wait" });
    await expect(
      page.getByText("Prices changed for Galle Hardware. Check the new total."),
    ).toBeVisible();
    // What they typed stays; what was filled in for the other business does not.
    await expect(page.getByLabel("Full name")).toHaveValue("Nimal P.");
    await expect(page.getByLabel("Note for the store (optional)")).toHaveValue("Call first");
    await expect(page.getByLabel("WhatsApp number")).toHaveValue("+94 77 123 4567");
    await expect(page.getByLabel("Shop name (optional)")).toHaveValue("Galle Hardware");
    await expectAccessible(page);

    await page.getByRole("button", { name: "Review order" }).click();
    await expect(page.getByRole("heading", { name: "Review your order" })).toBeFocused();
    await expect(page.getByText("Ordering for Galle Hardware")).toBeVisible();
    await expect(change(page)).toHaveCount(0);
    await expectAccessible(page);
    await page.getByRole("button", { name: "Send order on WhatsApp" }).click();
    await expect(savedHeading(page, 1)).toBeVisible();
    // A business's order is not in the person's own purchases.
    await expect(page.getByRole("link", { name: "See all your purchases" })).toHaveCount(0);

    // The next order remembers Galle Hardware, and goes to Kandy Traders instead.
    await addLamp(page, store);
    await page.goto(`/${store}/checkout`);
    await expect(seen(page, "Galle Hardware")).toBeVisible();
    await change(page).click();
    await choose(page, "Kandy Traders");
    await expect(seen(page, "Rs 800").first()).toBeVisible();
    await page.getByRole("button", { name: "Review order" }).click();
    await expect(page.getByText("Ordering for Kandy Traders")).toBeVisible();
    await page.getByRole("button", { name: "Send order on WhatsApp" }).click();
    await expect(savedHeading(page, 2)).toBeVisible();
    expect((await storeOrderPricing(store)).map(({ trade, total }) => [trade, total])).toEqual([
      [false, 100_000],
      [true, 80_000],
    ]);

    // Each order is in its own business's Purchases only.
    for (const [business, number, other] of [
      [galle, 1, 2],
      [kandy, 2, 1],
    ] as const) {
      await page.goto(`/w/${business}/purchases`);
      await expect(
        page.getByText(new RegExp(`[A-Z]{2}-0000${number}`)).filter({ visible: true }),
      ).toBeVisible();
      await expect(page.getByText(new RegExp(`[A-Z]{2}-0000${other}`))).toHaveCount(0);
    }
    await page.goto("/account/purchases");
    await expect(page.getByRole("heading", { name: "No purchases yet" })).toBeVisible();
    await context.close();
  });
}

test("a choice changed in another tab never saves the order for the wrong business", async ({
  browser,
  baseURL,
}) => {
  const store = await openStore(browser, baseURL!);
  const { context, page, kandy } = await openBuyer(browser, baseURL!, store, viewports.phone);
  await addLamp(page, store);
  await page.goto(`/${store}/checkout`);
  await page.getByRole("button", { name: "Choose a business" }).click();
  await choose(page, "Kandy Traders");
  await expect(seen(page, "Rs 800").first()).toBeVisible();
  await page.getByRole("button", { name: "Review order" }).click();
  await expect(page.getByText("Ordering for Kandy Traders")).toBeVisible();

  const other = await context.newPage();
  await other.goto(`/${store}/cart`);
  await change(other).click();
  await choose(other, "Galle Hardware");
  await expect(seen(other, "Rs 1,000").first()).toBeVisible();

  const alert = page.getByRole("main").getByRole("alert");
  await page.getByRole("button", { name: "Send order on WhatsApp" }).click();
  await expect(alert).toContainText("This order is now for a different buyer.");
  await expect(seen(page, "Galle Hardware")).toBeVisible();
  await expect(seen(page, "Rs 1,000").first()).toBeVisible();
  expect(await storeOrders(store)).toHaveLength(0);

  // The chosen business is suspended while its order is being reviewed.
  await change(page).click();
  await choose(page, "Kandy Traders");
  await expect(alert).toHaveCount(0);
  await expect(seen(page, "Rs 800").first()).toBeVisible();
  await page.getByRole("button", { name: "Review order" }).click();
  await setBusinessStatus(kandy, "suspended");
  await page.getByRole("button", { name: "Send order on WhatsApp" }).click();
  await expect(alert).toContainText("This order is now for a different buyer.");
  await expect(seen(page, "Galle Hardware")).toBeVisible();
  // Their only business now, as for anyone with one business.
  await expect(change(page)).toHaveCount(0);
  expect(await storeOrders(store)).toHaveLength(0);
  await context.close();
});

test("a lost answer and then another business is told about the first order", async ({
  browser,
  baseURL,
}) => {
  const store = await openStore(browser, baseURL!);
  const { context, page } = await openBuyer(browser, baseURL!, store, viewports.phone);
  await addLamp(page, store);
  await page.goto(`/${store}/checkout`);
  await page.getByRole("button", { name: "Choose a business" }).click();
  await choose(page, "Galle Hardware");
  await page.getByRole("button", { name: "Review order" }).click();
  // The order reaches the server; no answer to it, or to asking about it, comes back.
  let sent = false;
  await page.route("**/checkout", async (route) => {
    const body = route.request().postData() ?? "";
    if (route.request().method() !== "POST" || !body.includes("submissionId")) {
      return route.continue();
    }
    if (!sent) await route.fetch();
    sent = true;
    return route.abort();
  });
  await page.getByRole("button", { name: "Send order on WhatsApp" }).click();
  const alert = page.getByRole("main").getByRole("alert");
  await expect(alert).toContainText("We can’t check yet.");
  await page.unrouteAll();

  await page.getByRole("button", { name: "Edit details" }).click();
  await change(page).click();
  await choose(page, "Kandy Traders");
  await expect(seen(page, "Rs 800").first()).toBeVisible();
  await page.getByRole("button", { name: "Review order" }).click();
  await page.getByRole("button", { name: "Send order on WhatsApp" }).click();
  await expect(alert).toContainText(/Order [A-Z]{2}-00001 was already saved before your changes\./);
  expect(await storeOrders(store)).toHaveLength(1);
  await context.close();
});

test("the store header leads to signing in or the account on computers", async ({
  browser,
  baseURL,
}) => {
  const store = await openStore(browser, baseURL!);
  const context = await browser.newContext({ baseURL, viewport: viewports.desktop });
  const page = await context.newPage();
  const banner = page.getByRole("banner");
  const signInLink = banner.getByRole("link", { name: "Sign in", exact: true });
  for (const path of ["", "/products", "/cart"]) {
    await page.goto(`/${store}${path}`);
    await expect(signInLink).toBeVisible();
  }
  await expectAccessible(page);
  // A guest signs in and comes back to the page they were on.
  await signInLink.click();
  await expect(page).toHaveURL(new RegExp(`/sign-in\\?next=%2F${store}%2Fcart$`));

  // With a business: its name, and the workspace, whose account menu has their own purchases.
  await signIn(context, await createUser("Account Buyer"), baseURL!);
  await createBusiness(page, "Matara Stores", uniqueSlug("matara"));
  await page.goto(`/${store}`);
  const account = banner.getByRole("link", { name: "Buying as Matara Stores" });
  await account.click();
  await expect(page).toHaveURL(/\/w\/matara-/);

  // Phones have it in the bottom bar instead.
  await page.setViewportSize(viewports.phone);
  await page.goto(`/${store}`);
  await expect(account).toBeHidden();
  await expect(
    page
      .getByRole("navigation", { name: "Store shortcuts" })
      .getByRole("link", { name: "Account" }),
  ).toBeVisible();
  await context.close();
});
