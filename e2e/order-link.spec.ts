import { expect, test, type Page } from "@playwright/test";
import { expectAccessible } from "./support/axe";
import { seedGuestOrder, seedProducts } from "./support/catalog";
import { createUser, signIn } from "./support/supabase";
import { createBusiness, uniqueSlug } from "./support/workspace";

// Who an order link opens for (decision 0030): the link alone, the number check, the seller's
// team, and a replaced link. The database tests cover every kind of order and visitor.

const personal = /Perera|77 888 9990|778889990/;

/** What the page holds for the visitor, not only what it shows. */
async function expectNothingPersonal(page: Page) {
  expect((await page.content()).match(personal)?.[0]).toBeUndefined();
}

for (const width of [360, 1440]) {
  test(`an order link opens for the buyer and the seller only at ${width} px`, async ({
    browser,
    baseURL,
  }) => {
    const viewport = { width, height: 900 };
    const sellerContext = await browser.newContext({ viewport });
    await sellerContext.route("https://wa.me/**", (route) =>
      route.fulfill({ status: 200, contentType: "text/html", body: "<title>WhatsApp</title>" }),
    );
    const seller = await sellerContext.newPage();
    await signIn(sellerContext, await createUser("Link Seller"), baseURL!);
    const slug = uniqueSlug("link");
    await createBusiness(seller, "Link Traders", slug);
    await seedProducts(slug, [{ name: "Desk lamp", sku: "LAMP-1", price: 99_000 }]);
    const link = `/o/${await seedGuestOrder(slug, "Desk lamp")}`;

    // The link alone: a short view. The bill and its PDF lead back here.
    const guestContext = await browser.newContext({ viewport });
    const guest = await guestContext.newPage();
    await guest.goto(`${link}/bill`);
    await expect(guest).toHaveURL(new RegExp(`${link}$`));
    await expect(guest.getByRole("heading", { level: 1, name: /^Order .+-00001$/ })).toBeVisible();
    await expect(guest.getByText("Desk lamp")).toBeVisible();
    await expect(guest.getByText("No account needed.", { exact: false })).toBeVisible();
    await expect(
      guest.getByRole("banner").getByRole("link", { name: "Link Traders" }),
    ).toBeVisible();
    await expect(guest.getByRole("contentinfo")).toContainText("Link Traders runs this store");
    await expectNothingPersonal(guest);
    await expectAccessible(guest);
    await expect(guest.locator('meta[property="og:title"]')).toHaveAttribute(
      "content",
      "Order details",
    );

    // Someone signed in with another account is told so, and can change it.
    const strangerContext = await browser.newContext({ viewport });
    const stranger = await createUser("Link Stranger");
    await signIn(strangerContext, stranger, baseURL!);
    const strangerPage = await strangerContext.newPage();
    await strangerPage.goto(link);
    await expect(strangerPage.getByText(`You are signed in as ${stranger.email}.`)).toBeVisible();
    await expect(strangerPage.getByRole("button", { name: "Switch account" })).toBeVisible();
    await expectNothingPersonal(strangerPage);
    await expectAccessible(strangerPage);
    await strangerContext.close();

    // A wrong number, then the right one, by keyboard.
    const field = guest.getByLabel("WhatsApp number");
    await field.fill("0770000000");
    await field.press("Enter");
    await expect(guest.getByText("That number doesn’t match this order.")).toBeVisible();
    await expect(field).toBeFocused();
    await expect(field).toHaveValue("0770000000");
    await expectNothingPersonal(guest);
    await expectAccessible(guest);
    await field.fill("+94 77 888 9990");
    await field.press("Enter");
    await expect(guest.getByText("Nimal Perera")).toBeVisible();
    await expect(guest.getByLabel("WhatsApp number")).toHaveCount(0);
    await expect(guest.getByRole("heading", { level: 1 })).toBeFocused();
    await expectAccessible(guest);
    await guest.reload();
    await expect(guest.getByText("Nimal Perera")).toBeVisible();

    // The preview a chat app draws says nothing about the order.
    const preview = await browser.newContext({ userAgent: "WhatsApp/2.23.20.0 A" });
    const drawn = await (await preview.request.get(link)).text();
    expect(drawn).toContain("/order-preview.png");
    expect(drawn).not.toMatch(/Desk lamp|Link Traders|-00001/);
    expect((await preview.request.get("/order-preview.png")).headers()["content-type"]).toBe(
      "image/png",
    );
    await preview.close();

    // The seller opens the order from the link, then replaces the link.
    await seller.goto(link);
    await expect(seller.getByText("Nimal Perera")).toBeVisible();
    await expectAccessible(seller);
    await seller.getByRole("link", { name: "Open in your workspace" }).click();
    const panel = seller.getByRole("dialog", { name: /^Order .+-00001$/ });
    await panel.getByRole("tab", { name: "Customer" }).click();
    await panel.getByRole("button", { name: "Replace link" }).click();
    const confirm = seller.getByRole("dialog", { name: "Replace this order’s link?" });
    await expect(confirm).toBeVisible();
    await expectAccessible(seller);
    await confirm.getByRole("button", { name: "Replace link" }).click();
    await expect(confirm).toHaveCount(0);
    const send = panel.getByRole("button", { name: "Send new link on WhatsApp" });
    await expect(send).toBeVisible();
    await expectAccessible(seller);
    const [chat] = await Promise.all([sellerContext.waitForEvent("page"), send.click()]);
    await expect.poll(() => chat.url()).toMatch(/^https:\/\/wa\.me\/94778889990\?text=/);
    const message = new URL(chat.url()).searchParams.get("text")!;
    const newLink = message.match(/\/o\/[\w-]{43}$/)![0];
    expect(newLink).not.toBe(link);
    await panel.getByRole("tab", { name: "Notes and activity" }).click();
    await expect(panel.getByText("Order link replaced by Link Seller")).toBeVisible();

    // The old link says nothing, also in the browser that had opened it; the new one starts over.
    await guest.goto(link);
    await expect(
      guest.getByRole("heading", { name: "This order link is not valid" }),
    ).toBeVisible();
    await expect(guest.getByText("Link Traders")).toHaveCount(0);
    await guest.goto(newLink);
    await expect(guest.getByLabel("WhatsApp number")).toBeVisible();
    await expectNothingPersonal(guest);
    await sellerContext.close();
    await guestContext.close();
  });
}

test("the number check works when it is sent before the page's scripts load", async ({
  browser,
  baseURL,
}) => {
  const sellerContext = await browser.newContext();
  const seller = await sellerContext.newPage();
  await signIn(sellerContext, await createUser("Early Seller"), baseURL!);
  const slug = uniqueSlug("early");
  await createBusiness(seller, "Early Traders", slug);
  await seedProducts(slug, [{ name: "Desk lamp", sku: "LAMP-1", price: 99_000 }]);
  const link = `/o/${await seedGuestOrder(slug, "Desk lamp")}`;
  await sellerContext.close();

  const guestContext = await browser.newContext();
  const guest = await guestContext.newPage();
  await guest.route("**/_next/static/chunks/*.js", (route) => route.abort());
  await guest.goto(link);
  await guest.getByLabel("WhatsApp number").fill("077 888 9990");
  await guest.getByRole("button", { name: "Show details" }).click();
  await expect(guest.getByText("Nimal Perera")).toBeVisible();
  await guestContext.close();
});
