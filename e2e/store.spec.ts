import { expect, test } from "@playwright/test";
import { expectAccessible } from "./support/axe";
import { seedProducts } from "./support/catalog";
import { createUser, signIn } from "./support/supabase";
import { createBusiness, uniqueSlug } from "./support/workspace";

for (const [label, viewport] of [
  ["phone", { width: 360, height: 780 }],
  ["desktop", { width: 1440, height: 900 }],
] as const) {
  test(`a guest sees the store header and its active product count (${label})`, async ({
    browser,
    page,
    context,
    baseURL,
  }) => {
    await signIn(context, await createUser("Store Owner"), baseURL!);
    const slug = uniqueSlug("store");
    await createBusiness(page, "Harbour Traders", slug);
    await seedProducts(slug, [
      { name: "Shown cable", sku: "CBL-1", price: 99_000 },
      { name: "Hidden cable", sku: "CBL-2", price: 99_000, hidden: true },
    ]);

    // axe needs a page from its own context, not browser.newPage().
    const guestContext = await browser.newContext({ viewport });
    const guest = await guestContext.newPage();
    await guest.goto(`/s/${slug.toUpperCase()}`);
    await expect(guest.getByRole("heading", { level: 1, name: "Harbour Traders" })).toBeVisible();
    await expect(guest.getByText("1 product", { exact: true })).toBeVisible();
    const contact = guest.getByRole("link", { name: "Contact on WhatsApp" });
    await expect(contact).toHaveAttribute(
      "href",
      `https://wa.me/94771234567?text=${encodeURIComponent("Hello Harbour Traders, I found your store on DEALER.")}`,
    );
    await expect(guest.getByRole("heading", { name: "About Harbour Traders" })).toBeVisible();
    await expect(guest.getByText("Hidden cable")).toHaveCount(0);
    await expectAccessible(guest);
    await guestContext.close();
  });
}

test("an unknown store shows the same neutral page as a malformed link", async ({ page }) => {
  for (const path of ["/s/no-such-store-here", "/s/Bad--Slug"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "This store is not available" })).toBeVisible();
    await expect(page).toHaveTitle("Store not available · DEALER");
  }
  await expectAccessible(page);
});
