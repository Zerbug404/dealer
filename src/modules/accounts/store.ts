// What a store page may show about the business behind it (M2). Read only inside
// withStore, through app.store_profile(), which returns public fields only.
import { sql } from "drizzle-orm";
import type { StoreContext } from "@/lib/tenancy";
import { businessTypes, type BusinessType } from "./business-types";
import { readStorefrontSettings, type StorefrontSettings } from "./settings";

export type StoreProfile = {
  id: string;
  slug: string;
  name: string;
  businessType: BusinessType;
  city: string;
  address: string | null;
  /** E.164, for example +94771234567, or empty when not set. */
  whatsapp: string;
  description: string | null;
  logoPath: string | null;
  storefront: StorefrontSettings;
};

type ProfileRow = {
  id: string;
  slug: string;
  name: string;
  business_type: string;
  city: string;
  address: string | null;
  whatsapp: string;
  description: string | null;
  logo_path: string | null;
  storefront: unknown;
};

export async function getStoreProfile({ tx }: StoreContext): Promise<StoreProfile | null> {
  const rows = await tx.execute<ProfileRow>(
    sql`select id, slug, name, business_type, city, address, whatsapp, description, logo_path, storefront
        from app.store_profile()`,
  );
  const row = rows[0];
  if (!row) return null;
  const businessType = (businessTypes as readonly string[]).includes(row.business_type)
    ? (row.business_type as BusinessType)
    : "other";
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    businessType,
    city: row.city,
    address: row.address,
    whatsapp: row.whatsapp,
    description: row.description,
    logoPath: row.logo_path,
    storefront: readStorefrontSettings(row.storefront),
  };
}
