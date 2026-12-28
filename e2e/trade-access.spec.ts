import { expect, test } from "@playwright/test";
import { expectAccessible } from "./support/axe";
import { withdrawInvitations } from "./support/catalog";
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
  // Without a list besides Retail the store offers no trade prices.
  await seller.goto(`/${store}`);
  await expect(seller.getByRole("navigation", { name: "Store" })).toBeVisible();
  await expect(seller.getByRole("link", { name: "Trade prices" })).toHaveCount(0);
  await seller.goto(`/w/${store}/price-lists`);
  await seller.getByRole("button", { name: "New price list" }).click();
  const dialog = seller.getByRole("dialog", { name: "New price list" });
  await dialog.getByLabel("Name").fill("Reseller");
  await dialog.getByLabel("Label for buyers").fill("Reseller price");
  await dialog.getByRole("button", { name: "Add price list" }).click();
  await expect(seller.getByText("Price list added").first()).toBeVisible();

  // A guest is asked to sign in, and comes back here afterwards.
  const guest = await browser.newContext();
  const guestPage = await guest.newPage();
  await guestPage.goto(`/${store}`);
  await guestPage
    .getByRole("navigation", { name: "Store" })
    .getByRole("link", { name: "Trade prices" })
    .click();
  await expect(guestPage).toHaveURL(new RegExp(`/${store}/trade$`));
  await expect(guestPage.getByRole("heading", { name: "Trade prices" })).toBeVisible();
  const signInLink = guestPage.getByRole("link", { name: "Sign in to ask for trade prices" });
  await expect(signInLink).toHaveAttribute(
    "href",
    `/sign-in?next=${encodeURIComponent(`/${store}/trade`)}`,
  );
  await expectAccessible(guestPage);
  await guest.close();

  // A signed-in person with no business adds one and returns to the store.
  const buyerContext = await browser.newContext();
  const page = await buyerContext.newPage();
  const buyer = await createUser("Trade Buyer");
  // createUser invites everyone to sell; this person only buys.
  await withdrawInvitations(buyer.email);
  await signIn(buyerContext, buyer, baseURL!);
  await page.goto(`/${store}/trade`);
  await page.getByRole("link", { name: "Add your business" }).click();
  await expect(page).toHaveURL(/\/w\/new\?next=/);
  await expect(page.getByLabel("Store link")).toHaveCount(0);
  await expectAccessible(page);
  await page.getByLabel("Business name").fill("Kandy Resellers");
  await page.getByLabel("WhatsApp number").fill("077 765 4321");
  await page.getByLabel("City").fill("Kandy");
  await page.getByRole("button", { name: "Add business" }).click();
  await expect(page).toHaveURL(new RegExp(`/${store}/trade$`));

  // The request.
  await expect(page.getByText("Buying as Kandy Resellers")).toBeVisible();
  await expect(page.getByText(/sees your business name, city and WhatsApp number/)).toBeVisible();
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

  // The seller sees the open request in the sidebar count and approves it with a list.
  await seller.goto(`/w/${store}/trade-requests`);
  await expect(seller.getByRole("heading", { name: "Customers", level: 1 })).toBeVisible();
  await expect(
    seller.getByRole("link", { name: /^Customers\W*1 open request$/ }).first(),
  ).toBeAttached();
  const requests = seller.getByRole("list", { name: "Open requests" });
  await expect(requests.getByRole("heading", { name: "Kandy Resellers" })).toBeVisible();
  await expect(requests.getByText("We sell hardware in Kandy.")).toBeVisible();
  await expect(requests.getByText("Kandy", { exact: true })).toBeVisible();
  await expect(requests.getByRole("link", { name: /\+94 77 765 4321/ })).toHaveAttribute(
    "href",
    "https://wa.me/94777654321",
  );
  await expectAccessible(seller);
  await requests.getByLabel("Price list").selectOption({ label: "Reseller" });
  await requests.getByRole("button", { name: "Approve Kandy Resellers" }).click();
  await expect(seller.getByText("Kandy Resellers approved").first()).toBeVisible();
  await expect(seller.getByText("No open requests")).toBeVisible();

  // The buyer now sees the approval.
  await page.reload();
  await expect(page.getByRole("status").getByText("Approved", { exact: true })).toBeVisible();

  // The seller finds them under Customers and revokes their access.
  await seller.goto(`/w/${store}/customers`);
  const customers = seller.getByRole("table", { name: "Trade customers" });
  await expect(customers.getByRole("cell", { name: /^Kandy Resellers/ })).toBeVisible();
  await expect(customers.getByLabel("Price list for Kandy Resellers")).toHaveValue(/.+/);
  await expectAccessible(seller);
  await customers.getByRole("button", { name: "Revoke Kandy Resellers" }).click();
  const revoke = seller.getByRole("dialog", { name: "Revoke Kandy Resellers?" });
  await expectAccessible(seller);
  await revoke.getByRole("button", { name: "Revoke access" }).click();
  await expect(seller.getByText("Kandy Resellers revoked").first()).toBeVisible();
  await expect(seller.getByRole("heading", { name: "Customers", level: 1 })).toBeFocused();
  await seller.getByRole("link", { name: /^Declined and revoked/ }).click();
  const ended = seller.getByRole("table", { name: "Declined and revoked" });
  await expect(ended.getByRole("cell", { name: /^Kandy Resellers/ })).toBeVisible();
  await expect(ended.getByText("Revoked", { exact: true })).toBeVisible();

  await page.reload();
  await expect(page.getByRole("status").getByText("Access ended", { exact: true })).toBeVisible();
  await buyerContext.close();
  await sellerContext.close();
});

test("the store's own owner is told it is their store", async ({ page, context, baseURL }) => {
  await signIn(context, await createUser("Own Store Owner"), baseURL!);
  const store = uniqueSlug("own");
  await createBusiness(page, "Own Store Traders", store);
  await page.goto(`/${store}/trade`);
  await expect(page.getByText("This is your store.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Ask for trade prices" })).toHaveCount(0);
});
