import { pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { businesses } from "@/modules/accounts/schema";

// Mirrors db/migrations/0009_storefront_read_path.sql and 0017_orders.sql, the source of truth for the
// checks and row-level security. No personal data (docs/rules/money.md).

export const analyticsEventKinds = [
  "visit",
  "product_view",
  "add_to_cart",
  "checkout_started",
  "order_submitted",
  "order_confirmed",
] as const;
export type AnalyticsEventKind = (typeof analyticsEventKinds)[number];

export const analyticsEvents = pgTable("analytics_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  businessId: uuid("business_id")
    .notNull()
    .references(() => businesses.id, { onDelete: "cascade" }),
  sessionId: uuid("session_id").notNull(),
  kind: text("kind").$type<AnalyticsEventKind>().notNull(),
  productId: uuid("product_id"),
  occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
});
