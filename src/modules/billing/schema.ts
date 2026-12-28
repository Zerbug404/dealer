import {
  bigint,
  char,
  date,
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

// Mirrors db/migrations/0019_bills.sql, the source of truth for checks, triggers and
// row-level security. Bills and their lines are written only by app.issue_bill. The
// composite foreign key to orders lives only in SQL, so billing never imports the
// orders schema (docs/rules/modules.md).

export const billLabels = ["bill", "invoice"] as const;
export type BillLabel = (typeof billLabels)[number];

export const paymentStatuses = ["unpaid", "part_paid", "paid"] as const;
export type PaymentStatus = (typeof paymentStatuses)[number];

export const paymentMethods = ["cash", "bank_transfer", "card", "other"] as const;
export type PaymentMethod = (typeof paymentMethods)[number];

/** The seller as the bill shows them, copied at issue. */
export type BillSeller = {
  name: string;
  tradingName?: string;
  address?: string;
  phone?: string;
  vatNumber?: string;
};

/** The buyer as the bill shows them, copied from the order at issue. */
export type BillBuyer = {
  name: string;
  shop?: string;
  /** Absent or empty once the customer's details were deleted (migration 0022). */
  phone?: string;
  address?: string;
};

export const bills = pgTable(
  "bills",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => businesses.id, { onDelete: "restrict" }),
    orderId: uuid("order_id").notNull(),
    orderNumber: bigint("order_number", { mode: "number" }).notNull(),
    orderPrefix: text("order_prefix").notNull(),
    number: bigint("number", { mode: "number" }).notNull(),
    numberPrefix: text("number_prefix").notNull(),
    label: text("label").$type<BillLabel>().notNull(),
    issuedAt: timestamp("issued_at", { withTimezone: true }).notNull().defaultNow(),
    issuedBy: uuid("issued_by").references(() => users.id, { onDelete: "set null" }),
    seller: jsonb("seller").$type<BillSeller>().notNull(),
    buyer: jsonb("buyer").$type<BillBuyer>().notNull(),
    footer: text("footer"),
    currency: char("currency", { length: 3 }).notNull(),
    vatRateBp: integer("vat_rate_bp").notNull().default(0),
    subtotal: bigint("subtotal", { mode: "number" }).notNull(),
    discount: bigint("discount", { mode: "number" }).notNull(),
    deliveryFee: bigint("delivery_fee", { mode: "number" }).notNull(),
    vat: bigint("vat", { mode: "number" }).notNull(),
    total: bigint("total", { mode: "number" }).notNull(),
    paidTotal: bigint("paid_total", { mode: "number" }).notNull().default(0),
    paymentStatus: text("payment_status")
      .$type<PaymentStatus>()
      .notNull()
      .generatedAlwaysAs(
        "case when paid_total >= total then 'paid' when paid_total = 0 then 'unpaid' else 'part_paid' end",
      ),
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique().on(table.businessId, table.number),
    unique().on(table.businessId, table.orderId),
    unique().on(table.businessId, table.id),
    index("bills_list_idx").on(table.businessId, table.paymentStatus, table.issuedAt),
  ],
);

export const billItems = pgTable(
  "bill_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => businesses.id, { onDelete: "restrict" }),
    billId: uuid("bill_id").notNull(),
    position: integer("position").notNull(),
    productName: text("product_name").notNull(),
    variantLabel: text("variant_label").notNull().default(""),
    sku: text("sku").notNull(),
    unitPrice: bigint("unit_price", { mode: "number" }).notNull(),
    quantity: integer("quantity").notNull(),
    lineTotal: bigint("line_total", { mode: "number" }).notNull(),
    /** Copied from the order; null for bills from before units were kept. */
    unit: text("unit"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique().on(table.businessId, table.billId, table.position)],
);

export const payments = pgTable(
  "payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => businesses.id, { onDelete: "restrict" }),
    billId: uuid("bill_id").notNull(),
    amount: bigint("amount", { mode: "number" }).notNull(),
    method: text("method").$type<PaymentMethod>().notNull(),
    paidOn: date("paid_on").notNull(),
    reference: text("reference"),
    recordedBy: uuid("recorded_by").references(() => users.id, { onDelete: "set null" }),
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    voidedBy: uuid("voided_by").references(() => users.id, { onDelete: "set null" }),
    voidReason: text("void_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("payments_bill_idx").on(table.businessId, table.billId, table.createdAt)],
);
