import { sql } from "drizzle-orm";
import type { StoreContext } from "@/lib/tenancy";

// What store pages may know about pricing. Guests never read price lists; they
// learn only whether the store offers trade prices at all.

/** True when the current store has a price list besides Retail. */
export async function storeOffersTrade({ tx }: StoreContext): Promise<boolean> {
  const [row] = await tx.execute<{ offers: boolean }>(
    sql`select app.store_offers_trade() as offers`,
  );
  return row?.offers ?? false;
}
