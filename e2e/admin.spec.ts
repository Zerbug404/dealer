import { expect, test } from "@playwright/test";
import { expectAccessible } from "./support/axe";
import {
  addPlatformAdmin,
  approveAuthenticator,
  setAdminLevel,
  seedGuestOrder,
  seedProducts,
} from "./support/catalog";
import { createUser, signIn } from "./support/supabase";
import { totp } from "./support/totp";
import { createBusiness, uniqueSlug } from "./support/workspace";

// Platform admin (docs/specs/M6-launch.md, tickets 4 and 11).

const pages = [
  "/admin",
  "/admin/businesses",
  "/admin/invitations",
  "/admin/registrations",
  "/admin/audit",
  "/admin/access",
  "/admin/businesses/00000000-0000-4000-8000-000000000000",
];

for (const width of [360, 1440]) {
  test(`an admin suspends and restores a business at ${width} px`, async ({ browser, baseURL }) => {
    const viewport = { width, height: 900 };
    // The business, and proof that its owner cannot open any admin page.
    const ownerContext = await browser.newContext({ viewport });
    const ownerPage = await ownerContext.newPage();
    await ownerPage.goto("/admin");
    await expect(ownerPage).toHaveURL(/\/sign-in\?next=%2Fadmin$/);
    // Even the raw response says nothing about the admin pages.
    const raw = await ownerContext.request.get("/admin/audit", { maxRedirects: 0 });
    expect(await raw.text()).not.toMatch(/audit log|DEALER admin/i);
    await signIn(ownerContext, await createUser("Sunil Dias"), baseURL!);
    const slug = uniqueSlug("admin");
    const name = `Sunil ${slug}`;
    await createBusiness(ownerPage, name, slug);
    await seedProducts(slug, [{ name: "Phone case", sku: "CASE-1", price: 45_000 }]);
    const orderLink = `/o/${await seedGuestOrder(slug, "Phone case")}`;
    for (const path of pages) {
      await ownerPage.goto(path);
      await expect(ownerPage.getByRole("heading", { name: "Page not found" })).toBeVisible();
    }

    // An admin is sent to two-step sign-in first, from every page.
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    const main = page.getByRole("main").filter({ visible: true });
    const admin = await createUser("Ruwan Admin");
    await addPlatformAdmin(admin.id);
    await signIn(context, admin, baseURL!);
    for (const path of pages) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/account\/two-step\?next=\/admin$/);
    }
    await page.getByRole("button", { name: "Set up authenticator app" }).click();
    const key = await page.getByText(/^[A-Z2-7]{16,}$/).innerText();
    await page.getByLabel("6-digit code").fill(totp(key));
    await page.getByRole("button", { name: "Turn on two-step sign-in" }).click();
    // It opens nothing until it is approved.
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
    await approveAuthenticator(admin.id);
    await page.goto("/admin");

    // The menu leads to every page, and says where you are.
    const menu = page.getByRole("navigation", { name: "Super Admin" });
    const openMenu = async () => {
      if (width < 1024) await page.getByRole("button", { name: "More" }).click();
    };
    for (const item of [
      "Businesses",
      "Beta registrations",
      "Invitations",
      "Audit log",
      "Admin access",
      "Overview",
    ]) {
      await openMenu();
      await menu.getByRole("link", { name: item }).click();
      await expect(main.getByRole("heading", { level: 1, name: item })).toBeVisible();
      if (width < 1024) await expect(menu).toHaveCount(0);
      else await expect(menu.locator('[aria-current="page"]')).toContainText(item);
    }
    await openMenu();
    await expectAccessible(page);
    if (width < 1024) await page.keyboard.press("Escape");

    // Find the business by its store address and suspend it, with a reason.
    if (width < 1024) {
      await page.goto("/admin/businesses");
      await main.getByRole("searchbox", { name: "Search" }).fill(slug);
      await main.getByRole("button", { name: "Search" }).click();
    } else {
      await page.getByRole("searchbox", { name: "Name, store address or owner email" }).fill(slug);
      await page.keyboard.press("Enter");
    }
    await expect(main.getByText("Showing 1–1 of 1 business")).toBeVisible();
    await expectAccessible(page);
    await main.getByRole("link", { name }).filter({ visible: true }).click();
    await expect(main.getByRole("heading", { level: 1, name })).toBeVisible();
    await expectAccessible(page);
    await main.getByRole("button", { name: "Suspend business" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Suspend business" }).click();
    await expect(dialog.getByText("Enter a reason.")).toBeVisible();
    await dialog.getByLabel("Reason").fill("Sells counterfeit phones");
    await dialog.getByRole("button", { name: "Suspend business" }).click();
    await expect(main.getByRole("button", { name: "Restore business" })).toBeVisible();

    // Its workspace and store are closed.
    await ownerPage.goto(`/w/${slug}/products`);
    await expect(
      ownerPage.getByRole("heading", { name: "This business is suspended" }),
    ).toBeVisible();
    await ownerPage.goto(`/${slug}`);
    await expect(ownerPage.getByRole("heading", { name })).toHaveCount(0);

    await expect(
      ownerPage.getByRole("heading", { name: "This store is not available" }),
    ).toBeVisible();

    // A guest who ordered before can still open their order; the link alone says nothing.
    const guestContext = await browser.newContext({ viewport });
    const guest = await guestContext.newPage();
    await guest.goto(orderLink);
    await expect(
      guest.getByRole("heading", { level: 1, name: "This order isn’t shown right now" }),
    ).toBeVisible();
    expect(await guest.content()).not.toMatch(/Phone case|Sunil/);
    await expectAccessible(guest);
    await guest.getByLabel("WhatsApp number").fill("077 888 9990");
    await guest.getByRole("button", { name: "Show details" }).click();
    await expect(guest.getByRole("heading", { level: 1, name: /^Order / })).toBeVisible();
    await expect(guest.getByText("Phone case")).toBeVisible();
    await guestContext.close();

    // The audit log says who did it and why.
    await main.getByRole("link", { name: "View audit log" }).click();
    await expect(main.getByText(`Admin actions on ${name}, newest first.`)).toBeVisible();
    await expect(main.getByText("Sells counterfeit phones")).toBeVisible();
    await expect(main.getByText(admin.email)).toBeVisible();
    await expectAccessible(page);

    await main.getByRole("link", { name, exact: true }).click();
    await main.getByRole("button", { name: "Restore business" }).click();
    await page.getByRole("dialog").getByLabel("Reason").fill("Stock checked");
    await page.getByRole("dialog").getByRole("button", { name: "Restore business" }).click();
    await expect(main.getByRole("button", { name: "Suspend business" })).toBeVisible();
    await ownerPage.goto(`/w/${slug}`);
    await expect(
      ownerPage.getByRole("heading", { name: "This business is suspended" }),
    ).toHaveCount(0);
    await ownerPage.goto(`/${slug}`);
    await expect(ownerPage.getByRole("heading", { level: 1, name })).toBeVisible();
    await expect(ownerPage.getByText("Phone case").first()).toBeVisible();

    // The access log lists the admin, for super admins only.
    await openMenu();
    await menu.getByRole("link", { name: "Admin access" }).click();
    await expect(main.getByRole("heading", { level: 1, name: "Admin access" })).toBeVisible();
    await expect(main.getByText(admin.email).first()).toBeVisible();
    await expect(main.getByText("By hand in the database").first()).toBeVisible();
    await expectAccessible(page);
    await setAdminLevel(admin.id, "restricted");
    await page.goto("/admin/access");
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
    await page.goto("/admin");
    await expect(main.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
    await openMenu();
    await expect(menu.getByRole("link", { name: "Audit log" })).toBeVisible();
    await expect(menu.getByRole("link", { name: "Admin access" })).toHaveCount(0);
    await context.close();
    await ownerContext.close();
  });
}
