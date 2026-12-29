import { randomBytes } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import { openStore } from "./catalog";

/** A store link that is unique to this run and passes the slug rules. */
export function uniqueSlug(prefix: string): string {
  return `${prefix}-${randomBytes(4).toString("hex")}`;
}

/** Types a town and picks it from the list, which would otherwise cover what is below it. */
export async function chooseCity(page: Page, town: string) {
  await page.getByLabel("City", { exact: true }).fill(town);
  await page
    .getByRole("listbox", { name: "Cities" })
    .getByRole("option", { name: `${town} ` })
    .first()
    .click();
}

/** Fills in and sends the create business form. */
export async function fillBusinessForm(page: Page, name: string, slug: string) {
  await page.goto("/w");
  await expect(page).toHaveURL(/\/w\/new$/);
  await page.getByLabel("Business name").fill(name);
  // The page suggests a link from the name once its scripts are ready. Playwright selects and
  // types in two steps, so a suggestion between them would end up in front of the text.
  await expect(page.getByLabel("Store link")).not.toHaveValue("");
  await page.getByLabel("Store link").fill(slug);
  await page.getByLabel("WhatsApp number").fill("077 123 4567");
  await page.getByLabel("Business type").selectOption("wholesaler");
  await chooseCity(page, "Colombo");
  await page.getByRole("button", { name: "Create business" }).click();
}

/** Creates a business with the form, waits for its workspace and opens the store. */
export async function createBusiness(page: Page, name: string, slug: string) {
  await fillBusinessForm(page, name, slug);
  await expect(page).toHaveURL(new RegExp(`/w/${slug}$`));
  await expect(page.getByText(`This is the workspace for ${name}.`)).toBeVisible();
  await openStore(slug);
}

/** The store's cart link with its count: in the bar on computers, at the bottom on phones. */
export function cartLink(page: Page, name: RegExp) {
  return page.getByRole("link", { name }).filter({ visible: true });
}

/**
 * Presses a button under Cloudflare's check. A click scrolls and presses in one instant, and
 * Chromium may then still find Cloudflare's frame where it was before the scroll, so the page
 * comes to rest first.
 */
export async function pressAtRest(page: Page, name: string) {
  const button = page.getByRole("button", { name, exact: true });
  await button.scrollIntoViewIfNeeded();
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
  await button.click();
}

/** A guest sends the order once Cloudflare's check has passed (CI uses its always-pass keys). */
export async function sendAsGuest(page: Page) {
  await expect(page.locator('input[name="cf-turnstile-response"]')).not.toHaveValue("");
  await pressAtRest(page, "Send order on WhatsApp");
}
