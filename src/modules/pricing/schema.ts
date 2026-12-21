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
import { businesses } from "@/modules/accounts/schema";

// Mirrors db/migrations/0003_create_business.sql and 0012_price_lists.sql.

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
