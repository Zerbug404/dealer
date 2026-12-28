import { expect, test } from "@playwright/test";
import { expectAccessible } from "./support/axe";
import {
  addPlatformAdmin,
  approveAuthenticator,
  seedProducts,
  withdrawInvitations,
} from "./support/catalog";
import { createUser, signIn } from "./support/supabase";
import { totp } from "./support/totp";
import { fillBusinessForm, uniqueSlug } from "./support/workspace";

// Seller invitations and store approval (decision 0032).

for (const width of [360, 1440]) {
  test(`an invited seller's store opens after approval at ${width} px`, async ({
    browser,
    baseURL,
  }) => {
    test.slow();
    const viewport = { width, height: 900 };
    const slug = uniqueSlug("approve");
    const name = `Asha ${slug}`;
    const seller = await createUser("Asha Silva");
    // createUser invites everyone; this seller is invited on the page below.
    await withdrawInvitations(seller.email);

    // Without an invitation there is no store.
    const sellerContext = await browser.newContext({ viewport });
    const sellerPage = await sellerContext.newPage();
    await signIn(sellerContext, seller, baseURL!);
    await sellerPage.goto("/w/new");
    await expect(sellerPage.getByRole("heading", { name: "Add your business" })).toBeVisible();
    await expect(sellerPage.getByText(/by invitation/)).toBeVisible();
    await expect(sellerPage.getByLabel("Store link")).toHaveCount(0);

    // An admin invites the seller.
    const adminContext = await browser.newContext({ viewport });
    const page = await adminContext.newPage();
    const main = page.getByRole("main").filter({ visible: true });
    const admin = await createUser("Ruwan Admin");
    await addPlatformAdmin(admin.id);
    await signIn(adminContext, admin, baseURL!);
    await page.goto("/admin");
    await page.getByRole("button", { name: "Set up authenticator app" }).click();
    const key = await page.getByText(/^[A-Z2-7]{16,}$/).innerText();
    await page.getByLabel("6-digit code").fill(totp(key));
    await page.getByRole("button", { name: "Turn on two-step sign-in" }).click();
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
    await approveAuthenticator(admin.id);
    await page.goto("/admin/invitations");
    await main.getByLabel("Google email").fill("not an email");
    await main.getByRole("button", { name: "Invite seller" }).click();
    await expect(main.getByText("Enter an email address.")).toBeVisible();
    await main.getByLabel("Google email").fill(seller.email.toUpperCase());
    await main.getByRole("button", { name: "Invite seller" }).click();
    const invitations = main.getByRole("list", { name: "Invitations" });
    const invitation = invitations.getByRole("listitem").filter({ hasText: seller.email });
    await expect(invitation.getByText("Not used yet")).toBeVisible();
    await expectAccessible(page);

    // Now they set up the store, which only they can see.
    await fillBusinessForm(sellerPage, name, slug);
    await expect(sellerPage).toHaveURL(new RegExp(`/w/${slug}$`));
    await expect(
      sellerPage.getByRole("heading", { name: "Your store is not open yet" }),
    ).toBeVisible();
    await sellerPage.getByRole("button", { name: "Ask to open" }).click();
    await expect(sellerPage.getByText("Add at least one visible product first.")).toBeVisible();
    await expectAccessible(sellerPage);
    await seedProducts(slug, [{ name: "Phone case", sku: "CASE-1", price: 45_000 }]);

    const guestContext = await browser.newContext({ viewport });
    const guest = await guestContext.newPage();
    const strip = "Only your team can see this. Your store is not open yet.";
    const closedToGuests = async () => {
      await guest.goto(`/${slug}/products`);
      await expect(
        guest.getByRole("heading", { name: "This store is not available" }),
      ).toBeVisible();
      expect(await guest.content()).not.toMatch(/Asha|Phone case|Only your team/);
    };
    await closedToGuests();
    await sellerPage.goto(`/${slug}/products`);
    await expect(sellerPage.getByText(strip)).toBeVisible();
    await expect(sellerPage.getByText("Phone case").first()).toBeVisible();
    await expectAccessible(sellerPage);
    await sellerPage.goto(`/${slug}/checkout`);
    await expect(
      sellerPage.getByText("Buyers can order here once the store is open."),
    ).toBeVisible();

    // They ask, and the admin looks at the store and declines it.
    await sellerPage.goto(`/w/${slug}`);
    await sellerPage.getByRole("button", { name: "Ask to open" }).click();
    await expect(
      sellerPage.getByRole("heading", { name: "DEALER is checking your store" }),
    ).toBeVisible();
    // The Overview starts with waiting stores. Other tests add some, so this one may be further
    // down the full list. An address saved before the Overview existed still finds it.
    await page.goto("/admin");
    await expect(main.getByRole("heading", { name: "Stores waiting to open" })).toBeVisible();
    await expect(main.getByRole("link", { name: /^Review / }).first()).toBeVisible();
    await expect(main.getByText(/invitations? not used yet|No unused invitations/)).toBeVisible();
    await expectAccessible(page);
    await page.goto(`/admin?status=waiting&q=${slug}`);
    await expect(page).toHaveURL(new RegExp(`/admin/businesses\\?status=waiting&q=${slug}$`));
    await expect(main.getByText("Showing 1–1 of 1 business")).toBeVisible();
    await expectAccessible(page);
    await main.getByRole("link", { name }).filter({ visible: true }).click();
    await expect(main.getByRole("heading", { name: "Store opening" })).toBeVisible();
    await expectAccessible(page);
    const previewLink = main.getByRole("link", { name: /^Preview store/ });
    await expect(previewLink).toHaveAttribute("href", `/${slug}`);
    const preview = await adminContext.newPage();
    await preview.goto(`/${slug}`);
    await expect(preview.getByText("This store waits for DEALER.")).toBeVisible();
    await expect(preview.getByText("Phone case").first()).toBeVisible();
    await preview.close();
    await main.getByRole("button", { name: "Decline" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Decline" }).click();
    await expect(dialog.getByText("Enter a message.")).toBeVisible();
    await dialog.getByLabel("Message to the owner").fill("Add photos to your products.");
    await dialog.getByRole("button", { name: "Decline" }).click();
    await expect(main.getByText("Store declined", { exact: true }).first()).toBeVisible();

    // The seller reads why, asks again, and the store opens.
    await sellerPage.goto(`/w/${slug}`);
    await expect(sellerPage.getByText("Add photos to your products.")).toBeVisible();
    await sellerPage.getByRole("button", { name: "Ask to open" }).click();
    await expect(
      sellerPage.getByRole("heading", { name: "DEALER is checking your store" }),
    ).toBeVisible();
    await closedToGuests();
    await page.reload();
    await main.getByRole("button", { name: "Open store" }).click();
    await dialog.getByRole("button", { name: "Open store" }).click();
    await expect(main.getByRole("button", { name: "Close store" })).toBeVisible();
    await guest.goto(`/${slug}`);
    await expect(guest.getByText("Phone case").first()).toBeVisible();
    await expect(guest.getByText(strip)).toHaveCount(0);
    await sellerPage.goto(`/w/${slug}`);
    await expect(sellerPage.getByRole("button", { name: "Ask to open" })).toHaveCount(0);

    // The audit log has the answer.
    await page.goto("/admin/audit");
    await expect(main.getByText("Add photos to your products.").first()).toBeVisible();
    await sellerContext.close();
    await adminContext.close();
    await guestContext.close();
  });
}
