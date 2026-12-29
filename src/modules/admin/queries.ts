import { sql } from "drizzle-orm";
import {
  NotFoundError,
  withAdmin,
  withUser,
  type AdminLevel,
  type AdminSession,
} from "@/lib/tenancy";
import type { Transaction } from "@/lib/db";
import type { StoreState } from "@/modules/accounts/schema";
import { cleanOrderText } from "@/modules/orders/rules";
import type { AccessChange, AuditAction, BusinessStatus } from "./rules";

// Everything platform admins read, through the app.admin_* functions only
// (decision 0013). None of them returns prices, orders or customers.

export const adminPageSize = 25;

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const offset = (page: number) =>
  (Math.min(Math.max(Math.trunc(page) || 1, 1), 10_000) - 1) * adminPageSize;

const date = (value: string | Date | null) => (value ? new Date(value) : null);

/** Whether the person is a platform admin. The admin pages ask this before the code. */
export function isPlatformAdmin(userId: string): Promise<boolean> {
  return withUser(userId, async ({ tx }) => {
    const [row] = await tx.execute<{ admin: boolean }>(
      sql`select app.is_platform_admin() as admin`,
    );
    return row?.admin === true;
  });
}

/** What this admin may do. Throws NotFoundError when the database refuses the session. */
export function getAdminLevel(session: AdminSession): Promise<AdminLevel> {
  return withAdmin(session, async ({ level }) => level);
}

export type AdminBusinessRow = {
  id: string;
  slug: string;
  name: string;
  status: BusinessStatus;
  createdAt: Date;
  ownerName: string | null;
  ownerEmail: string | null;
  products: number;
  recentOrders: number;
  storeState: StoreState;
  /** When the owner last asked DEALER to open the store. */
  storeRequestedAt: Date | null;
};

type RawBusiness = Omit<AdminBusinessRow, "createdAt" | "storeRequestedAt"> & {
  createdAt: string | Date;
  storeRequestedAt: string | Date | null;
};

const businessColumns = sql`id, slug, name, status, created_at as "createdAt",
  owner_name as "ownerName", owner_email as "ownerEmail", products::int,
  recent_orders::int as "recentOrders", store_state as "storeState",
  store_requested_at as "storeRequestedAt"`;

const toBusiness = (row: RawBusiness): AdminBusinessRow => ({
  ...row,
  createdAt: new Date(row.createdAt),
  storeRequestedAt: date(row.storeRequestedAt),
});

/**
 * One page of businesses with the number in each status for the search. Newest first, except
 * that stores waiting for approval start with the longest wait.
 */
export function listBusinesses(
  session: AdminSession,
  {
    search = "",
    status = null,
    page = 1,
  }: { search?: string; status?: BusinessStatus | "waiting" | null; page?: number },
) {
  const text = cleanOrderText(search).slice(0, 200);
  return withAdmin(session, async ({ tx }) => {
    const rows = await tx.execute<RawBusiness>(sql`
      select ${businessColumns}
      from app.admin_businesses(${text}, ${status}, ${adminPageSize}, ${offset(page)})`);
    const [counts] = await tx.execute<{ active: number; suspended: number; waiting: number }>(
      sql`select active::int, suspended::int, waiting::int from app.admin_business_counts(${text})`,
    );
    return {
      rows: rows.map(toBusiness),
      counts: {
        active: counts?.active ?? 0,
        suspended: counts?.suspended ?? 0,
        waiting: counts?.waiting ?? 0,
      },
    };
  });
}

/** How many stores wait for an answer, for the menu. */
export function countWaitingStores(session: AdminSession): Promise<number> {
  return withAdmin(session, async ({ tx }) => {
    const [row] = await tx.execute<{ waiting: number }>(
      sql`select waiting::int from app.admin_business_counts('')`,
    );
    return row?.waiting ?? 0;
  });
}

/** How many waiting stores and open stores the Overview lists before "View all". */
export const overviewRows = 5;

/**
 * What the Overview shows: the stores that wait longest, the newest open stores and how
 * many invitations nobody has used yet.
 */
export function getAdminOverview(session: AdminSession) {
  return withAdmin(session, ({ tx }) => readAdminOverview(tx));
}

/** The reading itself. Pages call `getAdminOverview`, which checks the person first. */
export async function readAdminOverview(tx: Pick<Transaction, "execute">) {
  const waiting = await tx.execute<RawBusiness & { total: number }>(sql`
      select ${businessColumns}, total::int
      from app.admin_businesses('', 'waiting', ${overviewRows}, 0)`);
  // The functions give at most 100 rows a call and know no "open" filter, so this walks
  // through their pages inside one statement. With thousands of businesses, add a count
  // and a filter to the database functions instead.
  const open = await tx.execute<RawBusiness & { total: number }>(sql`
      select ${businessColumns}, (count(*) over ())::int as total
      from generate_series(
        0, (select active::int from app.admin_business_counts('')), 100) as start,
        lateral app.admin_businesses('', 'active', 100, start)
      where store_state = 'open'
      order by created_at desc, id
      limit ${overviewRows}`);
  const [invitations] = await tx.execute<{ unused: number }>(sql`
      select count(*)::int as unused
      from generate_series(
        0,
        (select coalesce(max(total), 0)::int from app.admin_seller_invitations(1, 0)),
        100) as start,
        lateral app.admin_seller_invitations(100, start)
      where used_at is null and withdrawn_at is null`);
  return {
    waiting: { rows: waiting.map(toBusiness), total: waiting[0]?.total ?? 0 },
    open: { rows: open.map(toBusiness), total: open[0]?.total ?? 0 },
    unusedInvitations: invitations?.unused ?? 0,
  };
}

/** One business with its members. Throws NotFoundError when there is none. */
export function getBusinessForAdmin(session: AdminSession, businessId: string) {
  return withAdmin(session, async ({ tx, level }) => {
    if (!uuidPattern.test(businessId)) throw new NotFoundError();
    const [row] = await tx.execute<{
      id: string;
      slug: string;
      name: string;
      businessType: string;
      city: string;
      status: BusinessStatus;
      createdAt: string | Date;
      products: number;
      orders: number;
      bills: number;
      lastOrderAt: string | Date | null;
      whatsapp: string;
      storeState: StoreState;
      storeRequestedAt: string | Date | null;
      storeDecidedAt: string | Date | null;
      storeMessage: string | null;
    }>(sql`
      select id, slug, name, business_type as "businessType", city, status,
        created_at as "createdAt", products::int, orders::int, bills::int,
        last_order_at as "lastOrderAt", whatsapp, store_state as "storeState",
        store_requested_at as "storeRequestedAt", store_decided_at as "storeDecidedAt",
        store_message as "storeMessage"
      from app.admin_business(${businessId})`);
    if (!row) throw new NotFoundError();
    const members = await tx.execute<{
      userId: string;
      name: string;
      email: string;
      role: "owner" | "staff";
    }>(sql`
      select user_id as "userId", name, email, role from app.admin_business_members(${businessId})`);
    return {
      ...row,
      createdAt: new Date(row.createdAt),
      lastOrderAt: date(row.lastOrderAt),
      storeRequestedAt: date(row.storeRequestedAt),
      storeDecidedAt: date(row.storeDecidedAt),
      members: [...members],
      canDecide: level === "super",
    };
  });
}

export type AuditRow = {
  id: string;
  occurredAt: Date;
  actorName: string;
  actorEmail: string;
  businessId: string;
  businessName: string;
  action: AuditAction;
  reason: string;
};

/** One page of the audit log, newest first, for one business or all of them. */
export function listAuditLog(
  session: AdminSession,
  { businessId = null, page = 1 }: { businessId?: string | null; page?: number } = {},
) {
  return withAdmin(session, async ({ tx }) => {
    if (businessId !== null && !uuidPattern.test(businessId)) throw new NotFoundError();
    const rows = await tx.execute<
      Omit<AuditRow, "occurredAt"> & { occurredAt: string | Date; total: number }
    >(sql`
      select id, occurred_at as "occurredAt", actor_name as "actorName",
        actor_email as "actorEmail", business_id as "businessId",
        business_name as "businessName", action, reason, total::int
      from app.admin_audit_log(${businessId}, ${adminPageSize}, ${offset(page)})`);
    return {
      rows: rows.map((row): AuditRow => ({
        id: row.id,
        occurredAt: new Date(row.occurredAt),
        actorName: row.actorName,
        actorEmail: row.actorEmail,
        businessId: row.businessId,
        businessName: row.businessName,
        action: row.action,
        reason: row.reason,
      })),
      total: rows[0]?.total ?? 0,
    };
  });
}

export type AccessRow = AccessChange & {
  id: string;
  occurredAt: Date;
  subjectName: string;
  subjectEmail: string;
  /** Null when the change was made by hand in the database. */
  actorName: string | null;
  actorEmail: string | null;
  reason: string | null;
};

/** One page of the log of who got or lost admin access, newest first. Super admins only. */
export function listAccessLog(session: AdminSession, { page = 1 }: { page?: number } = {}) {
  return withAdmin(session, async ({ tx, level }) => {
    if (level !== "super") throw new NotFoundError();
    const rows = await tx.execute<
      Omit<AccessRow, "occurredAt"> & { occurredAt: string | Date; total: number }
    >(sql`
      select id, occurred_at as "occurredAt", subject_name as "subjectName",
        subject_email as "subjectEmail", change, old_level as "oldLevel",
        new_level as "newLevel", is_founder as "isFounder", actor_name as "actorName",
        actor_email as "actorEmail", reason, total::int
      from app.admin_access_log(${adminPageSize}, ${offset(page)})`);
    return {
      rows: rows.map((row): AccessRow => ({
        id: row.id,
        occurredAt: new Date(row.occurredAt),
        subjectName: row.subjectName,
        subjectEmail: row.subjectEmail,
        change: row.change,
        oldLevel: row.oldLevel,
        newLevel: row.newLevel,
        isFounder: row.isFounder,
        actorName: row.actorName,
        actorEmail: row.actorEmail,
        reason: row.reason,
      })),
      total: rows[0]?.total ?? 0,
    };
  });
}

export type InvitationRow = {
  id: string;
  email: string;
  createdAt: Date;
  withdrawnAt: Date | null;
  usedAt: Date | null;
  businessId: string | null;
  businessName: string | null;
};

/** One page of seller invitations: unused ones first, then newest first (decision 0032). */
export function listInvitations(session: AdminSession, { page = 1 }: { page?: number } = {}) {
  return withAdmin(session, async ({ tx, level }) => {
    const rows = await tx.execute<{
      id: string;
      email: string;
      createdAt: string | Date;
      withdrawnAt: string | Date | null;
      usedAt: string | Date | null;
      businessId: string | null;
      businessName: string | null;
      total: number;
    }>(sql`
      select id, email, created_at as "createdAt", withdrawn_at as "withdrawnAt",
        used_at as "usedAt", business_id as "businessId", business_name as "businessName",
        total::int
      from app.admin_seller_invitations(${adminPageSize}, ${offset(page)})`);
    return {
      rows: rows.map(({ total, ...row }): InvitationRow => {
        void total;
        return {
          ...row,
          createdAt: new Date(row.createdAt),
          withdrawnAt: date(row.withdrawnAt),
          usedAt: date(row.usedAt),
        };
      }),
      total: rows[0]?.total ?? 0,
      canInvite: level === "super",
    };
  });
}

export type DemoTemplate = {
  id: string;
  slug: string;
  name: string;
  industry: string;
  available: boolean;
  isPublic: boolean;
  /** Copies people have open. */
  copies: number;
};

export type DemoAccessRow = {
  id: string;
  email: string;
  createdAt: Date;
  expiresAt: Date;
  endedAt: Date | null;
  /** How often the person opened a demo for the first time or started one again. */
  opens: number;
  lastOpenedAt: Date | null;
  copies: number;
};

/** The demos on offer and one page of the people who may use them (decision 0045). */
export function listDemoAccess(session: AdminSession, { page = 1 }: { page?: number } = {}) {
  return withAdmin(session, async ({ tx, level }) => {
    const templates = await tx.execute<DemoTemplate>(sql`
      select id, slug, name, industry, available, is_public as "isPublic", copies::int
      from app.admin_demo_templates()`);
    const rows = await tx.execute<{
      id: string;
      email: string;
      createdAt: string | Date;
      expiresAt: string | Date;
      endedAt: string | Date | null;
      opens: number;
      lastOpenedAt: string | Date | null;
      copies: number;
      total: number;
    }>(sql`
      select id, email, created_at as "createdAt", expires_at as "expiresAt",
        ended_at as "endedAt", opens, last_opened_at as "lastOpenedAt", copies::int, total::int
      from app.admin_demo_access(${adminPageSize}, ${offset(page)})`);
    return {
      templates: templates.map((template) => ({ ...template })),
      people: rows.map((row): DemoAccessRow => ({
        id: row.id,
        email: row.email,
        createdAt: new Date(row.createdAt),
        expiresAt: new Date(row.expiresAt),
        endedAt: date(row.endedAt),
        opens: row.opens,
        lastOpenedAt: date(row.lastOpenedAt),
        copies: row.copies,
      })),
      total: rows[0]?.total ?? 0,
      canManage: level === "super",
    };
  });
}
