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
      ["Selling", ["Orders", "Bills", "Customers"]],
      ["Catalogue", ["Products", "Price lists"]],
      ["Online store", ["Storefront", "Analytics", "View store"]],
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
      "Products",
      "Price lists",
      "Storefront",
      "Analytics",
      "Purchases",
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

    // Pages that moved into tabs, each at the address it always had.
    for (const [item, tabs, pages] of [
      [
        "Customers",
        "Customers to show",
        { Requests: "trade-requests", Guests: "customers?show=guests" },
      ],
      ["Storefront", "Storefront pages", { Checkout: "checkout", Design: "storefront" }],
      [
        "Settings",
        "Settings pages",
        { Bills: "settings/bills", Team: "team", Business: "settings" },
      ],
    ] as const) {
      await openMenu();
      await menu.getByRole("link", { name: item, exact: true }).click();
      const nav = page.getByRole("navigation", { name: tabs });
      for (const [tab, path] of Object.entries(pages)) {
        await nav.getByRole("link", { name: tab }).focus();
        await page.keyboard.press("Enter");
        await expect(page).toHaveURL(`/w/${slug}/${path}`);
        await expect(nav.locator('[aria-current="page"]')).toContainText(tab);
        await expect(page.getByRole("heading", { name: item, level: 1 })).toBeVisible();
        if (width >= 1024) await expect(menu.locator('[aria-current="page"]')).toHaveText(item);
        await expectAccessible(page);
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
