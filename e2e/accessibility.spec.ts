import { expect, test } from "@playwright/test";
import { expectAccessible } from "./support/axe";
import { createUser, signIn } from "./support/supabase";
import { createBusiness, uniqueSlug } from "./support/workspace";

// Every M0 screen, checked with axe at phone and desktop widths.
const widths = [
  { name: "phone", viewport: { width: 360, height: 780 } },
  { name: "desktop", viewport: { width: 1440, height: 900 } },
];

for (const { name, viewport } of widths) {
  test.describe(`accessibility on ${name}`, () => {
    test.use({ viewport });

    test("signed-out pages", async ({ page }) => {
      for (const path of ["/", "/terms", "/privacy", "/sign-in", "/no--such-page"]) {
        await page.goto(path);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await expectAccessible(page);
      }
      await page.goto(`/invite/${"x".repeat(43)}`);
      await expect(page.getByRole("heading", { name: "This link is not valid" })).toBeVisible();
      await expectAccessible(page);
    });

    test("workspace and invite pages", async ({ browser, baseURL }) => {
      const ownerContext = await browser.newContext({ viewport });
      const owner = await ownerContext.newPage();
      await signIn(ownerContext, await createUser("Dilani Owner"), baseURL!);

      await owner.goto("/w/new");
      await expect(owner.getByRole("heading", { name: "Create your business" })).toBeVisible();
      await expectAccessible(owner);

      const slug = uniqueSlug("dilani");
      await createBusiness(owner, "Dilani Wholesale", slug);
      await expectAccessible(owner);

      await owner.goto(`/w/${slug}/settings`);
      await expect(owner.getByRole("heading", { name: "Settings" })).toBeVisible();
      await expectAccessible(owner);

      await owner.goto(`/w/${slug}/team`);
      await owner.getByRole("button", { name: "Create invite link" }).click();
      const link = await owner.getByLabel("Invite link for staff").inputValue();
      await expectAccessible(owner);
      const invitePath = new URL(link).pathname;

      // The invitation as a signed-out visitor, then as the invited person.
      const guestContext = await browser.newContext({ viewport });
      const guest = await guestContext.newPage();
      await guest.goto(invitePath);
      await expect(guest.getByRole("heading", { name: "Join Dilani Wholesale" })).toBeVisible();
      await expectAccessible(guest);
      await guestContext.close();

      const staffContext = await browser.newContext({ viewport });
      const staff = await staffContext.newPage();
      await signIn(staffContext, await createUser("Ruwan Staff"), baseURL!);
      await staff.goto(invitePath);
      await expect(staff.getByRole("button", { name: "Join Dilani Wholesale" })).toBeVisible();
      await expectAccessible(staff);
      await staff.getByRole("button", { name: "Join Dilani Wholesale" }).click();
      await expect(staff).toHaveURL(new RegExp(`/w/${slug}$`));
      await staff.goto(`/w/${slug}/team`);
      await expect(
        staff.getByText("People who work in this business.").filter({ visible: true }),
      ).toBeVisible();
      await expectAccessible(staff);
      // Owner work: staff have no link and the pages do not exist.
      await expect(staff.getByRole("link", { name: "Price lists" })).toHaveCount(0);
      for (const path of [
        "price-lists",
        "customers",
        "trade-requests",
        "storefront",
        "checkout",
        "settings",
        "settings/bills",
        "settings/notifications",
      ]) {
        await staff.goto(`/w/${slug}/${path}`);
        await expect(
          staff.getByRole("heading", { name: "Page not found" }).filter({ visible: true }),
        ).toBeVisible();
      }
      await staffContext.close();

      // The owner's team page with a member listed.
      await owner.goto(`/w/${slug}/team`);
      await expect(owner.getByText("Ruwan Staff")).toBeVisible();
      await expectAccessible(owner);
      await ownerContext.close();
    });
  });
}
