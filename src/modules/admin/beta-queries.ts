import { sql } from "drizzle-orm";
import { withAdmin, withGuest, type AdminSession } from "@/lib/tenancy";
import type { BusinessType } from "@/modules/accounts/business-types";
import {
  betaPageDefaults,
  betaStatuses,
  type BetaFilters,
  type BetaListQuery,
  type BetaPage,
  type BetaStatus,
  type BetaWants,
} from "./beta-rules";
import { adminPageSize } from "./queries";

// Reading beta registrations (decision 0044), through the database functions only.

/** Whether registration is open, and the page's words. For everyone. */
export function getBetaPage(): Promise<BetaPage> {
  return withGuest(async ({ tx }) => {
    const [row] = await tx.execute<{
      isOpen: boolean;
      heading: string | null;
      intro: string | null;
      thanks: string | null;
    }>(sql`select is_open as "isOpen", heading, intro, thanks from app.beta_page()`);
    return {
      isOpen: row?.isOpen === true,
      heading: row?.heading ?? betaPageDefaults.heading,
      intro: row?.intro ?? betaPageDefaults.intro,
      thanks: row?.thanks ?? betaPageDefaults.thanks,
    };
  });
}

export type BetaRegistration = {
  id: string;
  name: string;
  businessName: string;
  whatsapp: string;
  /** Null for someone who registered before the form asked for it. */
  email: string | null;
  city: string;
  wants: BetaWants;
  businessType: BusinessType | null;
  status: BetaStatus;
  createdAt: Date;
  /** How often the same number was sent. The first details are kept. */
  timesSent: number;
  lastSentAt: Date;
};
type RawRegistration = Omit<BetaRegistration, "createdAt" | "lastSentAt"> & {
  createdAt: string | Date;
  lastSentAt: string | Date;
};

const columns = sql`id, name, business_name as "businessName", whatsapp, email, city, wants,
  business_type as "businessType", status, created_at as "createdAt",
  times_sent as "timesSent", last_sent_at as "lastSentAt"`;
const toRegistration = (row: RawRegistration): BetaRegistration => ({
  ...row,
  createdAt: new Date(row.createdAt),
  lastSentAt: new Date(row.lastSentAt),
});

const filterValues = ({ city, type, wants, from, to }: BetaFilters) =>
  sql`${city}, ${type}, ${wants}, ${from}::date, ${to}::date`;

/** One page of registrations, newest first, with the number in each status. */
export function listBetaRegistrations(session: AdminSession, query: BetaListQuery) {
  return withAdmin(session, async ({ tx, level }) => {
    const status = query.tab === "all" ? null : query.tab;
    const rows = await tx.execute<RawRegistration>(sql`
      select ${columns} from app.admin_beta_registrations(${query.search}, ${status},
        ${filterValues(query)}, ${adminPageSize}, ${(query.page - 1) * adminPageSize})`);
    const found = await tx.execute<{ status: BetaStatus; registrations: number }>(sql`
      select status, registrations::int
      from app.admin_beta_counts(${query.search}, ${filterValues(query)})`);
    const cities = await tx.execute<{ city: string }>(
      sql`select city from app.admin_beta_cities()`,
    );
    const counts = Object.fromEntries(betaStatuses.map((key) => [key, 0])) as Record<
      BetaStatus,
      number
    >;
    for (const row of found) counts[row.status] = row.registrations;
    return {
      rows: rows.map(toRegistration),
      counts: { ...counts, all: Object.values(counts).reduce((sum, value) => sum + value, 0) },
      cities: cities.map(({ city }) => city),
      canChange: level === "super",
    };
  });
}

/** How many registrations nobody has looked after yet, for the menu and the Overview. */
export function countNewRegistrations(session: AdminSession): Promise<number> {
  return withAdmin(session, async ({ tx }) => {
    const [row] = await tx.execute<{ registrations: number }>(sql`
      select registrations::int from app.admin_beta_counts('', '', null, null, null, null)
      where status = 'new'`);
    return row?.registrations ?? 0;
  });
}

/** The most rows one file holds (the database stops there too). */
export const maxBetaExport = 5_000;

/** Every match, for a file. The database lets only super admins, and logs it. */
export async function readBetaExport(
  tx: Parameters<Parameters<typeof withAdmin>[1]>[0]["tx"],
  query: BetaListQuery,
): Promise<BetaRegistration[]> {
  const status = query.tab === "all" ? null : query.tab;
  const rows = await tx.execute<RawRegistration>(sql`
    select ${columns} from app.admin_export_beta_registrations(${query.search}, ${status},
      ${filterValues(query)})`);
  return rows.map(toRegistration);
}
