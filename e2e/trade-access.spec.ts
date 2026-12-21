import { expect, test } from "@playwright/test";
import { expectAccessible } from "./support/axe";
import { createUser, signIn } from "./support/supabase";
import { createBusiness, uniqueSlug } from "./support/workspace";

test("a buyer signs in, adds their business and asks a store for trade prices", async ({
  browser,
  baseURL,
}) => {
  // The seller's store.
  const sellerContext = await browser.newContext();
  const seller = await sellerContext.newPage();
  await signIn(sellerContext, await createUser("Trade Seller"), baseURL!);
  const store = uniqueSlug("seller");
  await createBusiness(seller, "Seller Traders", store);
  await sellerContext.close();

  // A guest is asked to sign in, and comes back here afterwards.
  const guest = await browser.newContext();
  const guestPage = await guest.newPage();
  await guestPage.goto(`/s/${store}/trade`);
  await expect(guestPage.getByRole("heading", { name: "Trade prices" })).toBeVisible();
  const signInLink = guestPage.getByRole("link", { name: "Sign in to ask for trade prices" });
  await expect(signInLink).toHaveAttribute(
    "href",
    `/sign-in?next=${encodeURIComponent(`/s/${store}/trade`)}`,
  );
  await expectAccessible(guestPage);
  await guest.close();

  // A signed-in person with no business adds one and returns to the store.
  const buyerContext = await browser.newContext();
  const page = await buyerContext.newPage();
  await signIn(buyerContext, await createUser("Trade Buyer"), baseURL!);
  await page.goto(`/s/${store}/trade`);
  await page.getByRole("link", { name: "Add your business" }).click();
  await expect(page).toHaveURL(/\/w\/new\?next=/);
  await page.getByLabel("Business name").fill("Kandy Resellers");
  await page.getByLabel("Store link").fill(uniqueSlug("buyer"));
  await page.getByLabel("WhatsApp number").fill("077 765 4321");
  await page.getByLabel("Business type").selectOption("wholesaler");
  await page.getByLabel("City").fill("Kandy");
  await page.getByRole("button", { name: "Create business" }).click();
  await expect(page).toHaveURL(new RegExp(`/s/${store}/trade$`));

  // The request.
  await expect(page.getByText("Buying as Kandy Resellers")).toBeVisible();
  await page.getByLabel("Message (optional)").fill("We sell hardware in Kandy.");
  await expectAccessible(page);
  await page.getByRole("button", { name: "Ask for trade prices" }).click();
  await expect(page.getByRole("status").getByText("Requested")).toBeVisible();
  await expect(page.getByText(/Seller Traders will review your request/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Ask for trade prices" })).toHaveCount(0);

  // After a reload the page shows the same status, and nothing about the seller's lists.
  const response = await page.reload();
  const html = await response!.text();
  expect(html).not.toContain("Retail");
  await expect(page.getByRole("status").getByText("Requested")).toBeVisible();
  await buyerContext.close();
});

test("the store's own owner is told it is their store", async ({ page, context, baseURL }) => {
  await signIn(context, await createUser("Own Store Owner"), baseURL!);
  const store = uniqueSlug("own");
  await createBusiness(page, "Own Store Traders", store);
  await page.goto(`/s/${store}/trade`);
  await expect(page.getByText("This is your store.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Ask for trade prices" })).toHaveCount(0);
});
