// Catalog reads for store pages (M2). They run only inside withStore, where the store
// policies already limit rows to the store's active products; the filters here repeat
// that so the intent is plain and a policy mistake cannot widen a result.
import { and, count, eq } from "drizzle-orm";
import type { StoreContext } from "@/lib/tenancy";
import { products } from "./schema";

/** How many active products the store shows. */
export async function countStoreProducts({ tx, storeId }: StoreContext): Promise<number> {
  const [row] = await tx
    .select({ total: count() })
    .from(products)
    .where(and(eq(products.businessId, storeId), eq(products.status, "active")));
  return row?.total ?? 0;
}
