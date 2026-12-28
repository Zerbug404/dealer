import { expect, test } from "@playwright/test";
import { expectAccessible } from "./support/axe";
import { inviteSeller, withdrawInvitations } from "./support/catalog";
import { createUser, signIn } from "./support/supabase";
import { uniqueSlug } from "./support/workspace";

// A business that only buys (decision 0032), and one that starts to sell later.

for (const width of [360, 1440]) {
  test(`a buying-only business has purchases, team and settings at ${width} px`, async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    const page = await context.newPage();
    const user = await createUser("Kasun Buyer");
    await withdrawInvitations(user.email);
    await signIn(context, user, baseURL!);

    await page.goto("/w/new");
    await page.getByRole("button", { name: "Add business" }).click();
    await expect(page.getByText("Enter the business name.")).toBeVisible();
    await expect(page.getByLabel("Business name")).toBeFocused();
    await expectAccessible(page);
    await page.getByLabel("Business name").fill("Kasun Stores");
    await page.getByLabel("WhatsApp number").fill("077 765 4321");
    await page.getByLabel("City").fill("Kandy");
    await page.getByRole("button", { name: "Add business" }).click();
    await expect(page).toHaveURL(/\/w\/buyer-[0-9a-f]{16}\/purchases$/);
    const base = new URL(page.url()).pathname.replace("/purchases", "");
    await expect(page.getByRole("heading", { name: "Purchases", level: 1 })).toBeVisible();
    await expectAccessible(page);

    // Its pages, and none about selling.
    const menu = page.getByRole("navigation", { name: "Workspace" });
    if (width < 1024) await page.getByRole("button", { name: "More" }).click();
    await expect(menu.getByRole("link").filter({ hasNotText: "Help" })).toHaveText([
      "Purchases",
      "Team",
      "Settings",
    ]);
    await page.goto(base);
    await expect(page).toHaveURL(new RegExp(`${base}/purchases$`));
    for (const path of [
      "analytics",
      "orders",
      "bills",
      "products",
      "products/categories",
      "products/import",
      "price-lists",
      "trade-requests",
      "customers",
      "checkout",
      "storefront",
      "settings/bills",
      "settings/notifications",
    ]) {
      await page.goto(`${base}/${path}`);
      await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
    }
    expect((await page.request.get(`${base}/search?q=kasun`)).status()).toBe(404);
    const store = base.replace("/w", "");
    await page.goto(store);
    await expect(page.getByText("Kasun Stores")).toHaveCount(0);
    await page.goto(`${base}/team`);
    await expect(page.getByText(/Staff can order and see purchases/).first()).toBeVisible();

    // Settings show what a buyer has, and the details can be saved.
    await page.goto(`${base}/settings`);
    await expect(page.getByRole("heading", { name: "Business details" })).toBeVisible();
    for (const text of ["Logo", "Billing", "Add your store", /buyer-/]) {
      await expect(page.getByRole("main").getByText(text, { exact: true })).toHaveCount(0);
    }
    await page.getByLabel("City").fill("Matale");
    await page.getByRole("button", { name: "Save details" }).click();
    await expect(page.getByText("Details saved.")).toBeVisible();
    await expectAccessible(page);

    // Once DEALER invites the owner, the same business gets a store.
    await inviteSeller(user);
    await page.goto(`${base}/purchases`);
    await page.getByRole("link", { name: "Add your store" }).click();
    const slug = uniqueSlug("kasun");
    await page.getByLabel("Store link").fill(slug);
    await page.getByRole("button", { name: "Add store" }).click();
    await expect(page.getByText("Choose a business type.")).toBeVisible();
    await expect(page.getByLabel("Store link")).toHaveValue(slug);
    await page.getByLabel("Business type").first().selectOption("retailer");
    await page.getByRole("button", { name: "Add store" }).click();
    await expect(page).toHaveURL(new RegExp(`/w/${slug}$`));
    await expect(page.getByRole("heading", { name: "Your store is not open yet" })).toBeVisible();
    await page.goto(`/w/${slug}/purchases`);
    await expect(page.getByRole("heading", { name: "Purchases", level: 1 })).toBeVisible();
    await context.close();
  });
}

test("text typed before the page's scripts are ready stays in the store form", async ({
  page,
  context,
  baseURL,
}) => {
  await signIn(context, await createUser("Early Typist"), baseURL!);
  let ready = () => {};
  const scripts = new Promise<void>((resolve) => (ready = resolve));
  await page.route(/_next\/static\/.*\.js/, async (route) => {
    await scripts;
    await route.continue();
  });
  await page.goto("/w/new", { waitUntil: "commit" });
  await page.getByLabel("Business name").fill("Early Traders");
  await page.getByLabel("Business type").selectOption("wholesaler");
  ready();
  // The suggested link shows that the scripts took over with the typed name.
  await expect(page.getByLabel("Store link")).toHaveValue("early-traders");
  const slug = uniqueSlug("early");
  await page.getByLabel("Store link").fill(slug);
  await page.getByLabel("City").fill("Colombo");

  // A refused form keeps every answer too.
  await page.getByRole("button", { name: "Create business" }).click();
  await expect(page.getByText(/Enter a WhatsApp number/)).toBeVisible();
  await expect(page.getByLabel("Business name")).toHaveValue("Early Traders");
  await expect(page.getByLabel("Business type")).toHaveValue("wholesaler");
  await expect(page.getByLabel("Store link")).toHaveValue(slug);
  await page.getByLabel("WhatsApp number").fill("077 123 4567");
  await page.getByRole("button", { name: "Create business" }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${slug}$`));
});
