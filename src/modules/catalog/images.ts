// Product images (M1 ticket 4). Files live in the public `product-images` bucket at
// {business_id}/{product_id}/{uuid}.webp (migration 0008); products.images holds
// their paths in order, the first being the cover. Everything runs in withBusiness.
import { sql } from "drizzle-orm";
import { NotFoundError, withBusiness } from "@/lib/tenancy";
import { maxImagesPerProduct } from "./rules";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The product already has the most images allowed. */
export class TooManyImagesError extends Error {
  constructor() {
    super(`A product can have up to ${maxImagesPerProduct} images.`);
    this.name = "TooManyImagesError";
  }
}

/** Whether `path` is an image file name we create for this product. */
export function isProductImagePath(businessId: string, productId: string, path: string): boolean {
  const [business, product, file, ...rest] = path.split("/");
  return (
    rest.length === 0 &&
    business === businessId &&
    product === productId &&
    file !== undefined &&
    file.endsWith(".webp") &&
    uuidPattern.test(file.slice(0, -".webp".length))
  );
}

function checkIds(productId: string) {
  if (!uuidPattern.test(productId)) throw new NotFoundError();
}

/** The product's image paths, cover first. */
export function getProductImages(businessId: string, userId: string, productId: string) {
  checkIds(productId);
  return withBusiness(businessId, userId, async ({ tx }) => {
    const rows = await tx.execute<{ images: string[] }>(
      sql`select images from products where business_id = ${businessId} and id = ${productId}`,
    );
    if (!rows[0]) throw new NotFoundError();
    return rows[0].images;
  });
}

/** How many images each of these products has. Ids that are not this business's are left out. */
export function countProductImages(
  businessId: string,
  userId: string,
  productIds: string[],
): Promise<Map<string, number>> {
  const ids = productIds.filter((id) => uuidPattern.test(id));
  return withBusiness(businessId, userId, async ({ tx }) => {
    if (ids.length === 0) return new Map();
    const rows = await tx.execute<{ id: string; count: number }>(sql`
      select id, cardinality(images) as count from products
      where business_id = ${businessId} and id in (${sql.join(ids, sql`, `)})`);
    return new Map(rows.map((row) => [row.id, Number(row.count)]));
  });
}

async function updateImages(
  businessId: string,
  userId: string,
  productId: string,
  change: ReturnType<typeof sql>,
  condition: ReturnType<typeof sql>,
): Promise<string[] | null> {
  checkIds(productId);
  return withBusiness(businessId, userId, async ({ tx }) => {
    const rows = await tx.execute<{ images: string[] }>(sql`
      update products set images = ${change}
      where business_id = ${businessId} and id = ${productId} and ${condition}
      returning images`);
    if (rows[0]) return rows[0].images;
    const exists = await tx.execute(
      sql`select 1 from products where business_id = ${businessId} and id = ${productId}`,
    );
    if (exists.length === 0) throw new NotFoundError();
    return null; // The product exists but the condition did not hold.
  });
}

/** Adds an uploaded image at the end. Throws TooManyImagesError when the product is full. */
export async function addProductImage(
  businessId: string,
  userId: string,
  productId: string,
  path: string,
): Promise<string[]> {
  if (!isProductImagePath(businessId, productId, path)) throw new NotFoundError();
  const images = await updateImages(
    businessId,
    userId,
    productId,
    sql`array_append(images, ${path}::text)`,
    sql`cardinality(images) < ${maxImagesPerProduct}`,
  );
  if (images === null) throw new TooManyImagesError();
  return images;
}

/** Removes one image path and returns the rest. NotFoundError when it is not on the product. */
export async function removeProductImage(
  businessId: string,
  userId: string,
  productId: string,
  path: string,
): Promise<string[]> {
  const images = await updateImages(
    businessId,
    userId,
    productId,
    sql`array_remove(images, ${path}::text)`,
    sql`${path}::text = any(images)`,
  );
  if (images === null) throw new NotFoundError();
  return images;
}

/** Moves one image to the front, making it the cover. */
export async function setProductCover(
  businessId: string,
  userId: string,
  productId: string,
  path: string,
): Promise<string[]> {
  const images = await updateImages(
    businessId,
    userId,
    productId,
    sql`array_prepend(${path}::text, array_remove(images, ${path}::text))`,
    sql`${path}::text = any(images)`,
  );
  if (images === null) throw new NotFoundError();
  return images;
}
