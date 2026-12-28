import { expect, test } from "@playwright/test";
import { expectAccessible } from "./support/axe";
import { seedProducts } from "./support/catalog";
import { createUser, signIn } from "./support/supabase";
import { createBusiness, uniqueSlug } from "./support/workspace";

// Purchases (docs/specs/M4-orders.md, ticket 6): reached from the sidebar; empty until
// the business orders from another store. Listing is covered by the database tests.

test("a new business has no purchases yet", async ({ page, context, baseURL }) => {
  await signIn(context, await createUser("Purchases Owner"), baseURL!);
  const slug = uniqueSlug("purchases");
  await createBusiness(page, "Purchase Traders", slug);
  await page.getByRole("link", { name: "Purchases" }).first().click();
  await expect(page).toHaveTitle("Purchases · DEALER");
  await expect(page.getByRole("heading", { name: "No purchases yet" })).toBeVisible();
  await expectAccessible(page);
});

test("a person without a business finds their order in Your purchases", async ({
  browser,
  page,
  context,
  baseURL,
}) => {
  await signIn(context, await createUser("Own Seller"), baseURL!);
  const slug = uniqueSlug("own");
  await createBusiness(page, "Own Traders", slug);
  await seedProducts(slug, [{ name: "Desk lamp", sku: "LAMP-1", price: 99_000 }]);

  const buyerContext = await browser.newContext({ viewport: { width: 360, height: 780 } });
  await buyerContext.route("https://wa.me/**", (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: "<title>WhatsApp</title>" }),
  );
  const buyer = await buyerContext.newPage();
  // Signed out, the page asks for sign-in and says nothing else.
  await buyer.goto("/account/purchases");
  await expect(buyer).toHaveURL(/\/sign-in\?next=%2Faccount%2Fpurchases$/);

  await signIn(buyerContext, await createUser("Own Buyer"), baseURL!);
  await buyer.goto("/account/purchases");
  await expect(buyer.getByRole("heading", { name: "No purchases yet" })).toBeVisible();
  await expectAccessible(buyer);

  await buyer.goto(`/${slug}/products`);
  await buyer.getByRole("button", { name: "Add Desk lamp to cart" }).click();
  await expect(
    buyer.getByRole("banner").getByRole("link", { name: /^Cart, 1 product/ }),
  ).toBeVisible();
  await buyer.goto(`/${slug}/checkout`);
  await expect(buyer.getByText(/^Ordering for yourself\./)).toBeVisible();
  await buyer.getByLabel("WhatsApp number").fill("077 123 4567");
  await buyer.getByRole("button", { name: "Review order" }).click();
  await buyer.getByRole("button", { name: "Send order on WhatsApp" }).click();
  await expect(buyer.getByRole("heading", { name: /^Order .+-00001 is saved$/ })).toBeVisible();
  await expectAccessible(buyer);
  await buyer.getByRole("link", { name: "See all your purchases" }).click();
  await expect(buyer).toHaveTitle("Your purchases · DEALER");
  const order = buyer.getByRole("link", { name: /Own Traders.*-00001/ });
  await expect(order).toBeVisible();
  await expectAccessible(buyer);

  // Creating a business does not move the order into it.
  const buyerSlug = uniqueSlug("later");
  await createBusiness(buyer, "Later Traders", buyerSlug);
  await buyer.goto(`/w/${buyerSlug}/purchases`);
  await expect(buyer.getByRole("heading", { name: "No purchases yet" })).toBeVisible();
  await buyer.goto("/account/purchases");
  await order.click();
  await expect(buyer).toHaveURL(/\/o\//);
  await expect(buyer.getByText("Desk lamp")).toBeVisible();
  await buyerContext.close();
});
