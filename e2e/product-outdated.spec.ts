import { expect, test, type Page } from "@playwright/test";
import { expectAccessible } from "./support/axe";
import { seedProducts } from "./support/catalog";
import { createUser, signIn } from "./support/supabase";
import { createBusiness, uniqueSlug } from "./support/workspace";

// A product form that was left open while the product changed (decision 0029), and
// closing a form with typed details.

const panel = (page: Page) => page.getByRole("dialog", { name: "Edit product" });

async function openProduct(page: Page, slug: string, name: string) {
  await page.goto(`/w/${slug}/products`);
  await page.getByRole("link", { name }).first().click();
  await expect(panel(page).getByLabel("Name", { exact: true })).toHaveValue(name);
}

for (const [device, viewport] of [
  ["phone", { width: 360, height: 740 }],
  ["desktop", { width: 1440, height: 900 }],
] as const) {
  test(`an outdated product form saves nothing and keeps the edits (${device})`, async ({
    page,
    context,
    baseURL,
  }) => {
    await signIn(context, await createUser("Two Tabs"), baseURL!);
    const slug = uniqueSlug(`tabs${device}`);
    await createBusiness(page, "Two Tabs Traders", slug);
    await seedProducts(slug, [
      { name: "Desk lamp", sku: "LMP-1", price: 100_000, stock: 10 },
      { name: "Floor fan", sku: "FAN-1", price: 800_000 },
    ]);
    await page.setViewportSize(viewport);
    await openProduct(page, slug, "Desk lamp");

    // In a second tab: another Retail price and stock, then hidden by a bulk change.
    const other = await context.newPage();
    await openProduct(other, slug, "Desk lamp");
    await panel(other).getByLabel("Price for one piece (Rs)").fill("1100");
    await panel(other).getByLabel("Stock", { exact: true }).fill("3");
    await panel(other).getByRole("button", { name: "Save product" }).click();
    await expect(panel(other)).toBeHidden();
    await other.getByRole("checkbox", { name: "Select Desk lamp" }).first().check();
    await other
      .getByRole("region", { name: "Selected products" })
      .getByRole("button", { name: "Edit selected" })
      .click();
    await other.getByRole("menuitem", { name: "Set status" }).click();
    const bulk = other.getByRole("dialog");
    await bulk.getByRole("combobox").selectOption("hidden");
    await bulk.getByRole("button", { name: /^Apply to/ }).click();
    await expect(bulk).toBeHidden();

    // The first tab changed the price too, and the description.
    const form = panel(page);
    await form.getByLabel("Description").fill("Warm light");
    await form.getByLabel("Price for one piece (Rs)").fill("1200");
    // On a slow phone the message is drawn late; focus still has to reach it.
    const devtools = await context.newCDPSession(page);
    await devtools.send("Emulation.setCPUThrottlingRate", { rate: 20 });
    await form.getByRole("button", { name: "Save product" }).click();
    const notice = form.getByRole("alert");
    await expect(notice).toBeFocused({ timeout: 15_000 });
    await devtools.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    await expect(notice).toContainText("Nothing was saved yet.");
    await expect(notice.getByRole("listitem")).toHaveText([
      "Status: Active is now Hidden",
      "Retail price: Rs 1,000 is now Rs 1,100",
      "Stock: 10 is now 3",
    ]);
    await expectAccessible(page);

    await notice.getByRole("button", { name: "Use the newest version and keep my edits" }).click();
    const merged = form.getByRole("status").first();
    await expect(merged).toBeFocused();
    await expect(merged.getByRole("listitem")).toHaveText(["Retail price"]);
    await expect(form.getByLabel("Description")).toHaveValue("Warm light");
    await expect(form.getByLabel("Stock", { exact: true })).toHaveValue("3");
    await expect(form.getByLabel("Status")).toHaveValue("hidden");
    await expect(form.getByLabel("Price for one piece (Rs)")).toHaveValue("1200");
    await expect(form.getByLabel("Price for one piece (Rs)")).toHaveAccessibleDescription(
      "Also changed to Rs 1,100",
    );
    await expectAccessible(page);

    await form.getByRole("button", { name: "Save product" }).click();
    await expect(form).toBeHidden();
    await openProduct(page, slug, "Desk lamp");
    await expect(form.getByLabel("Price for one piece (Rs)")).toHaveValue("1200");
    await expect(form.getByLabel("Stock", { exact: true })).toHaveValue("3");
    await expect(form.getByLabel("Status")).toHaveValue("hidden");
    await expect(form.getByLabel("Description")).toHaveValue("Warm light");
  });

  test(`closing a product form asks before typed details are lost (${device})`, async ({
    page,
    context,
    baseURL,
  }) => {
    await signIn(context, await createUser("Closer"), baseURL!);
    const slug = uniqueSlug(`close${device}`);
    await createBusiness(page, "Closing Traders", slug);
    await seedProducts(slug, [{ name: "Desk lamp", sku: "LMP-1", price: 100_000 }]);
    await page.setViewportSize(viewport);
    await openProduct(page, slug, "Desk lamp");
    const form = panel(page);
    const ask = page.getByRole("dialog", { name: "Discard your changes?" });

    // Untouched, and typed then undone: closes at once.
    await form.getByLabel("Brand").fill("Acme");
    await form.getByLabel("Brand").fill("");
    await page.keyboard.press("Escape");
    await expect(form).toBeHidden();

    await openProduct(page, slug, "Desk lamp");
    await form.getByLabel("Brand").fill("Acme");
    await page.keyboard.press("Escape");
    await expect(ask.getByRole("button", { name: "Keep editing" })).toBeFocused();
    await expectAccessible(page);
    await page.keyboard.press("Escape");
    await expect(ask).toBeHidden();
    await expect(form.getByLabel("Brand")).toBeFocused();
    await form.getByRole("button", { name: "Cancel" }).click();
    await ask.getByRole("button", { name: "Keep editing" }).click();
    await form.getByRole("button", { name: "Close", exact: true }).click();
    await expect(ask).toBeVisible();
    await ask.getByRole("button", { name: "Keep editing" }).click();
    if (device === "desktop") {
      // The panel takes outside clicks again a few milliseconds after the question is gone:
      // too quick for a person, not for this test.
      await expect(ask).toBeHidden();
      await expect(async () => {
        await page.mouse.click(100, 400);
        await expect(ask).toBeVisible({ timeout: 1_000 });
      }).toPass({ timeout: 10_000 });
      await ask.getByRole("button", { name: "Keep editing" }).click();
    }
    await expect(form.getByLabel("Brand")).toHaveValue("Acme");

    // Leaving the page gets the browser's own warning.
    const warned = page.waitForEvent("dialog").then(async (dialog) => {
      await dialog.dismiss();
      return dialog.type();
    });
    await page.close({ runBeforeUnload: true });
    expect(await warned).toBe("beforeunload");

    await form.getByRole("button", { name: "Cancel" }).click();
    await ask.getByRole("button", { name: "Discard" }).click();
    await expect(form).toBeHidden();
    await openProduct(page, slug, "Desk lamp");
    await expect(form.getByLabel("Brand")).toHaveValue("");
  });
}

test("a deleted product and a lost answer keep what was typed", async ({
  page,
  context,
  baseURL,
}) => {
  await signIn(context, await createUser("Lost Answer"), baseURL!);
  const slug = uniqueSlug("lost");
  await createBusiness(page, "Lost Answer Traders", slug);
  await seedProducts(slug, [
    { name: "Desk lamp", sku: "LMP-1", price: 100_000 },
    { name: "Floor fan", sku: "FAN-1", price: 800_000 },
  ]);
  const form = panel(page);
  const save = form.getByRole("button", { name: "Save product" });

  // The save arrives, its answer does not. Saving again is not refused.
  await openProduct(page, slug, "Desk lamp");
  await form.getByLabel("Description").fill("Warm light");
  await page.route("**/products**", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    await route.fetch();
    await route.abort();
  });
  await save.click();
  await expect(form.getByRole("alert")).toContainText("No answer came back");
  await page.unroute("**/products**");
  await save.click();
  await expect(form).toBeHidden();

  // Deleted in another tab.
  await openProduct(page, slug, "Floor fan");
  await form.getByLabel("Description").fill("Three speeds");
  const other = await context.newPage();
  await other.goto(`/w/${slug}/products`);
  await other.getByRole("button", { name: "Actions for Floor fan" }).first().click();
  await other.getByRole("menuitem", { name: "Delete" }).click();
  await other.getByRole("button", { name: "Delete product" }).click();
  await expect(other.getByText("Showing 1–1 of 1 product")).toBeVisible();
  await save.click();
  await expect(form.getByRole("alert")).toContainText("This product no longer exists");
  await expect(form.getByLabel("Description")).toHaveValue("Three speeds");
});
