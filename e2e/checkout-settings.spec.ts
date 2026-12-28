import { expect, test } from "@playwright/test";
import { expectAccessible } from "./support/axe";
import { createUser, signIn } from "./support/supabase";
import { createBusiness, uniqueSlug } from "./support/workspace";

// Checkout settings (docs/specs/M4-orders.md, tickets 3 and 5): the owner reaches
// them from the sidebar and the Overview step, which is done once they are saved.

test("an owner sets up checkout from the Overview", async ({ page, context, baseURL }) => {
  await signIn(context, await createUser("Checkout Setup"), baseURL!);
  const slug = uniqueSlug("setup");
  await createBusiness(page, "Setup Traders", slug);
  await page.goto(`/w/${slug}`);
  await page.getByRole("link", { name: "Set up checkout" }).click();
  await expect(page.getByRole("heading", { name: "Storefront", level: 1 })).toBeVisible();
  await expect(
    page
      .getByRole("navigation", { name: "Storefront pages" })
      .getByRole("link", { name: "Checkout" }),
  ).toHaveAttribute("aria-current", "page");
  await expectAccessible(page);
  await page.getByRole("button", { name: "Save checkout" }).click();
  await expect(page.getByText("Checkout saved").first()).toBeVisible();

  await page.goto(`/w/${slug}`);
  await expect(page.getByText("Set up checkout, done", { exact: false })).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Set up checkout" })).toHaveCount(0);
});

test("the order message keeps its line breaks and shows WhatsApp formatting", async ({
  page,
  context,
  baseURL,
}) => {
  await signIn(context, await createUser("Message Owner"), baseURL!);
  const slug = uniqueSlug("message");
  await createBusiness(page, "Message Traders", slug);
  await page.goto(`/w/${slug}/checkout`);
  const template =
    "Hello {store},\n\n*ORDER SUMMARY*\nReference: {number}\nItems: {items}\nTotal: {total}\n\n{link}";
  const editor = page.getByRole("textbox", { name: "Message" });
  // Filling while React takes over the page can leave the default message after the new one.
  await expect(async () => {
    await editor.fill(template);
    await expect(editor).toHaveValue(template, { timeout: 1_000 });
  }).toPass({ timeout: 20_000 });

  const preview = page
    .getByText("Preview with an example order")
    .locator("xpath=following-sibling::p");
  await expect(preview.locator("strong")).toHaveText("ORDER SUMMARY");
  // innerText follows the line breaks as they are drawn.
  const drawn =
    /^Hello Message Traders,\n\nORDER SUMMARY\nReference: .+\nItems: 3 products\nTotal: /;
  expect(await preview.innerText()).toMatch(drawn);
  await expectAccessible(page);

  await page.getByRole("button", { name: "Save checkout" }).click();
  await expect(page.getByText("Checkout saved").first()).toBeVisible();
  await page.reload();
  await expect(editor).toHaveValue(template);
  expect(await preview.innerText()).toMatch(drawn);
});
