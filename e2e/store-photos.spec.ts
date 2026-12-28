import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { openStore, seedProductPhoto, seedProducts } from "./support/catalog";
import { createUser, signIn } from "./support/supabase";
import { createBusiness, uniqueSlug } from "./support/workspace";

/** A three-colour picture, so a cropped side would show. */
const picture = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: { r: 200, g: 40, b: 40 } } })
    .png()
    .toBuffer();

/** Next.js refuses to resize files from a private address, so the test answers for it. */
async function serveResized(page: Page) {
  const body = await picture(96, 32);
  await page.route("**/_next/image?**", (route) =>
    route.fulfill({ contentType: "image/png", body }),
  );
}

test("a page's first four product photos load at once and the rest when scrolled to", async ({
  page,
  context,
  baseURL,
}) => {
  await signIn(context, await createUser("Nimal Perera"), baseURL!);
  const slug = uniqueSlug("photos");
  await createBusiness(page, "Photo Traders", slug);
  const names = Array.from({ length: 6 }, (_, index) => `Clock ${index + 1}`);
  await seedProducts(
    slug,
    names.map((name, index) => ({ name, sku: `CLK-${index}`, price: 100000, stock: 5 })),
  );
  for (const name of names) await seedProductPhoto(slug, name);
  await openStore(slug);
  await serveResized(page);
  for (const path of [`/${slug}`, `/${slug}/products`]) {
    await page.goto(path);
    const photos = page.getByRole("article").locator("img");
    await expect(photos).toHaveCount(6);
    expect(
      await photos.evaluateAll((all) => all.map((photo) => photo.getAttribute("loading"))),
    ).toEqual(["eager", "eager", "eager", "eager", "lazy", "lazy"]);
  }
});

test("an owner sees the whole logo before saving it", async ({ page, context, baseURL }) => {
  await signIn(context, await createUser("Nimal Perera"), baseURL!);
  const slug = uniqueSlug("logo");
  await createBusiness(page, "Wide Logo Traders", slug);
  await serveResized(page);
  await page.goto(`/w/${slug}/settings`);
  const file = { name: "logo.png", mimeType: "image/png", buffer: await picture(1200, 400) };
  const choose = async (button: string) => {
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: button }).click();
    await (await chooser).setFiles(file);
  };

  await choose("Upload logo");
  const preview = page.getByRole("img", { name: "Preview of your new logo" });
  await expect(preview).toBeVisible();
  // All of it, within 512 px: a crop would be square.
  expect(
    await preview.evaluate((image: HTMLImageElement) => [image.naturalWidth, image.naturalHeight]),
  ).toEqual([512, 171]);

  await expect(page.getByRole("button", { name: "Save logo" })).toBeFocused();

  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(preview).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Upload logo" })).toBeFocused();

  await choose("Upload logo");
  await page.getByRole("button", { name: "Save logo" }).click();
  await expect(page.getByText("Logo saved.")).toBeVisible();
  await expect(page.getByRole("img", { name: "Wide Logo Traders logo" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Change logo" })).toBeFocused();
  await page.reload();
  await page.getByRole("button", { name: "Remove logo" }).click();
  await expect(page.getByText("Logo removed.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Upload logo" })).toBeFocused();
});
