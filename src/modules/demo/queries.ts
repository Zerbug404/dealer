import { sql } from "drizzle-orm";
import { cookies } from "next/headers";
import { withUser } from "@/lib/tenancy";
import type { BusinessType } from "@/modules/accounts/business-types";
import { demoBuyerCookie } from "@/modules/pricing/buying-as";
import type { DemoBuyer } from "./rules";

/** When the person's demo access ends, or null when they have none. */
export function demoAccessUntil(userId: string): Promise<Date | null> {
  return withUser(userId, async ({ tx }) => {
    const [row] = await tx.execute<{ until: string | Date | null }>(
      sql`select app.my_demo_access() as until`,
    );
    return row?.until ? new Date(row.until) : null;
  });
}

export type DemoBusiness = {
  id: string;
  name: string;
  businessType: BusinessType;
  city: string;
  industry: string;
  summary: string;
  logoPath: string | null;
  /** The person's own copy, once they have opened it. */
  copy: { slug: string; until: Date } | null;
};

/** The demos on offer to this person; empty without access. */
export function listDemos(userId: string): Promise<DemoBusiness[]> {
  return withUser(userId, async ({ tx }) => {
    const rows = await tx.execute<
      Omit<DemoBusiness, "copy"> & { copySlug: string | null; copyUntil: string | Date | null }
    >(sql`
      select id, name, business_type as "businessType", city, industry, summary,
        logo_path as "logoPath", copy_slug as "copySlug", copy_until as "copyUntil"
      from app.demo_businesses()`);
    return rows.map(({ copySlug, copyUntil, ...demo }) => ({
      ...demo,
      copy: copySlug && copyUntil ? { slug: copySlug, until: new Date(copyUntil) } : null,
    }));
  });
}

/** Which customer the person plays in their demo stores: a retail one until they switch. */
export async function demoBuyer(): Promise<DemoBuyer> {
  return (await cookies()).get(demoBuyerCookie)?.value === "trade" ? "trade" : "retail";
}
