import {
  bigint,
  char,
  customType,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import type { DemoKind } from "@/lib/demo";
import type { BusinessType } from "./business-types";

// Mirrors db/migrations/0001_tenancy_foundation.sql. The SQL file is the source of
// truth for constraints and row-level security; this file gives queries their types.

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
};

export const users = pgTable("users", {
  id: uuid("id").primaryKey(),
  email: text("email").unique(),
  name: text("name").notNull().default(""),
  avatarUrl: text("avatar_url"),
  ...timestamps,
});

export { businessTypes, type BusinessType } from "./business-types";

export const storeStates = ["none", "closed", "waiting", "open", "declined"] as const;
export type StoreState = (typeof storeStates)[number];

export const businesses = pgTable("businesses", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  legalName: text("legal_name"),
  businessType: text("business_type").$type<BusinessType>().notNull(),
  city: text("city").notNull().default(""),
  address: text("address"),
  whatsapp: text("whatsapp").notNull().default(""),
  description: text("description"),
  logoPath: text("logo_path"),
  currency: char("currency", { length: 3 }).notNull().default("LKR"),
  timeZone: text("time_zone").notNull().default("Asia/Colombo"),
  status: text("status").$type<"active" | "suspended">().notNull().default("active"),
  // Whether buyers can use the store; "none" only buys (migration 0030). Changed by functions only.
  storeState: text("store_state").$type<StoreState>().notNull().default("closed"),
  // Set for demo businesses (migration 0034): a prepared example, or one person's copy of it.
  demo: text("demo").$type<DemoKind>(),
  storeRequestedAt: timestamp("store_requested_at", { withTimezone: true }),
  storeMessage: text("store_message"),
  nextOrderNo: bigint("next_order_no", { mode: "bigint" }).notNull().default(1n),
  nextBillNo: bigint("next_bill_no", { mode: "bigint" }).notNull().default(1n),
  // Typed and defaulted in settings.ts (migration 0009); storefront settings live under "storefront".
  settings: jsonb("settings").$type<Record<string, unknown>>().notNull().default({}),
  ...timestamps,
});

export const roles = ["owner", "staff"] as const;
export type Role = (typeof roles)[number];

export const memberships = pgTable(
  "memberships",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => businesses.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role").$type<Role>().notNull(),
    ...timestamps,
  },
  (table) => [unique().on(table.businessId, table.userId)],
);

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });

export const invitations = pgTable("invitations", {
  id: uuid("id").primaryKey().defaultRandom(),
  businessId: uuid("business_id")
    .notNull()
    .references(() => businesses.id, { onDelete: "cascade" }),
  role: text("role").$type<Role>().notNull(),
  // The app role cannot read this column; select other columns explicitly.
  tokenHash: bytea("token_hash").notNull().unique(),
  createdBy: uuid("created_by")
    .notNull()
    .references(() => users.id),
  // Set by a trigger: 7 days, or 24 hours for owner links (migration 0006).
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  acceptedBy: uuid("accepted_by").references(() => users.id),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  ...timestamps,
});
