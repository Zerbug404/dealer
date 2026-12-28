import { expect, test, type Page } from "@playwright/test";
import { expectAccessible } from "./support/axe";
import { seedLargeCatalog, seedProducts, seedTradeAccess } from "./support/catalog";
import { createUser, signIn } from "./support/supabase";
import { createBusiness, uniqueSlug } from "./support/workspace";

const phone = { width: 360, height: 780 };
const desktop = { width: 1440, height: 900 };

const sidewaysScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

/** The search box's left edge and width: it must not jump when the logos change. */
async function searchBox(page: Page) {
  const box = await page.getByLabel("Search products").boundingBox();
  return { x: Math.round(box!.x), width: Math.round(box!.width) };
}

test("the store's logo takes DEALER's place once the store's own has scrolled away", async ({
  browser,
  page,
  context,
  baseURL,
}) => {
  await signIn(context, await createUser("Header Owner"), baseURL!);
  const slug = uniqueSlug("header");
  await createBusiness(page, "Header Traders", slug);
  await seedLargeCatalog(slug, 60, 6);

  for (const viewport of [phone, desktop]) {
    const guestContext = await browser.newContext({ viewport });
    const guest = await guestContext.newPage();
    await guest.goto(`/${slug}`);
    const bar = guest.locator("header[data-store-bar]");
    const storeMark = bar.getByRole("link", { name: "Header Traders, store home" });
    await expect(bar.getByRole("img", { name: "DEALER" }).first()).toBeVisible();
    await expect(storeMark).toBeHidden();
    const before = await searchBox(guest);

    await guest.evaluate(() => window.scrollTo(0, 800));
    await expect(storeMark).toBeVisible();
    // DEALER stays in the bar, as a mark and not as a link away from the store.
    await expect(bar.getByRole("img", { name: "DEALER" }).filter({ visible: true })).toHaveCount(1);
    await expect(bar.getByRole("link", { name: "DEALER" })).toHaveCount(0);
    await expect
      .poll(async () => (await searchBox(guest)).width, { message: "search keeps its size" })
      .toBe(before.width);
    if (viewport === desktop) expect((await searchBox(guest)).x).toBe(before.x);
    await expectAccessible(guest);

    await guest.evaluate(() => window.scrollTo(0, 0));
    await expect(storeMark).toBeHidden();
    await guestContext.close();
  }
});

test("a guest browses by category, searches from any page and goes back", async ({
  browser,
  page,
  context,
  baseURL,
}) => {
  await signIn(context, await createUser("Browse Owner"), baseURL!);
  const slug = uniqueSlug("browse");
  await createBusiness(page, "Browse Traders", slug);
  await seedLargeCatalog(slug, 60, 6);

  // Phone: tiles lead to the full list, chips change the category, Back retraces the way.
  const phoneContext = await browser.newContext({ viewport: phone });
  const guest = await phoneContext.newPage();
  await guest.goto(`/${slug}`);
  await guest.getByRole("link", { name: "View all 6" }).click();
  await expect(guest).toHaveURL(new RegExp(`/${slug}/categories$`));
  await guest.getByRole("link", { name: /^All products/ }).click();
  const chips = guest.getByRole("navigation", { name: "Categories" }).filter({ visible: true });
  await expect(chips.getByRole("link", { name: "All", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await chips.getByRole("link").nth(2).click();
  await expect(guest).toHaveURL(/\/products\?category=/);
  await expect(chips.getByRole("link").nth(2)).toHaveAttribute("aria-current", "page");
  await guest.getByRole("link", { name: "Back", exact: true }).click();
  await expect(guest).toHaveURL(new RegExp(`/${slug}/products$`));
  await guest.getByRole("link", { name: "Back", exact: true }).click();
  await expect(guest).toHaveURL(new RegExp(`/${slug}/categories$`));

  // A link to an earlier page is a step on, not a step back.
  await guest.getByRole("link", { name: /^All products/ }).click();
  await chips.getByRole("link").nth(1).click();
  await expect(guest).toHaveURL(/\?category=range-1$/);
  await chips.getByRole("link", { name: "All", exact: true }).click();
  await expect(guest).toHaveURL(new RegExp(`/${slug}/products$`));
  await guest.getByRole("link", { name: "Back", exact: true }).click();
  await expect(guest).toHaveURL(/\?category=range-1$/);

  // From a product, Back finds the home page where the buyer left it.
  await guest.goto(`/${slug}`);
  const card = guest.getByRole("main").getByRole("heading", { level: 3 }).nth(4);
  await card.scrollIntoViewIfNeeded();
  const scrolled = await guest.evaluate(() => window.scrollY);
  expect(scrolled).toBeGreaterThan(200);
  await card.getByRole("link").click();
  await expect(guest).toHaveURL(/\/products\/[0-9a-f-]{36}$/);
  await guest.getByRole("link", { name: "Back", exact: true }).click();
  await expect(guest).toHaveURL(new RegExp(`/${slug}$`));
  await expect.poll(() => guest.evaluate(() => window.scrollY)).toBeGreaterThan(scrolled - 100);

  // From checkout, Back goes to the cart, even for someone who arrived there.
  await guest.goto(`/${slug}/checkout`);
  await guest.getByRole("link", { name: "Back", exact: true }).click();
  await expect(guest).toHaveURL(new RegExp(`/${slug}/cart$`));

  // The one search works from pages that list nothing.
  await guest.goto(`/${slug}/cart`);
  await guest.getByLabel("Search products").fill("nothing-like-this");
  await guest.getByLabel("Search products").press("Enter");
  await expect(guest).toHaveURL(/\/products\?q=nothing-like-this/);
  await expect(guest.getByLabel("Search products")).toHaveValue("nothing-like-this");

  // Arriving straight on an inner page, Back leads to the store and not away from it.
  await guest.goto(`/${slug}/about`);
  await guest.goto(`/${slug}/cart`);
  await guest.getByRole("link", { name: "Back", exact: true }).click();
  await expect(guest).toHaveURL(new RegExp(`/${slug}$`));
  await phoneContext.close();

  // Computer: the column replaces chips and the Categories tab, and marks where you are.
  const deskContext = await browser.newContext({ viewport: desktop });
  const desk = await deskContext.newPage();
  await desk.goto(`/${slug}`);
  const tabs = desk.getByRole("navigation", { name: "Store", exact: true });
  await expect(tabs.getByRole("link", { name: "Categories" })).toHaveCount(0);
  const column = desk.getByRole("navigation", { name: "Categories" }).filter({ visible: true });
  await column.getByRole("link").nth(1).click();
  await expect(desk).toHaveURL(/\/products\?category=/);
  await expect(column.getByRole("link").nth(1)).toHaveAttribute("aria-current", "page");
  await expectAccessible(desk);

  // Signing in from the bar returns to the same page.
  const signInLink = desk.locator("header[data-store-bar]").getByRole("link", { name: "Sign in" });
  await expect(signInLink).toHaveAttribute(
    "href",
    new RegExp(`next=${encodeURIComponent(`/${slug}/products?category=`)}`),
  );
  await deskContext.close();
});

test("the pricing button tells an approved buyer their list, and a guest nothing", async ({
  browser,
  page,
  context,
  baseURL,
}) => {
  await signIn(context, await createUser("Pricing Seller"), baseURL!);
  const store = uniqueSlug("pricing");
  await createBusiness(page, "Pricing Traders", store);
  await seedProducts(store, [{ name: "Desk fan", sku: "FAN-1", price: 100_000 }]);

  const buyerContext = await browser.newContext();
  await signIn(buyerContext, await createUser("Pricing Buyer"), baseURL!);
  const buyer = await buyerContext.newPage();
  const buyerSlug = uniqueSlug("buyer");
  await createBusiness(buyer, "Pricing Buyer Shop", buyerSlug);
  await seedTradeAccess(store, buyerSlug, "Wholesale", [{ sku: "FAN-1", price: 80_000 }]);

  await buyer.goto(`/${store}`);
  await expect(buyer.getByRole("link", { name: "You see: Wholesale price" })).toBeVisible();
  await buyerContext.close();

  const guestContext = await browser.newContext();
  const guest = await guestContext.newPage();
  const html = await (await guest.goto(`/${store}`))!.text();
  await expect(guest.getByRole("link", { name: "Business pricing", exact: true })).toBeVisible();
  expect(html).not.toContain("Wholesale price");
  expect(html).not.toContain("Pricing Buyer Shop");
  await guestContext.close();
});

test("a store stays usable with large text", async ({ browser, page, context, baseURL }) => {
  await signIn(context, await createUser("Large Text Owner"), baseURL!);
  const slug = uniqueSlug("large");
  await createBusiness(page, "Large Text Distribution Company", slug);
  await seedLargeCatalog(slug, 30, 6);

  // Browsers enlarge a page by giving it fewer pixels: 360 px at 150% and 200%.
  for (const width of [240, 180]) {
    const guestContext = await browser.newContext({ viewport: { width, height: 390 } });
    const guest = await guestContext.newPage();
    for (const path of ["", "/products", "/categories", "/about", "/cart", "/checkout"]) {
      await guest.goto(`/${slug}${path}`);
      await expect(guest.locator("header[data-store-bar]")).toBeVisible();
      await expect(guest.getByRole("contentinfo")).toBeVisible();
      expect(await sidewaysScroll(guest), `${path || "/"} at ${width} px`).toBeLessThanOrEqual(0);
    }
    await guestContext.close();
  }

  // Text alone at twice its size, on a phone.
  const guestContext = await browser.newContext({ viewport: phone });
  const guest = await guestContext.newPage();
  await guest.goto(`/${slug}`);
  await guest.evaluate(() => {
    const sizes = [...document.querySelectorAll<HTMLElement>("body *")].map((element) => {
      const { fontSize, lineHeight } = getComputedStyle(element);
      return { element, font: parseFloat(fontSize) * 2, line: parseFloat(lineHeight) * 2 };
    });
    for (const { element, font, line } of sizes) {
      element.style.fontSize = `${font}px`;
      if (line) element.style.lineHeight = `${line}px`;
    }
  });
  expect(await sidewaysScroll(guest)).toBeLessThanOrEqual(0);
  await guestContext.close();
});
