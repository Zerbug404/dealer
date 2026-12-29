import { expect, test } from "@playwright/test";
import { expectAccessible } from "./support/axe";
import { seedProductWithOptions, seedProducts } from "./support/catalog";
import { createUser, signIn } from "./support/supabase";
import { createBusiness, uniqueSlug } from "./support/workspace";

for (const [label, viewport] of [
  ["phone", { width: 360, height: 780 }],
  ["desktop", { width: 1440, height: 900 }],
] as const) {
  test(`a guest sees the store header and its active product count (${label})`, async ({
    browser,
    page,
    context,
    baseURL,
  }) => {
    await signIn(context, await createUser("Store Owner"), baseURL!);
    const slug = uniqueSlug("store");
    await createBusiness(page, "Harbour Traders", slug);
    await seedProducts(slug, [
      { name: "Shown cable", sku: "CBL-1", price: 99_000 },
      { name: "Hidden cable", sku: "CBL-2", price: 99_000, hidden: true },
    ]);

    // axe needs a page from its own context, not browser.newPage().
    const guestContext = await browser.newContext({ viewport });
    const guest = await guestContext.newPage();
    await guest.goto(`/s/${slug.toUpperCase()}`);
    await expect(guest.getByRole("heading", { level: 1, name: "Harbour Traders" })).toBeVisible();
    // Phones leave the product count out, to bring the first product up.
    if (label === "desktop") await expect(guest.getByText(/· 1 product$/)).toBeVisible();
    const contact = guest.getByRole("link", { name: "Contact on WhatsApp" });
    await expect(contact).toHaveAttribute(
      "href",
      `https://wa.me/94771234567?text=${encodeURIComponent("Hello Harbour Traders, I found your store on DEALER.")}`,
    );
    // Home: new arrivals show; Featured is left out while nothing is featured.
    await expect(guest.getByRole("heading", { name: "New arrivals" })).toBeVisible();
    await expect(guest.getByRole("link", { name: "Shown cable", exact: true })).toBeVisible();
    await expect(guest.getByRole("heading", { name: "Featured" })).toHaveCount(0);
    await expect(guest.getByText("Hidden cable")).toHaveCount(0);
    await expectAccessible(guest);

    // On phones the store's name opens the About page; computers have tabs.
    const tabs = guest.getByRole("navigation", { name: "Store", exact: true });
    const about = tabs.getByRole("link", { name: "About" });
    if (label === "desktop") await about.click();
    else await guest.getByRole("link", { name: "Harbour Traders", exact: true }).click();
    await expect(guest.getByRole("heading", { name: "About Harbour Traders" })).toBeVisible();
    if (label === "desktop") await expect(about).toHaveAttribute("aria-current", "page");
    // The title streams in after the page content on client navigation.
    await expect(guest).toHaveTitle(/^About · /);
    await expectAccessible(guest);
    await (label === "desktop" ? tabs : guest.getByRole("navigation", { name: "Store shortcuts" }))
      .getByRole("link", { name: "Categories" })
      .click();
    await expect(guest.getByRole("heading", { name: "No categories yet" })).toBeVisible();
    await guestContext.close();
  });
}

test("an unknown store shows the same neutral page as a malformed link", async ({ page }) => {
  for (const path of ["/no-such-store-here", "/s/Bad--Slug"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "This store is not available" })).toBeVisible();
    await expect(page).toHaveTitle("Store not available · DEALER");
  }
  await expectAccessible(page);
});

test("a guest searches, filters and sorts the store's products", async ({
  browser,
  page,
  context,
  baseURL,
}) => {
  await signIn(context, await createUser("Store Products Owner"), baseURL!);
  const slug = uniqueSlug("shop");
  await createBusiness(page, "Shop Products", slug);
  await seedProducts(slug, [
    { name: "USB-C cable", sku: "CBL-1", price: 99_000, stock: 0 },
    { name: "Wall charger", sku: "CHR-1", price: 250_000 },
    { name: "Earbuds", sku: "AUD-1", price: 500_000 },
    { name: "Secret item", sku: "SEC-1", price: 1_000, hidden: true },
  ]);

  // axe needs a page from its own context, not browser.newPage().
  const guestContext = await browser.newContext();
  const guest = await guestContext.newPage();
  await guest.goto(`/${slug}`);
  await guest
    .getByRole("navigation", { name: "Store", exact: true })
    .getByRole("link", { name: "Products", exact: true })
    .click();
  await expect(guest.getByRole("heading", { name: "All products" })).toBeVisible();
  await expect(guest.getByText("Showing 1–3 of 3")).toBeVisible();
  await expect(guest.getByText("Secret item")).toHaveCount(0);
  // The home page stays mounted (hidden) after navigating, so look in this page only.
  await expect(
    guest.getByRole("region", { name: "All products" }).getByText("Out of stock"),
  ).toBeVisible();
  await expectAccessible(guest);

  await guest.getByLabel("Sort").selectOption("price_desc");
  await expect(guest).toHaveURL(new RegExp(`/${slug}/products\\?sort=price_desc$`));
  await expect(guest.getByRole("heading", { level: 3 }).first()).toHaveText("Earbuds");

  await guest.getByLabel("Search products").fill("chr-1");
  await guest.getByRole("button", { name: "Search", exact: true }).click();
  await expect(guest.getByRole("heading", { name: "Results for “chr-1”" })).toBeVisible();
  await expect(guest.getByRole("heading", { level: 3 })).toHaveText(["Wall charger"]);

  await guest.goto(`/${slug}/products?q=nothing-like-this`);
  await expect(guest.getByRole("heading", { name: "No products match" })).toBeVisible();
  await guest.getByRole("link", { name: "See all products" }).click();
  await expect(guest.getByText("Showing 1–3 of 3")).toBeVisible();

  // Clearing empties the filters, so the next choice does not send the old ones again.
  const search = guest.getByLabel("Search products");
  const inStock = guest.getByLabel("In stock only");
  await expect(search).toHaveValue("");
  await search.fill("earbuds");
  await search.press("Enter");
  await expect(guest.getByRole("heading", { name: "Results for “earbuds”" })).toBeVisible();
  await inStock.check();
  await guest.getByRole("button", { name: "Apply filters" }).click();
  await expect(guest).toHaveURL(/\?q=earbuds&stock=in$/);
  await guest.getByRole("link", { name: "Clear filters" }).click();
  // The search stays: it has its own way out.
  await expect(guest).toHaveURL(/\/products\?q=earbuds$/);
  await expect(inStock).not.toBeChecked();
  await guest.getByRole("button", { name: "Clear search" }).click();
  await search.press("Enter");
  await expect(guest.getByText("Showing 1–3 of 3")).toBeVisible();
  await guest.getByLabel("Sort").selectOption("price_asc");
  await expect(guest).toHaveURL(new RegExp(`/${slug}/products\\?sort=price_asc$`));
  await expect(guest.getByText("Showing 1–3 of 3")).toBeVisible();

  // The browser's Back returns the fields to what the page shows.
  await search.fill("charger");
  await search.press("Enter");
  await expect(guest.getByRole("heading", { name: "Results for “charger”" })).toBeVisible();
  await guest.goBack();
  await expect(guest).toHaveURL(/\?sort=price_asc$/);
  await expect(search).toHaveValue("");
  await expect(guest.getByLabel("Sort")).toHaveValue("price_asc");
  await guestContext.close();
});

for (const [label, viewport] of [
  ["phone", { width: 360, height: 780 }],
  ["desktop", { width: 1440, height: 900 }],
] as const) {
  test(`a guest opens a product, picks options and shares it (${label})`, async ({
    browser,
    page,
    context,
    baseURL,
  }) => {
    await signIn(context, await createUser("Product Page Owner"), baseURL!);
    const slug = uniqueSlug("item");
    await createBusiness(page, "Item Traders", slug);
    const id = await seedProductWithOptions(slug, {
      name: "Polo shirt",
      optionNames: ["Size", "Colour"],
      minOrderQty: 6,
      description: "Cotton pique.",
      variants: [
        { sku: "POLO-S-BLK", price: 150_000, options: { Size: "S", Colour: "Black" }, stock: 0 },
        { sku: "POLO-M-BLK", price: 160_000, options: { Size: "M", Colour: "Black" }, stock: 3 },
        { sku: "POLO-M-WHT", price: 170_000, options: { Size: "M", Colour: "White" }, stock: 40 },
      ],
    });

    const guestContext = await browser.newContext({ viewport });
    const guest = await guestContext.newPage();
    await guest.goto(`/${slug}/products`);
    await guest.getByRole("link", { name: "Polo shirt", exact: true }).click();
    await expect(guest).toHaveURL(new RegExp(`/${slug}/products/${id}$`));
    await expect(guest.getByRole("heading", { level: 2, name: "Polo shirt" })).toBeVisible();
    // Page data carries a stock status, never stock numbers.
    expect(await guest.content()).not.toMatch(/stockQty|lowStockLevel/);
    // The first variant in stock is chosen: M, Black, low stock.
    // Phones repeat the price in the bar at the bottom.
    const article = guest.getByRole("article").filter({ visible: true });
    await expect(article.getByText("Rs 1,600", { exact: true })).toBeVisible();
    await expect(guest.getByText("Low stock")).toBeVisible();
    await expect(
      guest.getByRole("listitem").filter({ hasText: "Min 6 pieces: Rs 9,600" }),
    ).toBeVisible();
    await expect(guest.getByText("Cotton pique.")).toBeVisible();
    // After a client navigation the title streams in after the content.
    await expect(guest).toHaveTitle(/^Polo shirt/);
    await expectAccessible(guest);

    await guest.getByRole("button", { name: "White", exact: true }).click();
    await expect(article.getByText("Rs 1,700", { exact: true })).toBeVisible();
    await expect(guest.getByText("In stock", { exact: true })).toBeVisible();
    await expect(guest.getByRole("button", { name: "S", exact: true })).toBeDisabled();
    await guest.getByRole("button", { name: "Black", exact: true }).click();
    await guest.getByRole("button", { name: "S Sold out" }).click();
    await expect(article.getByText("Rs 1,500", { exact: true })).toBeVisible();
    await expect(guest.getByText("Out of stock")).toBeVisible();

    const share = guest.getByRole("link", { name: "Share on WhatsApp" });
    const href = (await share.getAttribute("href")) ?? "";
    expect(decodeURIComponent(href)).toBe(
      `https://wa.me/?text=Polo shirt\n${baseURL}/${slug}/products/${id}`,
    );
    const ogTitle = guest.locator('meta[property="og:title"]');
    await expect(ogTitle).toHaveAttribute("content", "Polo shirt");
    await expect(guest.locator('meta[property="og:description"]')).toHaveAttribute(
      "content",
      "From Rs 1,500 / piece",
    );

    // A made-up id shows the store's own not-found page (other stores' ids: unit tests).
    await guest.goto(`/${slug}/products/00000000-0000-4000-8000-000000000000`);
    await expect(guest.getByRole("heading", { name: "Product not found" })).toBeVisible();
    await guestContext.close();
  });
}

test("the bottom bar opens the store's main pages on a phone", async ({
  browser,
  page,
  context,
  baseURL,
}) => {
  await signIn(context, await createUser("Bar Owner"), baseURL!);
  const slug = uniqueSlug("bar");
  await createBusiness(page, "Bar Traders", slug);
  await seedProducts(slug, [{ name: "Bar cable", sku: "BAR-1", price: 99_000 }]);

  const guestContext = await browser.newContext({ viewport: { width: 360, height: 780 } });
  const guest = await guestContext.newPage();
  await guest.goto(`/${slug}`);
  const bar = guest.getByRole("navigation", { name: "Store shortcuts" });
  await expect(bar.getByRole("link", { name: "Home" })).toHaveAttribute("aria-current", "page");
  await bar.getByRole("link", { name: "Categories" }).click();
  await expect(guest).toHaveURL(new RegExp(`/${slug}/categories$`));
  await bar.getByRole("link", { name: "Home" }).click();
  await guest
    .getByRole("button", { name: /^Add Bar cable/ })
    .first()
    .click();
  await bar.getByRole("link", { name: "Cart, 1 product" }).click();
  await expect(guest).toHaveURL(new RegExp(`/${slug}/cart$`));

  // Checkout keeps the bottom of the screen for its own button.
  await guest.goto(`/${slug}/checkout`);
  await expect(guest.getByRole("heading", { name: "Your details" })).toBeVisible();
  await expect(bar).toHaveCount(0);

  // Guests can read how their details are used before they give them.
  for (const [name, href] of [
    [/^Terms/, "/terms"],
    [/^Privacy/, "/privacy"],
  ] as const) {
    await expect(guest.getByRole("link", { name })).toHaveAttribute("href", href);
  }

  // Account asks a guest to sign in.
  await guest.goto(`/${slug}`);
  await bar.getByRole("link", { name: "Account" }).click();
  await expect(guest).toHaveURL(/\/sign-in/);
  await guestContext.close();
});
