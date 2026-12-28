import { expect, test } from "@playwright/test";
import { expectAccessible } from "./support/axe";
import { seedProducts, seedProductWithOptions, seedTradeAccess } from "./support/catalog";
import { createUser, signIn } from "./support/supabase";
import { plainText } from "./support/text";
import { createBusiness, uniqueSlug } from "./support/workspace";

// Store search (docs/decisions/0035-store-search-matching.md): words in any order, SKUs
// without hyphens, options, and the same results for a guest and an approved buyer, each
// with their own prices.
test("a buyer finds products however they type the words or the SKU", async ({
  browser,
  baseURL,
}) => {
  const sellerContext = await browser.newContext();
  const seller = await sellerContext.newPage();
  await signIn(sellerContext, await createUser("Search Seller"), baseURL!);
  const slug = uniqueSlug("search");
  await createBusiness(seller, "Search Store", slug);
  await seedProducts(slug, [
    { name: "Wall clock", sku: "CLK-01-B", price: 100_000 },
    { name: "Clock battery", sku: "BAT-7", price: 20_000 },
    { name: "Hidden wall clock", sku: "HID-1", price: 1_000, hidden: true },
  ]);
  await seedProductWithOptions(slug, {
    name: "Cotton shirt",
    optionNames: ["Colour"],
    variants: [{ sku: "SHT-1", price: 150_000, options: { Colour: "Navy" } }],
  });
  await sellerContext.close();

  const guestContext = await browser.newContext({ viewport: { width: 360, height: 780 } });
  const guest = await guestContext.newPage();
  await guest.goto(`/${slug}/products`);
  const names = guest.getByRole("heading", { level: 3 });
  for (const [typed, found] of [
    ["clock wall", ["Wall clock"]],
    ["clk01b", ["Wall clock"]],
    ["navy shirt", ["Cotton shirt"]],
  ] as const) {
    await guest.getByLabel("Search products").fill(typed);
    await guest.getByRole("button", { name: "Search", exact: true }).click();
    await expect(guest.getByRole("heading", { name: `Results for “${typed}”` })).toBeVisible();
    await expect(names).toHaveText([...found]);
  }
  await expect(guest.getByLabel("Sort").locator("option:checked")).toHaveText("Best match");
  await expectAccessible(guest);

  const buyerContext = await browser.newContext();
  const buyer = await buyerContext.newPage();
  await signIn(buyerContext, await createUser("Search Buyer"), baseURL!);
  const buyerSlug = uniqueSlug("buyer");
  await createBusiness(buyer, "Search Buyer Shop", buyerSlug);
  await seedTradeAccess(slug, buyerSlug, "Wholesale");
  await buyer.goto(`/${slug}/products?q=clock+wall`);
  await expect(buyer.getByRole("heading", { level: 3 })).toHaveText(["Wall clock"]);
  await expect(buyer.getByText("Rs 800", { exact: true })).toBeVisible();
  await buyerContext.close();

  // The same search as a guest carries no trade price or label, not even in page data.
  const html = plainText(await (await guest.goto(`/${slug}/products?q=clock+wall`))!.text());
  expect(html).toContain("Wall clock");
  expect(html).toContain("Rs 1,000");
  expect(html).not.toContain("Rs 800");
  expect(html).not.toContain("Wholesale price");
  expect(html).not.toMatch(/\\?"trade\\?":\{/);
  await guestContext.close();
});
