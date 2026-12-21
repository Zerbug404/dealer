import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { NotFoundError } from "@/lib/tenancy";
import { addMember, admin, createBusiness } from "@/test/tenancy";
import {
  addProductImage,
  getProductImages,
  isProductImagePath,
  removeProductImage,
  setProductCover,
  TooManyImagesError,
} from "./images";
import { products } from "./schema";

async function productOf(businessId: string) {
  const [row] = await admin()
    .insert(products)
    .values({ businessId, name: "Cable" })
    .returning({ id: products.id });
  return row!.id;
}

const imagePath = (businessId: string, productId: string) =>
  `${businessId}/${productId}/${randomUUID()}.webp`;

describe("isProductImagePath", () => {
  const business = randomUUID();
  const product = randomUUID();
  it("accepts only our own file names in the product's folder", () => {
    expect(isProductImagePath(business, product, imagePath(business, product))).toBe(true);
    expect(isProductImagePath(business, product, imagePath(randomUUID(), product))).toBe(false);
    expect(isProductImagePath(business, product, imagePath(business, randomUUID()))).toBe(false);
    expect(isProductImagePath(business, product, `${business}/${product}/x.webp`)).toBe(false);
    expect(
      isProductImagePath(business, product, `${business}/${product}/${randomUUID()}.png`),
    ).toBe(false);
    expect(
      isProductImagePath(business, product, `${business}/${product}/../${randomUUID()}.webp`),
    ).toBe(false);
  });
});

describe("product images", () => {
  it("adds, reorders and removes images, up to eight", async () => {
    const a = await createBusiness();
    const staff = await addMember(a.businessId, "staff");
    const product = await productOf(a.businessId);
    const paths = Array.from({ length: 8 }, () => imagePath(a.businessId, product));
    for (const path of paths) await addProductImage(a.businessId, staff, product, path);
    expect(await getProductImages(a.businessId, a.userId, product)).toEqual(paths);
    await expect(
      addProductImage(a.businessId, a.userId, product, imagePath(a.businessId, product)),
    ).rejects.toBeInstanceOf(TooManyImagesError);

    expect(await setProductCover(a.businessId, a.userId, product, paths[3]!)).toEqual([
      paths[3],
      ...paths.filter((_, index) => index !== 3),
    ]);
    const left = await removeProductImage(a.businessId, a.userId, product, paths[0]!);
    expect(left).toHaveLength(7);
    expect(left).not.toContain(paths[0]);
    await expect(
      removeProductImage(a.businessId, a.userId, product, paths[0]!),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      setProductCover(a.businessId, a.userId, product, paths[0]!),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it("refuses paths outside the product's folder", async () => {
    const a = await createBusiness();
    const product = await productOf(a.businessId);
    const other = await productOf(a.businessId);
    await expect(
      addProductImage(a.businessId, a.userId, product, imagePath(a.businessId, other)),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      addProductImage(a.businessId, a.userId, product, "../../etc.webp"),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it("never reads or changes another business's product", async () => {
    const a = await createBusiness({ name: "A" });
    const b = await createBusiness({ name: "B" });
    const product = await productOf(a.businessId);
    const path = imagePath(a.businessId, product);
    await addProductImage(a.businessId, a.userId, product, path);

    // B's owner, acting in B, with A's product id or A's paths.
    await expect(getProductImages(b.businessId, b.userId, product)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(
      addProductImage(b.businessId, b.userId, product, imagePath(b.businessId, product)),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(removeProductImage(b.businessId, b.userId, product, path)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(setProductCover(b.businessId, b.userId, product, path)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    // B's owner naming business A directly is not a member of it.
    await expect(
      addProductImage(a.businessId, b.userId, product, imagePath(a.businessId, product)),
    ).rejects.toBeInstanceOf(NotFoundError);

    const [row] = await admin()
      .select({ images: products.images })
      .from(products)
      .where(eq(products.id, product));
    expect(row?.images).toEqual([path]);
  });
});
