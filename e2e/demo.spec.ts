import { expect, test, type Browser } from "@playwright/test";
import { expectAccessible } from "./support/axe";
import { demoCopy, giveDemoAccess, loadDemoStores } from "./support/demo";
import { plainText } from "./support/text";
import { createUser, signIn } from "./support/supabase";
import { cartLink } from "./support/workspace";

// The demo experience (decision 0045): an invited person explores made-up businesses as the
// seller, a retail customer and a trade buyer, in a copy nobody else can open.

test.beforeAll(loadDemoStores);

async function person(
  browser: Browser,
  baseURL: string,
  { invited = true, viewport = { width: 1440, height: 900 } } = {},
) {
  const context = await browser.newContext({ baseURL, viewport });
  // Nothing in a demo may reach WhatsApp.
  const reached: string[] = [];
  await context.route(/wa\.me|whatsapp\.com/, (route) => {
    reached.push(route.request().url());
    return route.abort();
  });
  const user = await createUser("Nimal Perera");
  if (invited) await giveDemoAccess(user);
  await signIn(context, user, baseURL);
  return { context, user, page: await context.newPage(), reached };
}

test("someone without demo access sees no demos", async ({ browser, baseURL }) => {
  const { context, page } = await person(browser, baseURL!, { invited: false });
  await page.goto("/demo");
  await expect(page.getByRole("heading", { name: "You have no demo access" })).toBeVisible();
  await expect(page.getByText("Sunrise Distributors")).toHaveCount(0);
  expect((await page.goto("/demo-sunrise"))!.status()).toBeLessThan(500);
  await expect(page.getByRole("heading", { name: "This store is not available" })).toBeVisible();
  await context.close();
});

for (const [label, viewport] of Object.entries({
  phone: { width: 360, height: 780 },
  desktop: { width: 1440, height: 900 },
})) {
  test(`an invited person plays every side of a demo (${label})`, async ({ browser, baseURL }) => {
    test.setTimeout(120_000);
    const { context, page, user, reached } = await person(browser, baseURL!, { viewport });

    // Signing in leads to the demos while they have no business of their own.
    await page.goto("/w");
    await expect(page).toHaveURL(/\/demo$/);
    await expect(page.getByRole("heading", { name: "Explore demo businesses" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Set up your business" })).toBeVisible();
    await expectAccessible(page);
    await page.getByRole("button", { name: "View storefront of Sunrise Distributors" }).click();
    await expect(page.getByText("Demo store", { exact: true })).toBeVisible();
    const slug = await demoCopy(user.id, "Sunrise Distributors");
    await expect(page).toHaveURL(new RegExp(`/${slug}$`));

    // A retail customer receives no trade price, not even in the page's data.
    await page.goto(`/${slug}/products`);
    const wholesale = page.getByText("Wholesale price").filter({ visible: true });
    await expect(page.getByRole("button", { name: /^Add .* to cart$/ }).first()).toBeVisible();
    await expect(wholesale).toHaveCount(0);
    expect(plainText(await page.content())).not.toContain("Wholesale price");
    await expectAccessible(page);

    // As the example shop they see the seller's trade prices.
    await page.getByRole("button", { name: "Trade buyer" }).click();
    await expect(wholesale.first()).toBeVisible();
    await page
      .getByRole("button", { name: /^Add .* to cart$/ })
      .first()
      .click();
    await expect(cartLink(page, /^Cart, [1-9]/)).toBeVisible();
    await page.goto(`/${slug}/cart`);
    await page.getByRole("link", { name: "Check out", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Your details" })).toBeVisible();
    await page.getByLabel("Full name").fill("Nimal P.");
    // A real number typed here is replaced: a demo keeps none.
    await page.getByLabel("WhatsApp number").fill("077 123 4567");
    await page.getByRole("button", { name: "Review order" }).click();
    const opened = context.waitForEvent("page");
    await page.getByRole("button", { name: "Send order on WhatsApp" }).click();
    const whatsapp = await opened;
    await expect(whatsapp.getByRole("heading", { name: "WhatsApp opens here" })).toBeVisible();
    await expect(whatsapp).toHaveURL(/\/demo\/whatsapp\?/);
    await whatsapp.close();
    const saved = page.getByRole("heading", { name: /^Order .* is saved$/ });
    await expect(saved).toBeVisible();
    const number = (await saved.textContent())!.split(" ")[1]!;

    // The order arrives in the seller's dashboard.
    await page.goto(`/w/${slug}/orders`);
    await expect(page.getByText("Demo business.")).toBeVisible();
    await expect(page.getByText(number).filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByText("771234567")).toHaveCount(0);
    await page.goto(`/w/${slug}`);
    await expectAccessible(page);

    // Nobody else can open it, signed in or not.
    const other = await person(browser, baseURL!);
    await other.page.goto(`/${slug}`);
    await expect(
      other.page.getByRole("heading", { name: "This store is not available" }),
    ).toBeVisible();
    await other.page.goto(`/w/${slug}`);
    await expect(other.page.getByRole("heading", { name: "Page not found" })).toBeVisible();
    await other.context.close();

    // Starting again throws the order away.
    await page.goto("/demo");
    await page.getByRole("button", { name: "Start again with Sunrise Distributors" }).click();
    await page.getByRole("button", { name: "Start again", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(await demoCopy(user.id, "Sunrise Distributors")).not.toBe(slug);
    await page.goto(`/w/${slug}`);
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
    expect(reached).toEqual([]);
    await context.close();
  });
}
