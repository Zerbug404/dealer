import { bigint, char, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";

// Mirrors db/migrations/0001_tenancy_foundation.sql. The SQL file is the source of
// truth for constraints and row-level security; this file gives queries their types.

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
};

export const users = pgTable("users", {
  id: uuid("id").primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name").notNull().default(""),
  avatarUrl: text("avatar_url"),
  ...timestamps,
});

export const businessTypes = [
  "importer",
  "wholesaler",
  "distributor",
  "manufacturer",
  "retailer",
  "other",
] as const;
export type BusinessType = (typeof businessTypes)[number];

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
  nextOrderNo: bigint("next_order_no", { mode: "bigint" }).notNull().default(1n),
  nextBillNo: bigint("next_bill_no", { mode: "bigint" }).notNull().default(1n),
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
