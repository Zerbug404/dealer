import { expect, test } from "@playwright/test";
import { expectAccessible } from "./support/axe";

// The public website. The opening has its own tests.

test.describe("home page", () => {
  // Any key ends the opening, so it never stands in the way of these tests.
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() =>
      addEventListener("load", () => dispatchEvent(new KeyboardEvent("keydown", { key: "Shift" }))),
    );
  });

  for (const [name, viewport] of [
    ["phone", { width: 360, height: 780 }],
    ["desktop", { width: 1440, height: 900 }],
  ] as const) {
    test(`works on ${name}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto("/");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("A better way to deal.");

      const deal = page.getByRole("group", { name: "One order, seen by the buyer and the seller" });
      await deal.getByRole("button", { name: "Confirm" }).click();
      await deal.getByRole("button", { name: "Send bill" }).click();
      await expect(deal.getByText("Bill 0218")).toBeVisible();

      const store = page.locator("#sell");
      await store.getByRole("button", { name: "Approved buyer" }).click();
      await expect(store.getByText("Rs 6,000")).toBeVisible();
      await store.getByRole("button", { name: "Everyone" }).click();
      await expect(store.getByText("Rs 6,000")).toHaveCount(0);

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
    });
  }

  test("the visitor's kind of goods follows them down the page", async ({ page }) => {
    await page.goto("/");
    await page.locator("#sell").getByRole("button", { name: "Building supplies" }).click();
    for (const id of ["sell", "buy", "manage"])
      await expect(page.locator(`#${id}`).getByText("Kitchen taps").first()).toBeAttached();
    await expect(page.locator("main").getByText("Cartons", { exact: true })).toHaveCount(0);
  });

  test("a buyer asks for a price, is approved and orders", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    const buy = page.locator("#buy");
    await buy.getByRole("button", { name: "Ask for your business price" }).click();
    await buy.getByRole("button", { name: "Send order" }).click();
    await expect(buy.getByText("Saved in your purchases")).toBeVisible();
  });

  test("the menu on phones leads to a section", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto("/");
    await page.getByRole("button", { name: "Menu", exact: true }).click();
    await page.getByRole("dialog").getByRole("link", { name: "Grow" }).click();
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(page.getByRole("heading", { name: "Grow" })).toBeInViewport();
  });

  for (const width of [360, 1440]) {
    test(`asking for access by WhatsApp gathers the details first at ${width} px`, async ({
      page,
      context,
    }) => {
      await context.route("https://wa.me/**", (route) => route.fulfill({ body: "WhatsApp" }));
      await page.setViewportSize({ width, height: 780 });
      await page.goto("/");
      const open = page.getByRole("main").getByRole("button", { name: "Chat on WhatsApp" }).first();
      await open.click();
      const panel = page.getByRole("dialog", { name: "Request access" });
      const send = panel.getByRole("button", { name: "Continue in WhatsApp" });
      await send.click();
      await expect(panel.getByText("Enter your name.")).toBeVisible();
      await expect(panel.getByText("Enter a phone number")).toBeVisible();
      await expect(panel.getByLabel("Your name")).toBeFocused();
      expect(context.pages()).toHaveLength(1);

      await panel.getByLabel("Your name").fill("Nimal");
      await expect(panel.getByText("Enter your name.")).toHaveCount(0);
      await panel.getByLabel("Business name").fill("Example Traders");
      await panel.getByLabel("City", { exact: true }).fill("kandi");
      // Escape closes the list and keeps the form.
      await page.keyboard.press("Escape");
      await expect(panel.getByRole("listbox")).toBeHidden();
      await expect(panel.getByLabel("Business name")).toHaveValue("Example Traders");
      await panel.getByLabel("City", { exact: true }).fill("kandy");
      await panel.getByRole("option", { name: /^Kandy / }).click();
      await panel.getByLabel("Phone number").fill("077 123 4567");
      await expectAccessible(page);

      const [chat] = await Promise.all([context.waitForEvent("page"), send.click()]);
      const message = new URL(chat.url()).searchParams.get("text");
      expect(message).toContain(
        "*Name:* Nimal\n*Business name:* Example Traders\n*City:* Kandy\n*Phone number:* +94 77 123 4567",
      );
      await chat.close();

      const ready = page.getByRole("dialog", { name: "Press send in WhatsApp" });
      await expect(ready.getByRole("link", { name: /^Open WhatsApp/ })).toHaveAttribute(
        "href",
        /^https:\/\/wa\.me\/\d+\?text=Hello/,
      );
      await expectAccessible(page);
      await ready.getByRole("button", { name: "Close" }).last().click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(open).toBeFocused();
    });
  }

  test("the WhatsApp form opens from the phone menu", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto("/");
    const menu = page.getByRole("button", { name: "Menu", exact: true });
    await menu.click();
    await page.getByRole("dialog").getByRole("button", { name: "Chat on WhatsApp" }).click();
    const panel = page.getByRole("dialog", { name: "Request access" });
    await panel.getByLabel("Your name").fill("Nimal");
    await panel.getByRole("button", { name: "Close" }).click();
    await expect(panel).toBeHidden();
    await expect(menu).toBeFocused();
  });

  test("going back returns to where the visitor was", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Buy" }).click();
    await expect(page).toHaveURL(/#buy$/);
    await expect(page.getByRole("heading", { name: "Buy", exact: true })).toBeInViewport();
    // The page is still gliding there: wait until it stands.
    let last = -1;
    await expect
      .poll(async () => {
        const before = last;
        last = await page.evaluate(() => window.scrollY);
        return last === before;
      })
      .toBe(true);
    await page.goBack();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("heading", { level: 1 })).toBeInViewport();
  });

  test("the first stop for the keyboard skips the menu", async ({ page }) => {
    await page.goto("/");
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Skip to content" });
    await expect(skip).toBeFocused();
    await expect(skip).toBeInViewport();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("main")).toBeFocused();
  });

  test("tabbing backwards never lands behind another section", async ({ page }) => {
    await page.goto("/#questions");
    await page.locator("#questions summary").first().focus();
    for (let step = 0; step < 14; step += 1) {
      await page.keyboard.press("Shift+Tab");
      await expect
        .poll(() =>
          page.evaluate(() => {
            const box = document.activeElement!.getBoundingClientRect();
            const top = document.elementFromPoint(
              box.left + box.width / 2,
              box.top + box.height / 2,
            );
            return document.activeElement!.contains(top);
          }),
        )
        .toBe(true);
    }
  });

  test("the footer credits HACTION and makes no legal claim", async ({ page }) => {
    await page.goto("/");
    const footer = page.getByRole("contentinfo");
    await expect(
      footer.getByRole("link", { name: "A product of HACTION Business Solutions" }),
    ).toHaveAttribute("href", "https://haction.lk");
    // The year turns by itself. No company is named until its legal name is confirmed.
    const year = new Intl.DateTimeFormat("en", { year: "numeric", timeZone: "Asia/Colombo" });
    await expect(footer).toContainText(`© ${year.format(new Date())} DEALER`);
    await expect(footer).not.toContainText(/\(Pvt\)|Ltd|All rights/i);
    await expect(footer.getByRole("link", { name: "Terms" })).toBeVisible();
  });
});

test("the opening plays when the page is opened or refreshed, not between pages", async ({
  page,
}) => {
  const playing = page.locator('[data-opening="play"]');
  await page.goto("/");
  await expect(page.locator("[data-opening]")).toBeHidden({ timeout: 4000 });
  await page.reload({ waitUntil: "commit" });
  await expect(playing).toHaveCount(1);
  await expect(page.locator("[data-opening]")).toBeHidden({ timeout: 4000 });

  await page.getByRole("contentinfo").getByRole("link", { name: "Terms" }).click();
  await expect(page).toHaveURL(/\/terms$/);
  await page.getByRole("banner").getByRole("link", { name: "DEALER" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("A better way to deal.");
  await expect(playing).toHaveCount(0);
  // The same when the browser loads the whole page again.
  await page.goto("/", { referer: page.url() });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("A better way to deal.");
  await expect(playing).toHaveCount(0);
});

test("the opening stays away for people who prefer less motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.locator('[data-opening="play"]')).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toBeInViewport();
});

test("search engines and link previews get what they need", async ({ page, request }) => {
  await page.goto("/");
  await expect(page.locator('link[rel="canonical"]')).toHaveCount(1);
  await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /B2B/);
  const image = await page.locator('meta[property="og:image"]').getAttribute("content");
  expect((await request.get(new URL(image!).pathname)).headers()["content-type"]).toBe("image/png");

  const facts = await page.locator('script[type="application/ld+json"]').textContent();
  const kinds = JSON.parse(facts!)["@graph"].map((item: { "@type": string }) => item["@type"]);
  expect(kinds).toEqual(["Organization", "WebSite", "SoftwareApplication"]);

  expect(await (await request.get("/robots.txt")).text()).toContain("/sitemap.xml");
  const sitemap = await (await request.get("/sitemap.xml")).text();
  expect(sitemap.match(/<loc>/g)).toHaveLength(3);

  await expect(page).toHaveTitle("Dealer — B2B Commerce Platform");
  const manifest = await (await request.get("/manifest.webmanifest")).json();
  for (const { src } of manifest.icons)
    expect((await request.get(src)).headers()["content-type"]).toBe("image/png");

  await page.goto("/sign-in");
  await expect(page).toHaveTitle("Sign in · Dealer");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
});
