import { beforeEach, expect, it, vi } from "vitest";
import { addProductPhoto, admin, createBusiness } from "@/test/tenancy";
import { bulkProductsAction, deleteProductAction, saveProductAction } from "./actions";
import { saveImportBatchAction, startImportAction } from "./import-actions";
import { autoMap, checkImport, importBatches } from "./import-rules";
import { getProductForEdit } from "./products";
import { productVariants } from "./schema";

const session = vi.hoisted(() => ({ userId: "" }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => ({ id: session.userId, email: "person@example.test" }),
}));
// The photos whose resized copies would be cleared.
const closed = vi.hoisted(() => [] as string[]);
vi.mock("@/lib/photo-cache", () => ({
  closePhotosLater: async (find: () => Promise<string[]> | string[]) =>
    void closed.push(...(await find())),
}));

let shop: Awaited<ReturnType<typeof createBusiness>>;
async function addProduct(businessId: string) {
  const photo = await addProductPhoto(businessId);
  const id = photo.split("/")[1]!;
  await admin()
    .insert(productVariants)
    .values({ businessId, productId: id, sku: `SKU-${id}`, retailPrice: 100 });
  return { id, photo };
}

beforeEach(async () => {
  shop = await createBusiness();
  session.userId = shop.userId;
  closed.length = 0;
});

// Resized copies live for a month, so each way a photo stops being public clears them.
it("clears photos when products are hidden in bulk, and not when they are shown", async () => {
  const other = await addProduct((await createBusiness()).businessId);
  const mine = [await addProduct(shop.businessId), await addProduct(shop.businessId)];
  const selection = { kind: "ids", ids: [...mine, other].map((product) => product.id) } as const;
  await bulkProductsAction(shop.slug, selection, { kind: "status", status: "active" });
  expect(closed).toEqual([]);
  await bulkProductsAction(shop.slug, selection, { kind: "status", status: "hidden" });
  expect(closed.sort()).toEqual(mine.map((product) => product.photo).sort());
});

it("clears the photos of products deleted in bulk", async () => {
  const other = await addProduct((await createBusiness()).businessId);
  const mine = await addProduct(shop.businessId);
  const selection = { kind: "ids", ids: [mine.id, other.id] } as const;
  await bulkProductsAction(shop.slug, selection, { kind: "delete" });
  expect(closed).toEqual([mine.photo]);
});

it("clears the photos of a deleted product, never another business's", async () => {
  const other = await addProduct((await createBusiness()).businessId);
  await deleteProductAction(shop.slug, other.id);
  expect(closed).toEqual([]);
  const mine = await addProduct(shop.businessId);
  await deleteProductAction(shop.slug, mine.id);
  expect(closed).toEqual([mine.photo]);
});

it("clears the photos of a product saved as hidden", async () => {
  const { id, photo } = await addProduct(shop.businessId);
  const form = await getProductForEdit(shop.businessId, shop.userId, id);
  const hidden = { ...form, status: "hidden" };
  expect(await saveProductAction(shop.slug, id, hidden, form!.version)).toMatchObject({ ok: true });
  await vi.waitFor(() => expect(closed).toEqual([photo]));
});

it("clears the photos of a product that an import hides", async () => {
  const { id, photo } = await addProduct(shop.businessId);
  const start = { fileName: "a.csv", mapping: { sku: "SKU" }, mode: "upsert", totalRows: 1 };
  const job = await startImportAction(shop.slug, start);
  if (!job.ok) throw new Error(job.error);
  const headers = ["Name", "SKU", "Price", "Status"];
  const importAs = (status: string) => {
    const rows = [{ line: 2, cells: ["Kettle", `SKU-${id}`, "1", status] }];
    const { products } = checkImport({ headers, rows }, autoMap(headers));
    return saveImportBatchAction(shop.slug, job.jobId, {
      mode: "upsert",
      products: importBatches(products)[0],
    });
  };
  expect(await importAs("active")).toMatchObject({ ok: true });
  expect(closed).toEqual([]);
  expect(await importAs("hidden")).toMatchObject({ ok: true, rows: [{ outcome: "updated" }] });
  expect(closed).toEqual([photo]);
});
