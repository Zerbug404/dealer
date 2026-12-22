import { expect, test } from "@playwright/test";
import { createUser, signIn } from "./support/supabase";
import { createBusiness, uniqueSlug } from "./support/workspace";

test("an invite link adds staff once, and staff cannot manage the team", async ({
  browser,
  baseURL,
}) => {
  // The owner creates a business and a staff invite link.
  const ownerContext = await browser.newContext();
  const owner = await ownerContext.newPage();
  await signIn(ownerContext, await createUser("Shanika Owner"), baseURL!);
  const slug = uniqueSlug("shanika");
  await createBusiness(owner, "Shanika Distributors", slug);
  await owner.goto(`/w/${slug}/team`);
  await owner.getByRole("button", { name: "Create invite link" }).click();
  const link = await owner.getByLabel("Invite link for staff").inputValue();
  expect(link).toMatch(/\/invite\/[A-Za-z0-9_-]{43}$/);
  const invitePath = new URL(link).pathname;

  // A signed-out visitor sees who invited them and is asked to sign in.
  const guestContext = await browser.newContext();
  const guest = await guestContext.newPage();
  await guest.goto(invitePath);
  await expect(guest.getByRole("heading", { name: "Join Shanika Distributors" })).toBeVisible();
  await expect(guest.getByRole("button", { name: "Sign in with Google to join" })).toBeVisible();
  await guestContext.close();

  // The invited person signs in, joins and lands in the workspace as staff.
  const staffContext = await browser.newContext();
  const staff = await staffContext.newPage();
  await signIn(staffContext, await createUser("Amaya Staff"), baseURL!);
  await staff.goto(invitePath);
  await staff.getByRole("button", { name: "Join Shanika Distributors" }).click();
  await expect(staff).toHaveURL(new RegExp(`/w/${slug}$`));

  // Staff see the team but none of the owner's actions.
  await staff.goto(`/w/${slug}/team`);
  await expect(
    staff.getByText("People who work in this business.").filter({ visible: true }),
  ).toBeVisible();
  await expect(staff.getByRole("button", { name: "Create invite link" })).toHaveCount(0);
  await expect(staff.getByRole("button", { name: /Remove/ })).toHaveCount(0);
  await staffContext.close();

  // The owner sees the new member, and the link no longer works.
  await owner.reload();
  await expect(owner.getByText("Amaya Staff").filter({ visible: true })).toBeVisible();
  await owner.goto(invitePath);
  await expect(owner.getByRole("heading", { name: "This link has been used" })).toBeVisible();

  // Removing staff cancels unused links, and the form stops offering the one just made.
  await owner.goto(`/w/${slug}/team`);
  await owner.getByRole("button", { name: "Create invite link" }).click();
  await expect(owner.getByLabel("Invite link for staff")).toBeVisible();
  await owner.getByRole("button", { name: /^Remove Amaya Staff/ }).click();
  await owner.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
  await expect(owner.getByRole("dialog")).toBeHidden();
  await expect(owner.getByText("Amaya Staff").filter({ visible: true })).toHaveCount(0);
  await expect(owner.getByLabel("Invite link for staff")).toHaveCount(0);
  await ownerContext.close();
});
