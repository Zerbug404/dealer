import { expect, test } from "@playwright/test";
import { expectAccessible } from "./support/axe";
import { withdrawInvitations } from "./support/catalog";
import { createUser, signIn } from "./support/supabase";

// The City field suggests Sri Lankan towns, and takes any other place (decision 0041).

for (const width of [360, 1440]) {
  test(`a town is found, picked and saved at ${width} px`, async ({ browser, baseURL }) => {
    const context = await browser.newContext({ viewport: { width, height: 800 } });
    const page = await context.newPage();
    const user = await createUser("Town Buyer");
    await withdrawInvitations(user.email);
    await signIn(context, user, baseURL!);
    await page.goto("/w/new");
    const city = page.getByRole("combobox", { name: "City" });
    const list = page.getByRole("listbox", { name: "Cities" });

    // A refused form shows the error, which goes away once a town is picked.
    await page.getByRole("button", { name: "Add business" }).click();
    await expect(page.getByText("Enter the city.")).toBeVisible();
    await expect(list).toBeHidden();
    await city.click();
    await expect(list.getByRole("option").first()).toContainText("Adampan");
    await city.fill("Negambo");
    await expect(list.getByRole("option").first()).toHaveText(/Negombo.*Gampaha district/);
    await expectAccessible(page);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await list.getByRole("option").first().click();
    await expect(city).toHaveValue("Negombo");
    await expect(city).toBeFocused();
    await expect(list).toBeHidden();
    await expect(page.getByText("Enter the city.")).toHaveCount(0);

    // The keyboard does the same, and Escape closes the list but keeps the text.
    await city.fill("kathan");
    await city.press("ArrowDown");
    await expect(list.getByRole("option", { selected: true })).toContainText("Kattankudy");
    await city.press("Enter");
    await expect(city).toHaveValue("Kattankudy");
    await expect(page).toHaveURL(/\/w\/new$/);
    await city.fill("Mata");
    await city.press("Escape");
    await expect(list).toBeHidden();
    await expect(city).toHaveValue("Mata");

    // A place that is not listed is kept, and a known spelling is saved as the standard one.
    await city.fill("Dubai");
    await expect(page.getByText("You can keep what you typed.").last()).toBeVisible();
    await page.getByLabel("Business name").fill("Town Stores");
    await expect(page.getByText("You can keep what you typed.")).toHaveCount(0);
    await page.getByLabel("WhatsApp number").fill("077 765 4321");
    await page.getByRole("button", { name: "Add business" }).click();
    await expect(page).toHaveURL(/\/purchases$/);
    await page.goto(page.url().replace("/purchases", "/settings"));
    await expect(city).toHaveValue("Dubai");
    await city.fill("kattankudi");
    await city.press("Escape");
    await page.getByRole("button", { name: "Save details" }).click();
    await expect(page.getByText("Details saved.")).toBeVisible();
    await expect(city).toHaveValue("Kattankudy");
    await page.reload();
    await expect(city).toHaveValue("Kattankudy");
    await context.close();
  });
}
