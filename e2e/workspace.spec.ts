import { expect, test } from "@playwright/test";
import { expectAccessible } from "./support/axe";
import { setBusinessStatus } from "./support/catalog";
import { createUser, signIn } from "./support/supabase";
import { createBusiness, uniqueSlug } from "./support/workspace";

test("a new user creates a business and lands in its workspace", async ({
  page,
  context,
  baseURL,
}) => {
  const user = await createUser("Nimal Perera");
  await signIn(context, user, baseURL!);

  // A reserved store link is refused with a clear message before anything is created.
  await page.goto("/w/new");
  await page.getByLabel("Store link").fill("admin");
  await expect(page.getByText("This link is reserved. Choose another.")).toBeVisible();

  const slug = uniqueSlug("nimal");
  await createBusiness(page, "Nimal Traders", slug);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Nimal");

  // Signing in again opens the same business.
  await page.goto("/w");
  await expect(page).toHaveURL(new RegExp(`/w/${slug}$`));
});

test("another business's workspace shows not found", async ({ browser, baseURL }) => {
  const otherContext = await browser.newContext();
  const other = await otherContext.newPage();
  const otherUser = await createUser("Other Owner");
  await signIn(otherContext, otherUser, baseURL!);
  const otherSlug = uniqueSlug("other");
  await createBusiness(other, "Other Imports", otherSlug);
  await otherContext.close();

  const context = await browser.newContext();
  const page = await context.newPage();
  const user = await createUser("Kamal Silva");
  await signIn(context, user, baseURL!);
  await createBusiness(page, "Kamal Stores", uniqueSlug("kamal"));

  for (const path of ["", "/team", "/settings", "/settings/bills", "/settings/notifications"]) {
    await page.goto(`/w/${otherSlug}${path}`);
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
    await expect(page.getByText("Other Imports")).toHaveCount(0);
  }
  await context.close();
});

test("a suspended business shows only a notice, and opens again when restored", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ viewport: { width: 360, height: 800 } });
  const page = await context.newPage();
  await signIn(context, await createUser("Sunil Dias"), baseURL!);
  const slug = uniqueSlug("sunil");
  await createBusiness(page, "Sunil Traders", slug);

  await setBusinessStatus(slug, "suspended");
  for (const path of ["/w", `/w/${slug}`, `/w/${slug}/products`, `/w/${slug}/settings`]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "This business is suspended" })).toBeVisible();
    await expect(page.getByRole("navigation")).toHaveCount(0);
  }
  await expectAccessible(page);

  await setBusinessStatus(slug, "active");
  await page.goto(`/w/${slug}/products`);
  await expect(page.getByRole("heading", { name: "Products", level: 1 })).toBeVisible();
  await context.close();
});

test("the bottom bar moves between the main pages on a phone", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ viewport: { width: 360, height: 800 } });
  const page = await context.newPage();
  await signIn(context, await createUser("Ruwan Peiris"), baseURL!);
  const slug = uniqueSlug("ruwan");
  await createBusiness(page, "Ruwan Traders", slug);

  const bar = page.getByRole("navigation", { name: "Main" });
  await expect(bar.getByRole("link", { name: "Overview" })).toHaveAttribute("aria-current", "page");
  for (const [name, path] of [
    ["Products", "products"],
    ["Orders", "orders"],
  ] as const) {
    await bar.getByRole("link", { name }).click();
    await expect(page).toHaveURL(new RegExp(`/w/${slug}/${path}$`));
    await expect(bar.getByRole("link", { name })).toHaveAttribute("aria-current", "page");
  }
  await expectAccessible(page);

  // More holds every other page and closes once one is picked.
  await bar.getByRole("button", { name: "More" }).click();
  const menu = page.getByRole("dialog", { name: "Menu" });
  await menu.getByRole("link", { name: "Settings" }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${slug}/settings$`));
  await expect(menu).toHaveCount(0);
  await context.close();
});
