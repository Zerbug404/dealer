import { expect, test } from "@playwright/test";
import { expectAccessible } from "./support/axe";
import { createUser, signIn } from "./support/supabase";
import { createBusiness, uniqueSlug } from "./support/workspace";

// The seller menu: grouped, with setup at the bottom, the same on phones and computers.

for (const width of [360, 1440]) {
  test(`an owner opens every page from the menu at ${width} px`, async ({ browser, baseURL }) => {
    test.setTimeout(90_000);
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    const page = await context.newPage();
    await signIn(context, await createUser("Menu Owner"), baseURL!);
    const slug = uniqueSlug("menu");
    await createBusiness(page, "Menu Traders", slug);

    const menu = page.getByRole("navigation", { name: "Workspace" });
    const openMenu = async () => {
      if (width < 1024) await page.getByRole("button", { name: "More" }).click();
    };
    await openMenu();
    for (const [group, items] of [
      ["Selling", ["Orders", "Bills", "Customers", "Trade requests"]],
      ["Catalogue", ["Products", "Price lists"]],
      ["Online store", ["Storefront", "Checkout", "Analytics", "View store"]],
      ["Buying", ["Purchases"]],
    ] as const) {
      const list = menu.getByRole("list", { name: group });
      await expect(list.getByRole("link")).toHaveCount(items.length);
      for (const item of items) await expect(list.getByRole("link", { name: item })).toBeVisible();
    }
    await expectAccessible(page);
    if (width < 1024) await page.keyboard.press("Escape");

    for (const item of [
      "Orders",
      "Bills",
      "Customers",
      "Trade requests",
      "Products",
      "Price lists",
      "Storefront",
      "Checkout",
      "Analytics",
      "Purchases",
      "Team",
      "Settings",
    ]) {
      await openMenu();
      await menu.getByRole("link", { name: item, exact: true }).focus();
      await page.keyboard.press("Enter");
      await expect(page.getByRole("heading", { name: item, level: 1 })).toBeVisible();
      if (width >= 1024) {
        await expect(menu.locator('[aria-current="page"]')).toHaveText(item);
      } else {
        await expect(menu).toHaveCount(0);
      }
    }

    await openMenu();
    const opened = context.waitForEvent("page");
    await menu.getByRole("link", { name: "View store" }).click();
    const store = await opened;
    await expect(store).toHaveURL(new RegExp(`/${slug}$`));
    await expect(store.getByRole("heading", { name: "Menu Traders" }).first()).toBeVisible();
    await context.close();
  });
}
