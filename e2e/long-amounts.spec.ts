import { expect, test, type Page } from "@playwright/test";
import { demoCopy, giveDemoAccess, loadDemoStores } from "./support/demo";
import { createUser, signIn } from "./support/supabase";

// Seller pages with a busy shop's figures: nothing is wider than the screen, and "Rs" stays
// with its number (docs/design/tokens.md). A demo business has names and amounts long enough.

test.beforeAll(loadDemoStores);

/** Pixels the page is wider than the screen, tables cut off, and amounts on two lines. */
const measure = (page: Page) =>
  page.evaluate(() => ({
    tooWide: Math.max(
      0,
      document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
    // A card hides what sticks out of it, so its last columns would silently disappear.
    cutTables: [...document.querySelectorAll("main table")]
      .filter((table) => table.checkVisibility())
      .filter((table) => table.scrollWidth > table.parentElement!.clientWidth + 1).length,
    split: [...document.querySelectorAll("main *")]
      .filter((element) => {
        if (element.children.length > 0 || !element.checkVisibility()) return false;
        if (!/^Rs\s[\d,.]+$/.test((element.textContent ?? "").trim())) return false;
        const text = document.createRange();
        text.selectNodeContents(element);
        return new Set([...text.getClientRects()].map(({ top }) => Math.round(top))).size > 1;
      })
      .map((element) => element.textContent),
  }));

test("long names and amounts fit every screen", async ({ page, context, baseURL }) => {
  test.slow();
  const user = await createUser("Nimal Perera");
  await giveDemoAccess(user);
  await signIn(context, user, baseURL!);
  await page.goto("/demo");
  await page.getByRole("button", { name: "Open dashboard of Sunrise Distributors" }).click();
  await expect(page.getByText("Demo business.")).toBeVisible();
  const base = `/w/${await demoCopy(user.id, "Sunrise Distributors")}`;

  for (const [path, heading] of [
    ["", "Top selling products"],
    ["/orders?status=all", "Orders"],
    ["/bills", "Bills"],
    ["/customers", "Customers"],
    ["/products", "Products"],
  ] as const) {
    await page.goto(`${base}${path}`);
    await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
    for (const width of [360, 1024, 1280, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      await expect
        .poll(() => measure(page), { message: `${path || "overview"} at ${width} px` })
        .toEqual({ tooWide: 0, cutTables: 0, split: [] });
    }
  }
});
