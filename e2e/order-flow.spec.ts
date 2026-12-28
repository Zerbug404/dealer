import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { expectAccessible } from "./support/axe";
import {
  countStoreEvents,
  seedProducts,
  seedTradeAccess,
  storeOrderPricing,
} from "./support/catalog";
import { createUser, signIn } from "./support/supabase";
import { createBusiness, uniqueSlug } from "./support/workspace";

// The whole M4 flow (docs/specs/M4-orders.md, ticket 10): a guest and an approved
// buyer order, the seller edits, confirms and shares, and the store's analytics count
// each step. M5 (docs/specs/M5-billing.md, ticket 10) adds the bill, its payments and
// every Overview and Analytics number for this session. Rs 1,000 at the Wholesale list's 20 % off is Rs 800.

/** The value under a stat card's label on the Overview (the sidebar has "Orders" with a count too). */
function stat(page: Page, label: string) {
  return page
    .getByRole("main")
    .locator(`xpath=//span[normalize-space()='${label}']/following-sibling::span[1]`)
    .filter({ visible: true });
}

/** An amount in a bill's totals, by its label (the order panel stays mounted, hidden). */
function billAmount(page: Page, label: string) {
  return page
    .locator(`xpath=//dt[normalize-space()='${label}']/following-sibling::dd[1]`)
    .filter({ visible: true });
}

/** A row of a list, such as a funnel step or a ranked product, by how its text starts. */
function row(page: Page, start: string) {
  return page.getByRole("listitem").filter({ hasText: new RegExp(`^${start}`) });
}

/** WhatsApp itself is not opened in tests; the address it would open is checked. */
async function stubWhatsApp(context: BrowserContext) {
  await context.route("https://wa.me/**", (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: "<title>WhatsApp</title>" }),
  );
}

/** Adds the lamp to the cart and sends the order, as a buyer on the store would. */
async function placeOrder(
  page: Page,
  store: string,
  visits: number,
  name: string,
  phone: string,
  orderingFor?: string,
) {
  await page.goto(`/${store}/products`);
  // An add to cart counts only after the session's visit is recorded.
  await expect.poll(async () => (await countStoreEvents(store)).visit).toBe(visits);
  // Each buyer looks at the lamp first, so the funnel has product views.
  await page
    .getByRole("region", { name: "All products" })
    .getByRole("link", { name: "Desk lamp", exact: true })
    .click();
  await expect(page.getByRole("heading", { level: 2, name: "Desk lamp" })).toBeVisible();
  await expect.poll(async () => (await countStoreEvents(store)).product_view).toBe(visits);
  await page.goto(`/${store}/products`);
  await page.getByRole("button", { name: "Add Desk lamp to cart" }).click();
  await page
    .getByRole("banner")
    .getByRole("link", { name: /^Cart, 1 product/ })
    .click();
  await page.getByRole("link", { name: "Check out", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Your details" })).toBeVisible();
  if (orderingFor) {
    // The cart names the buyer too, and Next keeps that page mounted but hidden.
    const buyer = page.getByText("Ordering for").filter({ visible: true });
    await expect(buyer).toContainText(orderingFor);
  }
  await page.getByLabel("Full name").fill(name);
  await page.getByLabel("WhatsApp number").fill(phone);
  await page.getByRole("button", { name: "Review order" }).click();
  await expect(page.getByRole("heading", { name: "Review your order" })).toBeFocused();
}

async function send(page: Page, guest = false) {
  // Guests wait for Cloudflare's check (CI uses its always-pass test keys).
  if (guest) await expect(page.locator('input[name="cf-turnstile-response"]')).not.toHaveValue("");
  const whatsapp = page.context().waitForEvent("page");
  await page.getByRole("button", { name: "Send order on WhatsApp" }).click();
  await whatsapp;
  await expect(
    page.getByRole("heading", { name: /^Order [A-Z]{2}-\d{5} is saved$/ }),
  ).toBeVisible();
}

for (const [label, viewport] of [
  ["phone", { width: 360, height: 780 }],
  ["desktop", { width: 1440, height: 900 }],
] as const) {
  test(`a guest and an approved buyer order; the seller edits, confirms and shares (${label})`, async ({
    browser,
    baseURL,
  }) => {
    test.setTimeout(120_000);
    const sellerContext = await browser.newContext({ viewport });
    await stubWhatsApp(sellerContext);
    const seller = await sellerContext.newPage();
    await signIn(sellerContext, await createUser("Flow Seller"), baseURL!);
    const store = uniqueSlug("flow");
    await createBusiness(seller, "Flow Traders", store);
    await seedProducts(store, [{ name: "Desk lamp", sku: "LMP-1", price: 100_000 }]);

    const buyerContext = await browser.newContext({ viewport });
    await stubWhatsApp(buyerContext);
    const buyer = await buyerContext.newPage();
    await signIn(buyerContext, await createUser("Flow Buyer"), baseURL!);
    const buyerSlug = uniqueSlug("flowbuyer");
    await createBusiness(buyer, "Galle Electric", buyerSlug);
    await seedTradeAccess(store, buyerSlug, "Wholesale");

    // A guest orders at Retail. No response the guest receives carries the trade list:
    // not the pages, and not the data behind the cart and checkout.
    const guestContext = await browser.newContext({ viewport });
    await stubWhatsApp(guestContext);
    const guest = await guestContext.newPage();
    const received: Promise<string>[] = [];
    guest.on("response", (response) => {
      if (new URL(response.url()).pathname.startsWith(`/${store}`)) {
        received.push(response.text().catch(() => ""));
      }
    });
    await placeOrder(guest, store, 1, "Nimal Perera", "077 123 4567");
    await expect(guest.getByText("Rs 1,000", { exact: true }).first()).toBeVisible();
    await expect(guest.getByText("Wholesale price")).toHaveCount(0);
    await send(guest, true);
    for (const body of await Promise.all(received)) {
      // "Wholesaler" is the store's business type, so the list name is matched as a word.
      expect(body).not.toMatch(/\bWholesale\b/);
      expect(body).not.toMatch(/\b80000\b|Rs\s800\b/);
    }
    await guestContext.close();

    // The approved buyer orders at their list's price.
    await placeOrder(buyer, store, 2, "Kamal Silva", "077 765 4321", "Galle Electric");
    await expect(buyer.getByText("Rs 800", { exact: true }).first()).toBeVisible();
    await expect(buyer.getByText("Wholesale price").first()).toBeVisible();
    await expectAccessible(buyer);
    await send(buyer);
    expect(await storeOrderPricing(store)).toEqual([
      { customer_name: "Nimal Perera", price_list_name: "Retail", trade: false, total: 100_000 },
      { customer_name: "Kamal Silva", price_list_name: "Wholesale", trade: true, total: 80_000 },
    ]);

    // The seller sees both, opens the buyer's order, edits it at the ordered price,
    // confirms it and sends it back on WhatsApp.
    await seller.goto(`/w/${store}`);
    // Search opens from the keyboard and finds the order by its customer.
    const search = seller.getByRole("combobox", { name: "Search products, orders and customers" });
    // The page listens for the key once its script has started, shortly after it loads.
    await expect(async () => {
      await seller.keyboard.press("/");
      await expect(search).toBeFocused({ timeout: 1_000 });
    }).toPass();
    await search.fill("kamal");
    await expect(seller.getByRole("option", { name: /[A-Z]{2}-00002/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expectAccessible(seller);
    await search.press("Enter");
    await expect(seller.getByRole("dialog", { name: /^Order [A-Z]{2}-00002$/ })).toBeVisible();
    await seller.goto(`/w/${store}`);
    await seller.getByRole("button", { name: "Notifications, 2 waiting" }).click();
    await seller.getByRole("menuitem", { name: "2 pending orders" }).click();
    await expect(seller).toHaveURL(new RegExp(`/w/${store}/orders$`));
    await expect(
      seller.getByRole("link", { name: /[A-Z]{2}-00001/ }).filter({ visible: true }),
    ).toBeVisible();
    await seller
      .getByRole("link", { name: /[A-Z]{2}-00002/ })
      .filter({ visible: true })
      .click();
    const panel = seller.getByRole("dialog", { name: /^Order [A-Z]{2}-00002$/ });
    await expect(panel.getByText("Price list: Wholesale")).toBeVisible();
    await expect(panel.getByText("Approved buyer")).toBeVisible();
    await panel.getByRole("button", { name: "Edit items" }).click();
    await panel.getByLabel("Quantity of Desk lamp").fill("3");
    await expect(panel.getByText("Rs 2,400", { exact: true }).first()).toBeVisible();
    await panel.getByRole("button", { name: "Save changes" }).click();
    await expect(panel.getByRole("button", { name: "Edit items" })).toBeVisible();
    expect((await storeOrderPricing(store))[1]!.total).toBe(240_000);
    await panel.getByRole("button", { name: "Confirm order" }).click();
    await expect(panel.getByText("Confirmed", { exact: true })).toBeVisible();
    await expectAccessible(seller);

    const whatsapp = sellerContext.waitForEvent("page");
    await panel.getByRole("button", { name: "Send on WhatsApp" }).click();
    const chat = await whatsapp;
    await expect.poll(() => chat.url()).toMatch(/^https:\/\/wa\.me\/94777654321\?text=/);
    const message = decodeURIComponent(new URL(chat.url()).searchParams.get("text") ?? "");
    expect(message).toMatch(
      /^Hello from Flow Traders\. Your order [A-Z]{2}-00002 is confirmed, total Rs 2,400\. Order details: http.+\/o\/[A-Za-z0-9_-]{43}$/,
    );
    // The share is in the activity once the panel loads again.
    await seller.reload();
    await panel.getByRole("tab", { name: "Notes and activity" }).click();
    await expect(panel.getByText(/^Sent on WhatsApp/)).toBeVisible();

    // The buyer's link shows the confirmed order with the seller's change.
    await buyer.goto(message.match(/\/o\/[A-Za-z0-9_-]{43}$/)![0]);
    await expect(buyer.getByText("Confirmed", { exact: true })).toBeVisible();
    await expect(buyer.getByText("Rs 2,400", { exact: true }).first()).toBeVisible();

    // The seller bills the order; the bill copies it and the share names the bill.
    await seller.getByRole("button", { name: "Generate bill" }).click();
    await expect(
      seller.getByRole("heading", { name: /^Bill [A-Z]{2}-B00001/, level: 1 }),
    ).toBeVisible();
    await expect(seller.getByText("Unpaid", { exact: true }).first()).toBeVisible();
    await expect(seller.getByText("LKR 2,400.00").first()).toBeVisible();
    await expectAccessible(seller);
    // Download PDF: a private, uncached PDF file named after the bill.
    const pdfHref = await seller.getByRole("link", { name: "Download PDF" }).getAttribute("href");
    const pdf = await seller.request.get(pdfHref!);
    expect(pdf.status()).toBe(200);
    expect(pdf.headers()["content-type"]).toBe("application/pdf");
    expect(pdf.headers()["cache-control"]).toBe("private, no-store");
    expect(pdf.headers()["content-disposition"]).toMatch(
      /^attachment; filename="bill-[A-Z]{2}-B00001\.pdf"$/,
    );
    expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");
    // A member of another business never gets it, under either business's address,
    // and neither does a signed-out request.
    const billId = pdfHref!.split("/")[4]!;
    for (const path of [pdfHref!, `/w/${buyerSlug}/bills/${billId}/pdf`]) {
      const refused = await buyer.request.get(path, { maxRedirects: 0 });
      expect(refused.status()).toBe(404);
      expect(refused.headers()["content-type"]).not.toBe("application/pdf");
    }
    const signedOut = await browser.newContext();
    const anonymous = await signedOut.request.get(pdfHref!, { maxRedirects: 0 });
    expect(anonymous.headers()["content-type"]).not.toBe("application/pdf");
    expect(anonymous.status()).not.toBe(200);
    await signedOut.close();
    const billed = sellerContext.waitForEvent("page");
    await seller.getByRole("button", { name: "Send on WhatsApp" }).click();
    const billChat = await billed;
    await expect.poll(() => billChat.url()).toMatch(/^https:\/\/wa\.me\/94777654321\?text=/);
    expect(decodeURIComponent(new URL(billChat.url()).searchParams.get("text") ?? "")).toMatch(
      /^Hello from Flow Traders\. Your order [A-Z]{2}-00002 is confirmed\. Bill [A-Z]{2}-B00001, total Rs 2,400\. Order details: /,
    );
    // A part payment on the bill page, then the rest with Mark paid on the panel.
    await seller.getByRole("button", { name: "Record payment" }).click();
    const record = seller.getByRole("dialog", { name: "Record payment" });
    await expect(record.getByLabel("Amount (LKR)")).toHaveValue("2400");
    await record.getByLabel("Amount (LKR)").fill("1000");
    await record.getByLabel("Method").selectOption("bank_transfer");
    await record.getByLabel("Reference (optional)").fill("BOC 123");
    await expectAccessible(seller);
    await record.getByRole("button", { name: "Record payment" }).click();
    await expect(seller.getByText("Part paid", { exact: true }).first()).toBeVisible();
    await expect(seller.getByText("Balance LKR 1,400.00")).toBeVisible();

    await seller.getByRole("link", { name: /^Order [A-Z]{2}-00002/ }).click();
    await expect(panel.getByRole("link", { name: "View bill" })).toBeVisible();
    await panel.getByRole("button", { name: "Mark paid" }).click();
    await expect(panel.getByText("Record the balance of Rs 1,400 as paid today.")).toBeVisible();
    await panel.getByLabel("Method").selectOption("cash");
    await panel.getByRole("button", { name: "Mark paid" }).click();
    await expect(panel.getByText("Paid", { exact: true })).toBeVisible();
    await panel.getByRole("tab", { name: "Notes and activity" }).click();
    await expect(panel.getByText(/^Payment of Rs 1,400 recorded/)).toBeVisible();
    await expect(panel.getByText(/^Payment of Rs 1,000 recorded/)).toBeVisible();

    // The bill now reads paid in full.
    await panel.getByRole("tab", { name: "Items" }).click();
    await panel.getByRole("link", { name: "View bill" }).click();
    await expect(
      seller.getByRole("heading", { name: /^Bill [A-Z]{2}-B00001/, level: 1 }),
    ).toBeVisible();
    await expect(billAmount(seller, "Total")).toHaveText("LKR 2,400.00");
    await expect(billAmount(seller, "Paid")).toHaveText("LKR 2,400.00");
    await expect(billAmount(seller, "Balance")).toHaveText("LKR 0.00");

    // The paid bill is listed under Paid in Bills.
    await seller.goto(`/w/${store}/bills?status=paid`);
    await expect(seller.getByRole("link", { name: "Paid 1" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    // Desktop rows are named "Open bill …"; phone cards by their content.
    await expect(
      seller.getByRole("link", { name: /B00001/ }).filter({ visible: true }),
    ).toHaveCount(1);
    await expectAccessible(seller);

    // The buyer opens the bill from the order link: read-only, paid, with its PDF.
    const orderPath = message.match(/\/o\/[A-Za-z0-9_-]{43}$/)![0];
    await buyer.goto(orderPath);
    await buyer.getByRole("link", { name: "View bill" }).click();
    await expect(
      buyer.getByRole("heading", { name: /^Bill [A-Z]{2}-B00001/, level: 1 }),
    ).toBeVisible();
    await expect(buyer.getByText("Paid", { exact: true }).first()).toBeVisible();
    await expect(buyer.getByText("LKR 2,400.00").first()).toBeVisible();
    await expect(buyer.getByRole("button", { name: "Record payment" })).toHaveCount(0);
    await expectAccessible(buyer);
    const buyerPdf = await buyer.request.get(`${orderPath}/bill/pdf`);
    expect(buyerPdf.status()).toBe(200);
    expect(buyerPdf.headers()["cache-control"]).toBe("private, no-store");
    const wrongPath = `${orderPath.slice(0, -1)}${orderPath.endsWith("A") ? "B" : "A"}`;
    const wrongPdf = await buyer.request.get(`${wrongPath}/bill/pdf`, { maxRedirects: 0 });
    expect(wrongPdf.status()).toBe(303);
    // Someone who only has the link goes to the order page instead of the bill.
    const other = await browser.newContext({ viewport });
    const linkOnly = await other.request.get(`${orderPath}/bill/pdf`, { maxRedirects: 0 });
    expect(linkOnly.status()).toBe(303);
    expect(linkOnly.headers()["location"]).toBe(orderPath);
    await other.close();

    // The Overview counts the confirmed sale and lists the order.
    await seller.goto(`/w/${store}?range=7`);
    await expect(seller.getByRole("link", { name: "7 days" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    // The chart opens on Sales; the stat card and the chart table also say "Sales".
    await expect(
      seller.getByRole("link", { name: "Sales", exact: true }).filter({ visible: true }),
    ).toHaveAttribute("aria-current", "page");
    // Sales count confirmed orders only; Orders counts both submitted.
    await expect(stat(seller, "Sales")).toHaveText("Rs 2,400");
    await expect(stat(seller, "Orders")).toHaveText("2");
    await expect(stat(seller, "Active products")).toHaveText("1");
    await expect(stat(seller, "Store visits")).toHaveText("2");
    await expect(seller.getByRole("heading", { name: "Recent orders" })).toBeVisible();
    await expect(
      seller
        .getByText(/^[A-Z]{2}-00001$/)
        .filter({ visible: true })
        .first(),
    ).toBeVisible();
    await expect(
      seller
        .getByText(/^[A-Z]{2}-00002$/)
        .filter({ visible: true })
        .first(),
    ).toBeVisible();
    await expect(row(seller, "1\\s*Desk lamp")).toHaveText(/^1\s*Desk lamp\s*3 units\s*Rs 2,400$/);
    await expectAccessible(seller);

    // Analytics shows the funnel with the confirmed order counted.
    await seller.goto(`/w/${store}/analytics?range=7`);
    await expect(seller.getByRole("heading", { name: "Analytics", level: 1 })).toBeVisible();
    await expect(seller.getByRole("heading", { name: "Store funnel" })).toBeVisible();
    const steps: [string, string | null, number][] = [
      ["Store visits", null, 2],
      ["Product views", "100%", 2],
      ["Added to cart", "100%", 2],
      ["Checkout started", "100%", 2],
      ["Orders submitted", "100%", 2],
      ["Orders confirmed", "50%", 1],
    ];
    for (const [label, rate, value] of steps) {
      await expect(row(seller, label)).toHaveText(
        new RegExp(`^${label}\\s*${rate ? `${rate} of the step before\\s*` : ""}${value}$`),
      );
    }
    await expect(row(seller, "1\\s*Desk lamp\\s*2 views")).toHaveCount(1);
    await expect(row(seller, "1\\s*Desk lamp\\s*2 adds")).toHaveCount(1);
    await expect(row(seller, "1\\s*Desk lamp\\s*Rs 2,400")).toHaveCount(1);
    await expectAccessible(seller);

    // Every step is counted, and nothing the seller did in the workspace is.
    await expect
      .poll(() => countStoreEvents(store))
      .toEqual({
        visit: 2,
        product_view: 2,
        add_to_cart: 2,
        checkout_started: 2,
        order_submitted: 2,
        order_confirmed: 1,
      });

    // The guest asks to be forgotten: their order stays, without saying who placed it.
    await seller.goto(`/w/${store}/customers?show=guests`);
    // A table on computers, blocks on phones: only the visible button has a role.
    await seller.getByRole("button", { name: "Delete details of Nimal Perera" }).click();
    const forget = seller.getByRole("dialog", { name: "Delete customer details?" });
    await expect(forget.getByText("1 order is still open.", { exact: false })).toBeVisible();
    await expectAccessible(seller);
    await forget.getByRole("button", { name: "Delete details" }).click();
    await expect(seller.getByText("Details deleted from 1 order", { exact: true })).toBeVisible();
    await expect(seller.getByRole("heading", { name: "No guests yet" })).toBeVisible();
    await expect(seller.getByRole("heading", { name: "Customers", level: 1 })).toBeFocused();
    await seller.goto(`/w/${store}/orders?status=all&q=00001`);
    await expect(
      seller.getByText("Deleted customer").filter({ visible: true }).first(),
    ).toBeVisible();
    await sellerContext.close();
    await buyerContext.close();
  });
}
