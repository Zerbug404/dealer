import { expect, test } from "@playwright/test";

// The public website. The opening is kept out of the way except in its own tests.

test.describe("home page", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("dealer-opening", "1"));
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
      await expect(store.getByText("Rs 214,000")).toBeVisible();
      await store.getByRole("button", { name: "Everyone" }).click();
      await expect(store.getByText("Rs 214,000")).toHaveCount(0);

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
    });
  }

  test("the menu on phones leads to a section", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto("/");
    await page.getByRole("button", { name: "Menu", exact: true }).click();
    await page.getByRole("dialog").getByRole("link", { name: "Grow" }).click();
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(page.getByRole("heading", { name: "Grow" })).toBeInViewport();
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

  test("the footer credits HACTION and has no legal claim", async ({ page }) => {
    await page.goto("/");
    const footer = page.getByRole("contentinfo");
    await expect(footer.getByRole("link", { name: "A product of HACTION" })).toHaveAttribute(
      "href",
      "https://haction.lk",
    );
    await expect(footer).not.toContainText(/©|\(Pvt\)/i);
  });
});

test("the opening plays on the first visit only", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("banner").getByRole("link", { name: "DEALER" })).toHaveCount(1);
  expect(await page.evaluate(() => localStorage.getItem("dealer-opening"))).toBe("1");
  await expect(page.locator("[data-opening]")).toBeHidden({ timeout: 4000 });
  await page.reload();
  await expect(page.locator('[data-opening="play"]')).toHaveCount(0);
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

  expect(await (await request.get("/robots.txt")).text()).toContain("/sitemap.xml");
  const sitemap = await (await request.get("/sitemap.xml")).text();
  expect(sitemap.match(/<loc>/g)).toHaveLength(3);

  await page.goto("/sign-in");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
});
