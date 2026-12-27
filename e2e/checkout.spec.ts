import { expect, test } from "@playwright/test";
import { expectAccessible } from "./support/axe";
import { seedProducts, storeOrders } from "./support/catalog";
import { createUser, signIn } from "./support/supabase";
import { createBusiness, uniqueSlug } from "./support/workspace";

// Checkout (docs/specs/M4-orders.md, ticket 5): the order is saved before WhatsApp
// opens, with the number, total and link in the message.

for (const [label, viewport] of [
  ["phone", { width: 360, height: 780 }],
  ["desktop", { width: 1440, height: 900 }],
] as const) {
  test(`a guest checks out and the order is saved before WhatsApp opens (${label})`, async ({
    browser,
    page,
    context,
    baseURL,
  }) => {
    await signIn(context, await createUser("Checkout Owner"), baseURL!);
    const slug = uniqueSlug("checkout");
    await createBusiness(page, "Checkout Traders", slug);
    await seedProducts(slug, [{ name: "Desk lamp", sku: "LAMP-1", price: 99_000 }]);

    const guestContext = await browser.newContext({ viewport });
    // WhatsApp itself is not opened in tests; the address it would open is checked.
    await guestContext.route("https://wa.me/**", (route) =>
      route.fulfill({ status: 200, contentType: "text/html", body: "<title>WhatsApp</title>" }),
    );
    const guest = await guestContext.newPage();
    await guest.goto(`/${slug}/products`);
    await guest.getByRole("button", { name: "Add Desk lamp to cart" }).click();
    await guest
      .getByRole("banner")
      .getByRole("link", { name: /^Cart, 1 product/ })
      .click();
    await guest.getByRole("link", { name: "Check out", exact: true }).click();

    await expect(guest.getByRole("heading", { name: "Your details" })).toBeVisible();
    await guest.getByRole("button", { name: "Review order" }).click();
    await expect(guest.getByText("Enter your name.")).toBeVisible();
    await expect(guest.getByLabel("Full name")).toBeFocused();
    await guest.getByLabel("Full name").fill("Nimal Perera");
    await guest.getByLabel("WhatsApp number").fill("077 123 4567");
    await expectAccessible(guest);
    await guest.getByRole("button", { name: "Review order" }).click();

    await expect(guest.getByRole("heading", { name: "Review your order" })).toBeFocused();
    await expect(guest.getByText("Rs 990", { exact: true }).first()).toBeVisible();
    await expectAccessible(guest);
    expect(await storeOrders(slug)).toHaveLength(0);

    // Guests pass Cloudflare's check first (CI uses its always-pass test keys).
    await expect(guest.locator('input[name="cf-turnstile-response"]')).not.toHaveValue("");
    const whatsapp = guestContext.waitForEvent("page");
    await guest.getByRole("button", { name: "Send order on WhatsApp" }).click();
    const chat = await whatsapp;
    await expect(
      guest.getByRole("heading", { name: /^Order [A-Z]{2}-00001 is saved$/ }),
    ).toBeVisible();
    await expect.poll(() => chat.url()).toMatch(/^https:\/\/wa\.me\/94771234567\?text=/);
    const message = decodeURIComponent(new URL(chat.url()).searchParams.get("text") ?? "");
    expect(message).toMatch(
      /^Hello Checkout Traders, I'd like to place order [A-Z]{2}-00001: 1 product, 1 piece, total Rs 990\. Order details: http.+\/o\/[A-Za-z0-9_-]{43}$/,
    );
    expect(await storeOrders(slug)).toEqual([
      { number: 1, customer_name: "Nimal Perera", total: 99_000, status: "pending" },
    ]);
    // The cart is empty once the order is saved.
    await expect(
      guest.getByRole("banner").getByRole("link", { name: /^Cart, 0 products/ }),
    ).toBeVisible();
    await expectAccessible(guest);

    // The link in the message opens the buyer's order page, never indexed or cached.
    const orderLink = message.match(/\/o\/[A-Za-z0-9_-]{43}$/)![0];
    const response = await guest.goto(orderLink);
    expect(response!.headers()["cache-control"]).toMatch(/no-store/);
    expect(response!.headers()["x-robots-tag"]).toBe("noindex, nofollow");
    expect(response!.headers()["referrer-policy"]).toBe("same-origin");
    await expect(guest.getByRole("heading", { name: /^Order [A-Z]{2}-00001$/ })).toBeVisible();
    await expect(guest.getByText("Pending", { exact: true })).toBeVisible();
    await expect(guest.getByText("Desk lamp")).toBeVisible();
    // The browser that ordered sees everything, with nothing to do.
    await expect(guest.getByText("+94 77 123 4567")).toBeVisible();
    await expect(guest.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    await expect(
      // Phones show the shorter "Message on WhatsApp".
      guest.getByRole("link", { name: /^Message (Checkout Traders )?on WhatsApp$/ }),
    ).toHaveAttribute("href", /^https:\/\/wa\.me\/94771234567\?text=/);
    await expectAccessible(guest);
    // A changed link shows nothing about any order.
    await guest.goto(`${orderLink.slice(0, -1)}${orderLink.endsWith("A") ? "B" : "A"}`);
    await expect(
      guest.getByRole("heading", { name: "This order link is not valid" }),
    ).toBeVisible();
    await guestContext.close();

    // The seller opens the order from the inbox and confirms it (ticket 8).
    await page.setViewportSize(viewport);
    await page.goto(`/w/${slug}/orders`);
    // Desktop rows label the link "Open order {number}"; phone cards name it by
    // their whole content, which includes the number.
    await page
      .getByRole("link", { name: /[A-Z]{2}-00001/ })
      .filter({ visible: true })
      .click();
    const panel = page.getByRole("dialog", { name: /^Order [A-Z]{2}-00001$/ });
    await expect(panel).toBeVisible();
    await expect(panel.getByText("Pending", { exact: true })).toBeVisible();
    await expect(panel.getByText("Price list: Retail")).toBeVisible();
    await expect(panel.getByText("Approved buyer")).toHaveCount(0);
    await expectAccessible(page);
    // Edit while pending: two lamps and a discount; the prices stay as ordered.
    await panel.getByRole("button", { name: "Edit items" }).click();
    await panel.getByLabel("Quantity of Desk lamp").fill("2");
    await panel.getByLabel("Discount (Rs)").fill("100");
    await expect(panel.getByText("Rs 1,880", { exact: true })).toBeVisible();
    await expectAccessible(page);
    // A slow connection: the form stays until the saved order is back, so the seller can
    // only confirm the new total, and confirming at once is not refused as out of date.
    await page.route("**/w/**", async (route) => {
      const request = route.request();
      if (request.method() === "GET" && request.headers()["rsc"]) {
        await new Promise((resolve) => setTimeout(resolve, 1_000));
      }
      await route.continue().catch(() => {});
    });
    await panel.getByRole("button", { name: "Save changes" }).click();
    const edit = panel.getByRole("button", { name: "Edit items" });
    await expect(edit).toBeFocused();
    await expect(panel.getByText("Rs 1,880", { exact: true })).toBeVisible();
    expect((await storeOrders(slug))[0]!.total).toBe(188_000);
    await panel.getByRole("button", { name: "Confirm order" }).click();
    await expect(panel.getByText("Confirmed", { exact: true })).toBeVisible();
    await expect(panel.getByRole("button", { name: "Send on WhatsApp" })).toBeVisible();
    expect((await storeOrders(slug))[0]!.status).toBe("confirmed");
    // An order id that is not this business's shows no order.
    await page.goto(`/w/${slug}/orders?order=00000000-0000-4000-8000-000000000000`);
    await expect(page.getByRole("dialog", { name: "Order not found" })).toBeVisible();
    await expectAccessible(page);
  });
}
