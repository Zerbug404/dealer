import { expect, test, type Page } from "@playwright/test";
import { expectAccessible } from "./support/axe";
import { seedLargeCatalog } from "./support/catalog";
import { createUser, signIn } from "./support/supabase";
import { createBusiness, uniqueSlug } from "./support/workspace";

// The M2 quality and speed checks on a 2,000-product store (docs/specs/M2-storefront.md).

const productCount = 2_000;

test.describe.configure({ mode: "serial" });

let slug = "";
let productId = "";

test.beforeAll(async ({ browser, baseURL }) => {
  test.setTimeout(120_000);
  const context = await browser.newContext();
  const page = await context.newPage();
  await signIn(context, await createUser("Large Store Owner"), baseURL!);
  slug = uniqueSlug("large");
  await createBusiness(page, "Large Traders", slug);
  productId = await seedLargeCatalog(slug, productCount);
  await context.close();
});

/** Every store page, including its empty and not-found states, with a heading it shows. */
function storePages(): { path: string; heading: string | RegExp }[] {
  return [
    { path: `/s/${slug}`, heading: "Large Traders" },
    { path: `/s/${slug}/products`, heading: "All products" },
    { path: `/s/${slug}/products?q=nothing-like-this`, heading: "No products match" },
    { path: `/s/${slug}/products?category=range-3`, heading: "Range 3" },
    { path: `/s/${slug}/categories`, heading: "Categories" },
    { path: `/s/${slug}/about`, heading: /^About/ },
    { path: `/s/${slug}/products/${productId}`, heading: "Sample item 1" },
    {
      path: `/s/${slug}/products/00000000-0000-4000-8000-000000000000`,
      heading: "Product not found",
    },
    { path: "/s/no-such-store-here", heading: "This store is not available" },
  ];
}

/** Visible controls smaller than 44 by 44 px. Links inside running text are exempt. */
function smallTargets(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("a[href], button, input, select, textarea, summary")]
      .filter((element) => {
        const box = element.getBoundingClientRect();
        if (box.width === 0 || box.height === 0) return false;
        if (element.closest("[hidden], [aria-hidden='true']")) return false;
        if (element instanceof HTMLInputElement && ["checkbox", "radio"].includes(element.type)) {
          // The whole label row is the target for these.
          const label = element.closest("label")?.getBoundingClientRect();
          return !label || label.height < 44;
        }
        if (element.tagName === "A" && getComputedStyle(element).display === "inline") return false;
        return box.width < 44 || box.height < 44;
      })
      .map((element) => element.outerHTML.slice(0, 120)),
  );
}

/** Text inputs on phones under 16 px, which make phones zoom in. */
function smallInputs(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("input, select, textarea")]
      .filter(
        (element) => !["checkbox", "radio", "hidden"].includes((element as HTMLInputElement).type),
      )
      .filter((element) => parseFloat(getComputedStyle(element).fontSize) < 16)
      .map((element) => element.outerHTML.slice(0, 120)),
  );
}

for (const [label, viewport] of [
  ["phone", { width: 360, height: 780 }],
  ["desktop", { width: 1440, height: 900 }],
] as const) {
  test(`every store page passes the quality checks (${label})`, async ({ browser }) => {
    test.setTimeout(120_000);
    const context = await browser.newContext({ viewport });
    const guest = await context.newPage();
    for (const { path, heading } of storePages()) {
      await guest.goto(path);
      await expect(guest.getByRole("heading", { name: heading }).first()).toBeVisible();
      // Titles stream in after the content.
      await expect(guest).not.toHaveTitle("");
      await expectAccessible(guest);
      expect(
        await guest.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
        `${path} scrolls sideways`,
      ).toBe(true);
      if (label === "phone") {
        expect(await smallTargets(guest), `Small touch targets on ${path}`).toEqual([]);
        expect(await smallInputs(guest), `Inputs under 16 px on ${path}`).toEqual([]);
      }
    }
    await context.close();
  });
}

type Measured = { lcp: number; cls: number; scriptBytes: number };

/** Loads a page on a slowed phone (4x CPU, fast 4G) and reads the browser's own timings. */
async function measure(browser: import("@playwright/test").Browser, path: string) {
  const context = await browser.newContext({
    viewport: { width: 360, height: 780 },
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await cdp.send("Network.enable");
  // Chrome's "Fast 4G" preset: 9 Mbit/s down, 1.5 Mbit/s up, 60 ms latency.
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 60,
    downloadThroughput: (9 * 1024 * 1024) / 8,
    uploadThroughput: (1.5 * 1024 * 1024) / 8,
  });
  await page.addInitScript(() => {
    const store = window as unknown as { lcp: number; cls: number };
    store.lcp = 0;
    store.cls = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) store.lcp = entry.startTime;
    }).observe({ type: "largest-contentful-paint", buffered: true });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as (PerformanceEntry & {
        value: number;
        hadRecentInput: boolean;
      })[]) {
        if (!entry.hadRecentInput) store.cls += entry.value;
      }
    }).observe({ type: "layout-shift", buffered: true });
  });
  await page.goto(path, { waitUntil: "load" });
  await page.waitForTimeout(2_000);
  const result = await page.evaluate<Measured>(() => {
    const store = window as unknown as { lcp: number; cls: number };
    const scripts = performance
      .getEntriesByType("resource")
      .filter((entry) => new URL(entry.name).pathname.endsWith(".js"));
    return {
      lcp: store.lcp,
      cls: store.cls,
      scriptBytes: scripts.reduce(
        (total, entry) => total + (entry as PerformanceResourceTiming).encodedBodySize,
        0,
      ),
    };
  });
  await context.close();
  return result;
}

test("store pages stay within the speed budget on a slowed phone", async ({ browser }) => {
  // The budget is for the production build, which CI tests; the dev server is unminified.
  test.skip(!process.env.CI, "Runs against the production build in CI.");
  test.setTimeout(180_000);
  // The landing page loads the framework and little else, so it is the baseline.
  const framework = await measure(browser, "/");
  for (const path of [`/s/${slug}`, `/s/${slug}/products`, `/s/${slug}/products/${productId}`]) {
    const result = await measure(browser, path);
    console.log(path, JSON.stringify(result));
    expect(result.lcp, `Largest Contentful Paint on ${path}`).toBeLessThan(2_500);
    expect(result.cls, `Cumulative Layout Shift on ${path}`).toBeLessThan(0.1);
    expect(
      result.scriptBytes - framework.scriptBytes,
      `JavaScript beyond the framework on ${path}`,
    ).toBeLessThan(120 * 1024);
  }
});
