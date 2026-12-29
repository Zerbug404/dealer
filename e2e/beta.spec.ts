import { randomInt } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { expectAccessible } from "./support/axe";
import { addPlatformAdmin, approveAuthenticator, setAdminLevel } from "./support/catalog";
import { createUser, signIn } from "./support/supabase";
import { totp } from "./support/totp";
import { chooseCity, pressAtRest } from "./support/workspace";

// Registering for the beta (decision 0044).

const sizes = [360, 1440];

/** Waits for the security check, then registers. */
async function send(page: Page) {
  await expect(page.locator('input[name="check"]')).not.toHaveValue("");
  await pressAtRest(page, "Register");
}

async function fill(page: Page, person: string, phone: string) {
  await page.getByLabel("Full name").fill(person);
  await page.getByLabel("Google email").fill("nimal@example.com");
  await page.getByLabel("Business name").fill("Example Traders");
  await page.getByLabel("WhatsApp number").fill(phone);
  await chooseCity(page, "Kandy");
  await page.getByRole("radio", { name: "Sell", exact: true }).check();
}

// One after the other: the last part closes the page for everyone.
test.describe.configure({ mode: "serial" });

for (const width of sizes) {
  test(`a visitor registers and an admin follows up at ${width} px`, async ({
    browser,
    baseURL,
  }) => {
    test.slow();
    const viewport = { width, height: 900 };
    const person = `Nimal ${randomInt(1e9).toString(36)}`;
    const phone = `077${randomInt(1_000_000, 9_999_999)}`;
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    await page.emulateMedia({ reducedMotion: "reduce" });

    // From the website to the form.
    await page.goto("/");
    await page.getByRole("main").getByRole("link", { name: "Get beta access" }).first().click();
    await expect(page).toHaveURL(/\/beta$/);
    await expect(page.getByLabel("Full name")).toBeVisible();
    await expectAccessible(page);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);

    // A wrong number is explained, and nothing typed is lost.
    await fill(page, person, "12");
    await send(page);
    await expect(page.getByLabel("WhatsApp number")).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByLabel("Full name")).toHaveValue(person);
    await expect(page.getByRole("radio", { name: "Sell", exact: true })).toBeChecked();
    await expectAccessible(page);
    await page.getByLabel("WhatsApp number").fill(phone);
    await send(page);
    await expect(page.getByRole("heading", { name: "You are registered" })).toBeFocused();
    await expectAccessible(page);

    // The same number again gets the same answer.
    await page.goto("/beta");
    await fill(page, "Someone Else", phone);
    await send(page);
    await expect(page.getByRole("heading", { name: "You are registered" })).toBeVisible();

    // The admin finds the person.
    const adminContext = await browser.newContext({ viewport });
    const adminPage = await adminContext.newPage();
    const main = adminPage.getByRole("main").filter({ visible: true });
    const admin = await createUser("Ruwan Admin");
    await addPlatformAdmin(admin.id);
    await signIn(adminContext, admin, baseURL!);
    await adminPage.goto("/admin");
    await adminPage.getByRole("button", { name: "Set up authenticator app" }).click();
    const key = await adminPage.getByText(/^[A-Z2-7]{16,}$/).innerText();
    await adminPage.getByLabel("6-digit code").fill(totp(key));
    await adminPage.getByRole("button", { name: "Turn on two-step sign-in" }).click();
    await expect(adminPage.getByRole("heading", { name: "Page not found" })).toBeVisible();
    await approveAuthenticator(admin.id);
    await adminPage.goto("/admin/registrations");
    await main.getByRole("searchbox", { name: "Search registrations" }).fill(phone);
    await main.getByRole("button", { name: "Search" }).click();
    await expect(main.getByText("Showing 1–1 of 1 registration")).toBeVisible();
    await expect(main.getByText(person).filter({ visible: true })).toBeVisible();
    await expect(main.getByText(/Sent again/).filter({ visible: true })).toBeVisible();
    await expect(main.getByText("nimal@example.com").filter({ visible: true })).toBeVisible();
    await expect(main.getByText("Someone Else")).toHaveCount(0);
    await expectAccessible(adminPage);

    const status = main.getByLabel(`Status of ${person}`).filter({ visible: true });
    await status.selectOption("Contacted");
    await expect(adminPage.getByText(`${person}: Contacted`).first()).toBeVisible();
    await main.getByRole("link", { name: /^Contacted/ }).click();
    await expect(status).toHaveValue("contacted");

    const download = adminPage.waitForEvent("download");
    await main.getByRole("button", { name: "Export CSV" }).click();
    expect(await readFile(await (await download).path(), "utf8")).toContain(person);

    // The words on the page change, and go back.
    const edit = async (heading: string) => {
      await main.getByRole("button", { name: "Edit text" }).click();
      const dialog = adminPage.getByRole("dialog");
      await dialog.getByLabel("Heading", { exact: true }).fill(heading);
      await expectAccessible(adminPage);
      await dialog.getByRole("button", { name: "Save text" }).click();
      await expect(dialog).toBeHidden();
    };
    await edit("Join the first group");
    await page.goto("/beta");
    await expect(page.getByRole("heading", { name: "Join the first group" })).toBeVisible();
    await edit("");
    await page.goto("/beta");
    await expect(page.getByRole("heading", { name: "Join the first group" })).toHaveCount(0);

    // Closed, the page takes nobody, even from a form that was already open.
    await fill(page, "Too Late", phone);
    const open = main.getByRole("switch", { name: "Take new registrations" });
    await open.click();
    await expect(adminPage.getByText("Registration is closed").first()).toBeVisible();
    try {
      await send(page);
      await expect(page.getByText(/Registration has just closed/)).toBeVisible();
      await page.goto("/beta");
      await expect(
        page.getByRole("heading", { name: "Beta registration is closed" }),
      ).toBeVisible();
      await expectAccessible(page);
    } finally {
      await open.click();
      await expect(adminPage.getByText("Registration is open").first()).toBeVisible();
    }

    // Restricted admins only look.
    await setAdminLevel(admin.id, "restricted");
    await adminPage.goto(`/admin/registrations?q=${phone}`);
    await expect(main.getByText(person).filter({ visible: true })).toBeVisible();
    for (const name of ["Export CSV", "Edit text", `Delete the registration of ${person}`])
      await expect(main.getByRole("button", { name })).toHaveCount(0);
    await setAdminLevel(admin.id, "super");

    await adminPage.reload();
    await main
      .getByRole("button", { name: `Delete the registration of ${person}` })
      .filter({ visible: true })
      .click();
    const dialog = adminPage.getByRole("dialog");
    await dialog.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(main.getByText("No registrations match")).toBeVisible();
    await context.close();
    await adminContext.close();
  });
}
