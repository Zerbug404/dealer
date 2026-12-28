import { expect, test, type Browser, type Page } from "@playwright/test";
import { expectAccessible } from "./support/axe";
import { seedProducts, storeOrders } from "./support/catalog";
import { createUser, signIn } from "./support/supabase";
import { cartLink, createBusiness, uniqueSlug } from "./support/workspace";

// A checkout whose answer is lost (decision 0028): the order reaches the server, then the
// connection drops. The buyer is told what happened, and one checkout leaves one order.

const viewports = {
  phone: { width: 360, height: 780 },
  desktop: { width: 1440, height: 900 },
} as const;

type Buyer = "guest" | "person" | "business";

async function openStore(browser: Browser, baseURL: string) {
  const context = await browser.newContext({ baseURL });
  await signIn(context, await createUser("Repeat Owner"), baseURL);
  const slug = uniqueSlug("repeat");
  await createBusiness(await context.newPage(), "Repeat Traders", slug);
  await seedProducts(slug, [{ name: "Desk lamp", sku: "LAMP-1", price: 99_000 }]);
  await context.close();
  return slug;
}

async function openBuyer(
  browser: Browser,
  baseURL: string,
  buyer: Buyer,
  viewport: { width: number; height: number },
) {
  const context = await browser.newContext({ baseURL, viewport });
  const user = buyer === "guest" ? null : await createUser("Nimal Perera");
  await context.route("https://wa.me/**", (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: "<title>WhatsApp</title>" }),
  );
  if (user) await signIn(context, user, baseURL);
  const page = await context.newPage();
  if (buyer === "business") await createBusiness(page, "Kandy Traders", uniqueSlug("kandy"));
  return { context, page, user };
}

/**
 * What the connection does to the checkout's calls. "answer lost": the order reaches the server
 * and its answer does not come back. "never sent": it does not reach the server. With "and
 * offline" nothing after it gets through either. Only the first order is affected.
 */
async function dropConnection(
  page: Page,
  kind: "answer lost" | "answer lost and offline" | "never sent",
) {
  let dropped = false;
  await page.route("**/checkout", async (route) => {
    const body = route.request().postData() ?? "";
    if (route.request().method() !== "POST" || !body.includes("submissionId")) {
      return route.continue();
    }
    if (dropped) return kind === "answer lost and offline" ? route.abort() : route.continue();
    dropped = true;
    if (kind !== "never sent") await route.fetch();
    return route.abort();
  });
}

async function addLamp(page: Page, slug: string) {
  await page.goto(`/${slug}/products`);
  await page.getByRole("button", { name: "Add Desk lamp to cart" }).click();
  await expect(cartLink(page, /^Cart, [1-9]/)).toBeVisible();
}

async function review(page: Page, slug: string) {
  await page.goto(`/${slug}/checkout`);
  await page.getByLabel("Full name").fill("Nimal Perera");
  await page.getByLabel("WhatsApp number").fill("077 123 4567");
  await page.getByRole("button", { name: "Review order" }).click();
}

async function send(page: Page, buyer: Buyer) {
  if (buyer === "guest") {
    // Guests pass Cloudflare's check first (CI uses its always-pass test keys).
    await expect(page.locator('input[name="cf-turnstile-response"]')).not.toHaveValue("");
  }
  await page.getByRole("button", { name: "Send order on WhatsApp" }).click();
}

const savedHeading = (page: Page, number: number) =>
  page.getByRole("heading", { name: new RegExp(`^Order [A-Z]{2}-0000${number} is saved$`) });

for (const [label, viewport] of Object.entries(viewports)) {
  for (const buyer of ["guest", "person", "business"] as const) {
    test(`a ${buyer} whose answer is lost gets the saved order (${label})`, async ({
      browser,
      baseURL,
    }) => {
      const slug = await openStore(browser, baseURL!);
      const { context, page } = await openBuyer(browser, baseURL!, buyer, viewport);

      // The page finds out by itself.
      await addLamp(page, slug);
      await review(page, slug);
      await dropConnection(page, "answer lost");
      await send(page, buyer);
      await expect(savedHeading(page, 1)).toBeVisible();
      await expect(page.getByRole("link", { name: /^Open WhatsApp/ })).toBeVisible();
      expect(await storeOrders(slug)).toHaveLength(1);
      await page.close();

      // The same goods again, on purpose, are a second order. This time the buyer stays
      // offline, closes the page and comes back.
      const second = await context.newPage();
      await addLamp(second, slug);
      await review(second, slug);
      await dropConnection(second, "answer lost and offline");
      await send(second, buyer);
      await expect(second.getByRole("main").getByRole("alert")).toHaveText(
        "We can’t check yet. Send again when you are back online. It will not be ordered twice.",
      );
      await second.close();

      const back = await context.newPage();
      await back.goto(`/${slug}/checkout`);
      await expect(savedHeading(back, 2)).toBeVisible();
      await expect(back.getByRole("link", { name: "Open WhatsApp" })).toBeVisible();
      await back.goto(`/${slug}/cart`);
      await expect(back.getByRole("heading", { name: "Your cart is empty" })).toBeVisible();
      expect(await storeOrders(slug)).toHaveLength(2);
      await context.close();
    });
  }

  test(`a buyer is told when nothing was saved, or was before a change (${label})`, async ({
    browser,
    baseURL,
  }) => {
    const slug = await openStore(browser, baseURL!);
    const { context, page } = await openBuyer(browser, baseURL!, "person", viewport);
    const alert = page.getByRole("main").getByRole("alert");

    await addLamp(page, slug);
    await review(page, slug);
    await dropConnection(page, "never sent");
    await send(page, "person");
    await expect(alert).toHaveText("Your order was not saved. Send it again.");
    expect(await storeOrders(slug)).toHaveLength(0);
    await expectAccessible(page);
    await send(page, "person");
    await expect(savedHeading(page, 1)).toBeVisible();
    await page.unrouteAll();

    // Saved without the buyer knowing, then they add another lamp.
    await addLamp(page, slug);
    await review(page, slug);
    await dropConnection(page, "answer lost and offline");
    await send(page, "person");
    await expect(alert).toContainText("We can’t check yet.");
    await page.unrouteAll();
    // The lamp is still in the cart, so its card shows the quantity instead of Add.
    await page.goto(`/${slug}/products`);
    await page.getByRole("button", { name: "More Desk lamp" }).click();
    await expect(page.getByLabel("Quantity of Desk lamp")).toHaveValue("2");
    await page.goto(`/${slug}/checkout`);
    await expect(alert).toContainText(
      /Order [A-Z]{2}-00002 was already saved before your changes\./,
    );
    await expect(alert.getByRole("link", { name: "View order" })).toHaveAttribute(
      "href",
      /\/o\/[A-Za-z0-9_-]{43}$/,
    );
    await expectAccessible(page);

    // Pressing on without choosing tells them again and saves nothing.
    await page.getByLabel("WhatsApp number").fill("077 123 4567");
    await page.getByRole("button", { name: "Review order" }).click();
    await send(page, "person");
    await expect(alert).toContainText("was already saved before your changes.");
    expect(await storeOrders(slug)).toHaveLength(2);

    await alert.getByRole("button", { name: "Send as a new order" }).click();
    await expect(savedHeading(page, 3)).toBeVisible();
    expect((await storeOrders(slug)).map((order) => order.total).sort()).toEqual([
      198_000, 99_000, 99_000,
    ]);
    await context.close();
  });
}

test("a buyer who was signed out finds the order after signing in again", async ({
  browser,
  baseURL,
}) => {
  const slug = await openStore(browser, baseURL!);
  const { context, page, user } = await openBuyer(browser, baseURL!, "person", viewports.phone);
  await addLamp(page, slug);
  await review(page, slug);
  await dropConnection(page, "answer lost and offline");
  await send(page, "person");
  const alert = page.getByRole("main").getByRole("alert");
  await expect(alert).toContainText("We can’t check yet.");
  await page.unrouteAll();

  await context.clearCookies();
  await page.goto(`/${slug}/checkout`);
  await expect(alert).toContainText("already sent from this browser with a different account");
  await expect(alert.getByRole("link")).toHaveCount(0);
  // Details still missing: the notice stays, so the way back to the order is not lost.
  await alert.getByRole("button", { name: "Send as a new order" }).click();
  await expect(page.getByText("Enter your name.")).toBeVisible();
  await expect(alert).toContainText("Sign in with that account to see it.");

  await signIn(context, user!, baseURL!);
  await page.goto(`/${slug}/checkout`);
  await expect(savedHeading(page, 1)).toBeVisible();
  expect(await storeOrders(slug)).toHaveLength(1);
  await context.close();
});
