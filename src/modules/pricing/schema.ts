import {
  bigint,
  boolean,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { businesses, users } from "@/modules/accounts/schema";

// Mirrors db/migrations/0003_create_business.sql, 0012_price_lists.sql and
// 0014_trade_access.sql.

export const priceLists = pgTable(
  "price_lists",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => businesses.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    label: text("label").notNull(),
    isRetail: boolean("is_retail").notNull().default(false),
    showRetailStrike: boolean("show_retail_strike").notNull().default(false),
    /** Percentage off Retail in basis points (2,000 = 20 %), or null for entered prices only. */
    percentOffBp: integer("percent_off_bp"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique().on(table.businessId, table.id)],
);

export const prices = pgTable(
  "prices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => businesses.id, { onDelete: "cascade" }),
    priceListId: uuid("price_list_id").notNull(),
    variantId: uuid("variant_id").notNull(),
    price: bigint("price", { mode: "number" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // The migration's composite foreign keys keep the list and the variant in the
    // row's own business; they are not repeated here, so pricing never imports the
    // catalog schema (docs/rules/modules.md).
    unique().on(table.priceListId, table.variantId),
    index("prices_business_variant_idx").on(table.businessId, table.variantId),
  ],
);

export const tradeAccessStatuses = ["requested", "approved", "declined", "revoked"] as const;
export type TradeAccessStatus = (typeof tradeAccessStatuses)[number];

/**
 * One record per seller (businessId) and buyer business. Only the seller's owners
 * read and update it; buyers reach their own record through definer functions.
 * The app role cannot read requested_by or decided_by: always select named columns.
 */
export const tradeAccess = pgTable(
  "trade_access",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => businesses.id, { onDelete: "cascade" }),
    buyerBusinessId: uuid("buyer_business_id")
      .notNull()
      .references(() => businesses.id, { onDelete: "cascade" }),
    /** Set exactly while approved; the composite foreign key lives in the migration. */
    priceListId: uuid("price_list_id"),
    status: text("status", { enum: tradeAccessStatuses }).notNull().default("requested"),
    message: text("message"),
    requestedBy: uuid("requested_by").references(() => users.id, { onDelete: "set null" }),
    requestedAt: timestamp("requested_at", { withTimezone: true }).notNull().defaultNow(),
    decidedBy: uuid("decided_by").references(() => users.id, { onDelete: "set null" }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique().on(table.businessId, table.buyerBusinessId),
    index("trade_access_buyer_idx").on(table.buyerBusinessId),
  ],
);
