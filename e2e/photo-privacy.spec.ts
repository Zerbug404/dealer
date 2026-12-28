import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import sharp from "sharp";
import { hideProduct, openStore, seedProducts, setBusinessStatus } from "./support/catalog";
import { createUser, signIn } from "./support/supabase";
import { createBusiness, uniqueSlug } from "./support/workspace";

test("a photo opens for buyers only while its product and store are open", async ({
  page,
  context,
  baseURL,
  playwright,
}) => {
  test.slow();
  await signIn(context, await createUser("Nimal Perera"), baseURL!);
  const slug = uniqueSlug("private");
  await createBusiness(page, "Private Photo Traders", slug);
  await openStore(slug, "closed");
  await seedProducts(slug, [{ name: "Wall clock", sku: "CLK-1", price: 100000, stock: 5 }]);

  // The seller adds a photo while the store is still closed.
  await page.goto(`/w/${slug}/products`);
  await page.getByRole("main").getByRole("link", { name: "Wall clock" }).click();
  const buffer = await sharp({
    create: { width: 900, height: 900, channels: 3, background: { r: 200, g: 40, b: 40 } },
  })
    .png()
    .toBuffer();
  await page
    .getByLabel("Add photos")
    .setInputFiles({ name: "clock.png", mimeType: "image/png", buffer }, { timeout: 10_000 });
  const mine = page.locator('img[src*="/images/own/"]').first();
  const width = () => mine.evaluate((image: HTMLImageElement) => image.naturalWidth);
  await expect(mine).toBeVisible();
  await expect.poll(width).toBeGreaterThan(0);
  const path = /\/images\/own\/([^?]+)/.exec((await mine.getAttribute("src"))!)![1]!;

  // A visitor who has every address of the photo.
  const visitor = await playwright.request.newContext({ baseURL });
  const storage = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const old = `${storage}/storage/v1/object/public/product-images/${path}`;
  const status = async (address: string) => (await visitor.get(address)).status();
  const resized = (source: string) => `/_next/image?url=${encodeURIComponent(source)}&w=384&q=75`;
  const expectClosed = async () => {
    expect(await status(`/images/${path}`)).toBe(404);
    expect(await status(`/images/own/${path}?w=384`)).toBe(404);
    expect(await status(old)).toBeGreaterThanOrEqual(400);
    expect(await status(resized(old))).toBe(400);
  };
  await expectClosed();

  // Buyers see it in the open store, resized.
  await openStore(slug);
  expect(await status(`/images/${path}`)).toBe(200);
  expect(await status(`/images/own/${path}?w=384`)).toBe(404);
  const guest = await context.browser()!.newContext({ baseURL });
  const shop = await guest.newPage();
  await shop.goto(`/${slug}`);
  const card = shop.getByRole("article").locator("img");
  await expect(card).toHaveAttribute("src", /_next\/image\?url=%2Fimages%2F/);
  await expect
    .poll(() => card.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBeGreaterThan(0);
  await guest.close();

  // Nobody can list the store's photos.
  const everyone = createClient(storage, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false },
  });
  const folder = path.slice(0, path.lastIndexOf("/"));
  expect((await everyone.storage.from("product-images").list(folder)).data ?? []).toEqual([]);

  // Hidden: closed to the visitor, still shown to the seller.
  await hideProduct(slug, "Wall clock");
  await expectClosed();
  await page.reload();
  await expect.poll(width).toBeGreaterThan(0);

  await setBusinessStatus(slug, "suspended");
  await expectClosed();
  await visitor.dispose();
});
