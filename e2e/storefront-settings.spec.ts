import { expect, test } from "@playwright/test";
import sharp from "sharp";
import { expectAccessible } from "./support/axe";
import { seedProducts } from "./support/catalog";
import { createUser, signIn } from "./support/supabase";
import { createBusiness, uniqueSlug } from "./support/workspace";

test("an owner styles the store and buyers see it", async ({ page, context, browser, baseURL }) => {
  await signIn(context, await createUser("Storefront Owner"), baseURL!);
  const slug = uniqueSlug("style");
  await createBusiness(page, "Styled Traders", slug);
  await seedProducts(slug, [{ name: "Desk lamp", sku: "LMP-1", price: 450_000 }]);

  // The Overview asks the owner to style the store until they save once.
  const styleStep = page.getByRole("link", { name: "Style store" });
  await expect(styleStep).toBeVisible();
  await styleStep.click();
  await expect(page.getByRole("heading", { level: 1, name: "Storefront" })).toBeVisible();
  await expectAccessible(page);

  await page.getByText("Blue", { exact: true }).click();
  await page.getByLabel("Announcement text").fill("Open on Sundays");
  await page.getByRole("button", { name: "Move New arrivals up" }).click();
  await page.getByRole("checkbox", { name: /^Categories/ }).uncheck();
  // Banners are optional and off by default; turning them on with none shows nothing.
  await expect(page.getByLabel("Show banners on the store home")).not.toBeChecked();
  await expect(page.getByRole("button", { name: "Add banner" })).toBeVisible();
  await page.getByLabel("Show banners on the store home").check();
  await page.getByRole("button", { name: "Save storefront" }).click();
  await expect(page.getByText("Storefront saved").first()).toBeVisible();

  // The saved choices come back after a reload.
  await page.reload();
  await expect(page.getByLabel("Announcement text")).toHaveValue("Open on Sundays");
  await expect(page.getByRole("radio", { name: "Blue" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: /^Categories/ })).not.toBeChecked();
  await expect(page.getByLabel("Show banners on the store home")).toBeChecked();

  await page.goto(`/w/${slug}`);
  await expect(page.getByText("Style your store, done", { exact: false })).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Style store" })).toHaveCount(0);

  const guestContext = await browser.newContext();
  const guest = await guestContext.newPage();
  await guest.goto(`/${slug}`);
  await expect(guest.getByText("Open on Sundays")).toBeVisible();
  await expect(guest.locator('[data-accent="blue"]')).toHaveCount(1);
  await expect(guest.getByRole("heading", { name: "New arrivals" })).toBeVisible();
  await expect(guest.getByRole("region", { name: "Store banners" })).toHaveCount(0);
  await guestContext.close();
});

test("an owner adds a banner with a link and can hide it again", async ({
  page,
  context,
  browser,
  baseURL,
}) => {
  await signIn(context, await createUser("Banner Owner"), baseURL!);
  const slug = uniqueSlug("banner");
  await createBusiness(page, "Banner Traders", slug);
  await seedProducts(slug, [
    { name: "Desk lamp", sku: "LMP-1", price: 450_000 },
    { name: "Old lamp", sku: "LMP-2", price: 450_000, hidden: true },
  ]);
  await page.goto(`/w/${slug}/storefront`);

  const wide = await sharp({
    create: { width: 1500, height: 500, channels: 3, background: { r: 8, g: 127, b: 79 } },
  })
    .png()
    .toBuffer();
  // With banners on, a new one still waits for a save.
  await page.getByLabel("Show banners on the store home").check();
  await page.getByRole("button", { name: "Save storefront" }).click();
  await expect(page.getByText("Storefront saved").first()).toBeVisible();
  const add = page.getByLabel("Add banner");
  const waits = page.getByRole("form", { name: "Store design" }).getByText("Shown after you save");
  await add.setInputFiles({ name: "sale.png", mimeType: "image/png", buffer: wide });
  await expect(page.getByRole("heading", { name: /Banner 1 of 1/ })).toBeVisible();
  await expect(waits).toBeVisible();
  const guestContext = await browser.newContext();
  const guest = await guestContext.newPage();
  const banners = guest.getByRole("region", { name: "Store banners" });
  await guest.goto(`/${slug}`);
  await expect(guest.getByRole("link", { name: "Banner Traders" }).first()).toBeVisible();
  await expect(banners).toHaveCount(0);

  // It is still there, and still waiting, after a reload. Undo asks, then deletes it.
  await page.reload();
  await expect(waits).toBeVisible();
  await page.getByRole("button", { name: "Undo changes" }).click();
  await page.getByRole("button", { name: "Undo and delete" }).click();
  await expect(page.getByRole("heading", { name: /Banner 1/ })).toHaveCount(0);
  await expect(async () => {
    await page.reload();
    await expect(page.getByLabel("Show banners on the store home")).toBeChecked();
    await expect(page.getByRole("heading", { name: /Banner 1/ })).toHaveCount(0);
  }).toPass({ timeout: 15_000 });
  // A file picked right after load can be lost before hydration; retry until it lands.
  await expect(async () => {
    await add.setInputFiles({ name: "sale.png", mimeType: "image/png", buffer: wide });
    await expect(page.getByLabel("Describe the picture")).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 20_000 });

  await page.getByLabel("Describe the picture").fill("Summer sale on lamps");
  // A web address needs button text before the page saves.
  const opens = page.getByLabel("Opens");
  await opens.selectOption("A web address");
  await page.getByLabel("Web address").fill("https://example.com/lamps");
  await page.getByLabel("Button text").fill("");
  await page.getByRole("button", { name: "Save storefront" }).click();
  await expect(
    page.getByText("Check what the button opens and its text for banner 1."),
  ).toBeVisible();
  await expect(page.getByText("Add button text for the link.")).toBeVisible();
  // Picking a kind without choosing what to open is not saved as nothing.
  await opens.selectOption("A product");
  await page.getByLabel("Button text").fill("");
  await page.getByRole("button", { name: "Save storefront" }).click();
  await expect(page.getByText("Choose a product, or set Opens to Nothing.")).toBeVisible();
  // A product is found by name; a hidden one is not offered.
  await page.getByLabel("Product", { exact: true }).fill("lamp");
  const found = page.getByRole("list", { name: "Products found" }).getByRole("button");
  await expect(found).toHaveText([/Desk lamp/]);
  await expectAccessible(page);
  await found.click();
  await expect(page.getByText("Desk lamp", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Change product" })).toBeVisible();
  // Or the button opens every product.
  await opens.selectOption("All products");
  await page.getByLabel("Button text").fill("Shop lamps");
  await expectAccessible(page);
  await page.getByRole("button", { name: "Save storefront" }).click();
  await expect(page.getByText("Not saved yet.", { exact: true })).toHaveCount(0);
  await expect(waits).toHaveCount(0);

  // Phones show a wide picture whole, with the button text under it, never on it.
  const phoneContext = await browser.newContext({ viewport: { width: 360, height: 780 } });
  const phone = await phoneContext.newPage();
  const shape = async () => {
    const link = phone.getByRole("link", { name: /Shop lamps/ });
    const picture = (await link.locator("picture").boundingBox())!;
    const text = (await link.getByText("Shop lamps", { exact: true }).boundingBox())!;
    expect(text.y).toBeGreaterThanOrEqual(picture.y + picture.height);
    return Math.round((picture.width / picture.height) * 10) / 10;
  };
  await phone.goto(`/${slug}`);
  expect(await shape()).toBe(3);

  // An optional separate picture for phones.
  await page.getByLabel("Add a phone picture for banner 1").setInputFiles({
    name: "sale-phone.png",
    mimeType: "image/png",
    buffer: wide,
  });
  await expect(page.getByText("Phone picture added.")).toBeVisible();
  await expect(page.getByRole("img", { name: "Phone picture for banner 1" })).toBeVisible();

  await guest.reload();
  const link = banners.getByRole("link", { name: /Shop lamps/ });
  await expect(link).toHaveAttribute("href", `/${slug}/products`);
  await expect(banners.locator('source[media="(max-width: 639px)"]')).toHaveCount(1);

  // The phone picture has a frame of its own.
  await expect(async () => {
    await phone.reload();
    expect(await shape()).toBe(2);
  }).toPass({ timeout: 20_000 });
  await phoneContext.close();

  // Turning banners off keeps the banner but shows nothing on the store.
  await page.getByLabel("Show banners on the store home").uncheck();
  await page.getByRole("button", { name: "Save storefront" }).click();
  await expect(page.getByText("Storefront saved").first()).toBeVisible();
  // The earlier "saved" toast may still show, so wait for the store itself.
  await expect(async () => {
    await guest.reload();
    await expect(guest.getByRole("region", { name: "Store banners" })).toHaveCount(0, {
      timeout: 2_000,
    });
  }).toPass({ timeout: 20_000 });
  await page.reload();
  await expect(page.getByLabel("Show banners on the store home")).not.toBeChecked();
  await expect(page.getByLabel("Button text")).toHaveValue("Shop lamps");
  await guestContext.close();
});

test("unsaved changes stay in view and are not lost without asking", async ({
  page,
  context,
  baseURL,
}) => {
  await signIn(context, await createUser("Careful Owner"), baseURL!);
  const slug = uniqueSlug("unsaved");
  await createBusiness(page, "Careful Traders", slug);
  await seedProducts(slug, [{ name: "Ledger book", sku: "LED-1", price: 45_000 }]);
  await page.goto(`/w/${slug}`);
  await page.getByRole("link", { name: "Style store" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Storefront" })).toBeVisible();
  const text = page.getByLabel("Announcement text");
  const save = page.getByRole("button", { name: "Save storefront" });
  const question = page.getByRole("dialog", { name: "Leave without saving?" });
  const checkoutTab = page.getByRole("link", { name: "Checkout", exact: true });

  // The starting settings can be kept as they are, once.
  await save.click();
  await expect(save).toHaveCount(0);

  // Undo takes a change back.
  await text.fill("Closed on Monday");
  await expect(save).toBeInViewport();
  await expectAccessible(page);
  await page.getByRole("button", { name: "Undo changes" }).click();
  await expect(text).toHaveValue("");
  await expect(save).toHaveCount(0);

  // A link asks first, and keeps the text when the person stays.
  await text.fill("Open late");
  await checkoutTab.click();
  await expect(question).toBeVisible();
  await expect(question.getByRole("button", { name: "Keep editing" })).toBeFocused();
  await expectAccessible(page);
  await question.getByRole("button", { name: "Keep editing" }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${slug}/storefront$`));
  await expect(text).toHaveValue("Open late");

  // So does Back, as often as it is pressed.
  for (let press = 0; press < 2; press += 1) {
    await page.evaluate(() => window.history.back());
    await expect(question.getByRole("button", { name: "Keep editing" })).toBeFocused();
    // Escape in the same frame as the opening can come before the dialog listens for it.
    await expect(async () => {
      await page.keyboard.press("Escape");
      await expect(question).toHaveCount(0, { timeout: 1_000 });
    }).toPass({ timeout: 10_000 });
    await expect(text).toHaveValue("Open late");
  }

  // And a result picked in the workspace search.
  await page.keyboard.press("Control+k");
  await page.getByRole("combobox").fill("Ledger");
  await page.getByRole("option", { name: /Ledger book/ }).click();
  await question.getByRole("button", { name: "Keep editing" }).click();
  await expect(text).toHaveValue("Open late");
  // The search is gone, so the form has the focus.
  await expect(page.getByRole("form", { name: "Store design" })).toBeFocused();

  // Leaving goes on to the page that was asked for, and Back returns in one step.
  await checkoutTab.click();
  await question.getByRole("button", { name: "Leave page" }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${slug}/checkout$`));
  await page.getByLabel("Prefix").fill("CT");
  await page.getByRole("link", { name: "Design", exact: true }).click();
  await question.getByRole("button", { name: "Leave page" }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${slug}/storefront$`));
  await expect(text).toHaveValue("");

  // Once saved nothing is asked, and Back leaves the page.
  await text.fill("Open late");
  await save.click();
  await expect(page.getByText("Not saved yet.", { exact: true })).toHaveCount(0);
  await page.evaluate(() => window.history.back());
  await expect(page).not.toHaveURL(new RegExp(`/w/${slug}/storefront$`));
  await expect(question).toHaveCount(0);
});

test("the storefront page leads to every store setting and previews unsaved changes", async ({
  page,
  context,
  baseURL,
}) => {
  await signIn(context, await createUser("Preview Owner"), baseURL!);
  const slug = uniqueSlug("preview");
  await createBusiness(page, "Preview Traders", slug);
  await seedProducts(slug, [{ name: "Tea tray", sku: "TEA-1", price: 125_000 }]);
  await page.goto(`/w/${slug}/storefront`);

  for (const [title, path] of [
    ["Logo, name and description", "settings"],
    ["WhatsApp and city", "settings"],
    ["Categories", "products/categories"],
    ["Featured products", "products"],
    ["Price lists for business buyers", "price-lists"],
    ["Pickup and delivery", "checkout"],
  ]) {
    await expect(page.getByRole("main").getByRole("link", { name: title })).toHaveAttribute(
      "href",
      `/w/${slug}/${path}`,
    );
  }
  await expect(page.getByText("Preview Traders, no logo or description yet")).toBeVisible();

  // The preview follows the form before anything is saved.
  const phone = page.frameLocator('iframe[title="Store preview, phone"]');
  await expect(phone.getByText("Tea tray")).toBeVisible();
  await page.getByLabel("Announcement text").fill("Closed for Vesak");
  await expect(phone.getByText("Closed for Vesak")).toBeVisible();
  await page.getByText("Blue", { exact: true }).click();
  await expect(phone.locator('[data-accent="blue"]')).toHaveCount(1);
  await page.getByRole("checkbox", { name: /^New arrivals/ }).uncheck();
  await expect(phone.getByText("Tea tray")).toHaveCount(0);
  // The tabs belong to the computer layout.
  await expect(phone.getByText("Products", { exact: true }).first()).toBeHidden();
  await page.getByRole("button", { name: "Computer" }).click();
  const computer = page.frameLocator('iframe[title="Store preview, computer"]');
  await expect(computer.getByText("Products", { exact: true }).first()).toBeVisible();
  await expectAccessible(page);

  // On a phone it opens from the save bar.
  await page.setViewportSize({ width: 360, height: 740 });
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "Preview" });
  await expect(panel.frameLocator("iframe").getByText("Closed for Vesak")).toBeVisible();
  await expectAccessible(page);
  // Escape closes it from inside the preview too.
  await panel.locator("iframe").focus();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(page.getByLabel("Announcement text")).toHaveValue("Closed for Vesak");
});
