import { boolean, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { businesses } from "@/modules/accounts/schema";

// Mirrors db/migrations/0003_create_business.sql. M0 has only the Retail list.

export const priceLists = pgTable("price_lists", {
  id: uuid("id").primaryKey().defaultRandom(),
  businessId: uuid("business_id")
    .notNull()
    .references(() => businesses.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  label: text("label").notNull(),
  isRetail: boolean("is_retail").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
