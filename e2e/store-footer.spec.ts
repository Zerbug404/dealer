import { expect, test } from "@playwright/test";
import { expectAccessible } from "./support/axe";
import { seedProducts } from "./support/catalog";
import { createUser, signIn } from "./support/supabase";
import { createBusiness, uniqueSlug } from "./support/workspace";

const year = new Intl.DateTimeFormat("en", { year: "numeric", timeZone: "Asia/Colombo" });

for (const [label, viewport] of [
  ["phone", { width: 360, height: 780 }],
  ["desktop", { width: 1440, height: 900 }],
] as const) {
  test(`the footer names the store, then DEALER, and is compact at checkout (${label})`, async ({
    browser,
    page,
    context,
    baseURL,
  }) => {
    await signIn(context, await createUser("Footer Owner"), baseURL!);
    const slug = uniqueSlug("footer");
    await createBusiness(page, "Footer Traders", slug);
    await seedProducts(slug, [{ name: "Foot stool", sku: "FST-1", price: 99_000 }]);

    const guestContext = await browser.newContext({ viewport });
    const guest = await guestContext.newPage();
    const footer = guest.getByRole("contentinfo");
    const copyright = `© ${year.format(new Date())} DEALER`;

    for (const path of ["", "/products", "/cart", "/about"]) {
      await guest.goto(`/${slug}${path}`);
      await expect(footer).toContainText("Footer Traders runs this store on DEALER.");
      await expect(footer).toContainText("Built for the business behind every business.");
      await expect(footer).toContainText(copyright);
      await expect(footer).toContainText("A product of HACTION Business Solutions");
      // DEALER's operator is not a registered company, so nothing here may say so.
      await expect(footer).not.toContainText(/\(Pvt\)|Ltd|All rights/i);
    }
    await expectAccessible(guest);
    await expect(footer.getByRole("link", { name: /^WhatsApp/ })).toHaveAttribute(
      "href",
      /^https:\/\/wa\.me\/94771234567\?/,
    );
    await footer.getByRole("link", { name: "Products" }).click();
    await expect(guest).toHaveURL(new RegExp(`/${slug}/products$`));
    await footer.getByRole("link", { name: "About and delivery" }).click();
    await expect(guest).toHaveURL(new RegExp(`/${slug}/about$`));

    // Checkout: only the legal links, so nothing leads away from the order.
    await guest.goto(`/${slug}/checkout`);
    await expect(footer).toContainText("Footer Traders runs this store on DEALER");
    await expect(footer).toContainText(`${copyright}, a product of HACTION Business Solutions`);
    await expect(footer.getByRole("link")).toHaveCount(2);
    await expect(footer.getByRole("link", { name: /^Terms/ })).toHaveAttribute("target", "_blank");
    await expect(footer.getByRole("link", { name: /^Privacy/ })).toBeVisible();
    await expectAccessible(guest);
    await guestContext.close();
  });
}
