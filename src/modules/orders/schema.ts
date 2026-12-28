import {
  bigint,
  boolean,
  char,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { businesses, users } from "@/modules/accounts/schema";
import type { OrderStatus } from "./rules";

// Mirrors db/migrations/0017_orders.sql, the source of truth for checks, triggers and
// row-level security. Orders are created only by app.submit_order. The composite
// foreign keys to product variants live only in SQL, so orders never imports the
// catalog schema (docs/rules/modules.md).

export { orderStatuses, type OrderStatus } from "./rules";

export const deliveryMethods = ["pickup", "delivery"] as const;
export type DeliveryMethod = (typeof deliveryMethods)[number];

export const orderActivityKinds = [
  "created",
  "edited",
  "discount",
  "note",
  "confirmed",
  "declined",
  "completed",
  "cancelled",
  "shared",
  // Written by the database for bills and payments (migration 0019).
  "bill",
  "payment",
  "payment_voided",
  // Written by app.delete_guest_order_details (migration 0022).
  "customer_deleted",
  // Written by app.replace_order_link (migration 0029).
  "link_replaced",
] as const;
export type OrderActivityKind = (typeof orderActivityKinds)[number];

export const orders = pgTable(
  "orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => businesses.id, { onDelete: "cascade" }),
    buyerBusinessId: uuid("buyer_business_id").references(() => businesses.id, {
      onDelete: "set null",
    }),
    buyerUserId: uuid("buyer_user_id").references(() => users.id, { onDelete: "set null" }),
    number: bigint("number", { mode: "number" }).notNull(),
    numberPrefix: text("number_prefix").notNull(),
    token: text("token").notNull().unique(),
    status: text("status").$type<OrderStatus>().notNull().default("pending"),
    source: text("source").$type<"guest" | "business">().notNull(),
    customerName: text("customer_name").notNull(),
    customerPhone: text("customer_phone").notNull(),
    shopName: text("shop_name"),
    deliveryMethod: text("delivery_method").$type<DeliveryMethod>().notNull(),
    deliveryAddress: text("delivery_address"),
    note: text("note"),
    storeName: text("store_name").notNull(),
    priceListName: text("price_list_name").notNull(),
    priceListLabel: text("price_list_label").notNull(),
    trade: boolean("trade").notNull().default(false),
    subtotal: bigint("subtotal", { mode: "number" }).notNull(),
    deliveryFee: bigint("delivery_fee", { mode: "number" }).notNull().default(0),
    discount: bigint("discount", { mode: "number" }).notNull().default(0),
    total: bigint("total", { mode: "number" }).notNull(),
    currency: char("currency", { length: 3 }).notNull(),
    declineReason: text("decline_reason"),
    cancelReason: text("cancel_reason"),
    sessionId: uuid("session_id").notNull(),
    // submission_id (migration 0028) is left out: the app role may not read it.
    submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull().defaultNow(),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    declinedAt: timestamp("declined_at", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique().on(table.businessId, table.number),
    unique().on(table.businessId, table.id),
    index("orders_inbox_idx").on(table.businessId, table.status, table.submittedAt),
  ],
);

export const orderItems = pgTable(
  "order_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => businesses.id, { onDelete: "cascade" }),
    orderId: uuid("order_id").notNull(),
    variantId: uuid("variant_id"),
    productName: text("product_name").notNull(),
    variantLabel: text("variant_label").notNull().default(""),
    sku: text("sku").notNull(),
    unitPrice: bigint("unit_price", { mode: "number" }).notNull(),
    quantity: integer("quantity").notNull(),
    lineTotal: bigint("line_total", { mode: "number" }).notNull(),
    /** Copied from the product; null for orders from before units were kept. */
    unit: text("unit"),
    position: integer("position").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("order_items_order_idx").on(table.businessId, table.orderId, table.position)],
);

export const orderActivity = pgTable(
  "order_activity",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => businesses.id, { onDelete: "cascade" }),
    orderId: uuid("order_id").notNull(),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    kind: text("kind").$type<OrderActivityKind>().notNull(),
    details: jsonb("details").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("order_activity_order_idx").on(table.businessId, table.orderId, table.createdAt),
  ],
);
