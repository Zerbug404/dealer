import {
  bigint,
  boolean,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { businesses, users } from "@/modules/accounts/schema";

// Mirrors db/migrations/0007_catalog.sql, which is the source of truth for
// constraints, the composite foreign keys and row-level security.

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
};

const businessId = () =>
  uuid("business_id")
    .notNull()
    .references(() => businesses.id, { onDelete: "cascade" });

export const productStatuses = ["active", "hidden"] as const;
export type ProductStatus = (typeof productStatuses)[number];

export const categories = pgTable("categories", {
  id: uuid("id").primaryKey().defaultRandom(),
  businessId: businessId(),
  name: text("name").notNull(),
  slug: text("slug").notNull(),
  imagePath: text("image_path"),
  position: integer("position").notNull().default(0),
  ...timestamps,
});

export const products = pgTable("products", {
  id: uuid("id").primaryKey().defaultRandom(),
  businessId: businessId(),
  categoryId: uuid("category_id"),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  brand: text("brand").notNull().default(""),
  tag: text("tag").notNull().default(""),
  unit: text("unit").notNull().default("piece"),
  packSize: integer("pack_size").notNull().default(1),
  minOrderQty: integer("min_order_qty").notNull().default(1),
  optionNames: text("option_names").array().notNull().default([]),
  images: text("images").array().notNull().default([]),
  status: text("status").$type<ProductStatus>().notNull().default("active"),
  featured: boolean("featured").notNull().default(false),
  ...timestamps,
});

export const productVariants = pgTable("product_variants", {
  id: uuid("id").primaryKey().defaultRandom(),
  businessId: businessId(),
  productId: uuid("product_id").notNull(),
  sku: text("sku").notNull(),
  barcode: text("barcode").notNull().default(""),
  options: jsonb("options").$type<Record<string, string>>().notNull().default({}),
  // Integer cents; safe as a JavaScript number up to the column's check of 10^11.
  retailPrice: bigint("retail_price", { mode: "number" }).notNull(),
  stockQty: integer("stock_qty"),
  lowStockLevel: integer("low_stock_level"),
  position: integer("position").notNull().default(0),
  ...timestamps,
});

export const importModes = ["upsert", "update_only"] as const;
export type ImportMode = (typeof importModes)[number];

export const importJobs = pgTable("import_jobs", {
  id: uuid("id").primaryKey().defaultRandom(),
  businessId: businessId(),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  fileName: text("file_name").notNull(),
  mapping: jsonb("mapping").$type<Record<string, string>>().notNull(),
  mode: text("mode").$type<ImportMode>().notNull(),
  status: text("status").$type<"running" | "done" | "failed">().notNull().default("running"),
  totalRows: integer("total_rows").notNull().default(0),
  createdCount: integer("created_count").notNull().default(0),
  updatedCount: integer("updated_count").notNull().default(0),
  unchangedCount: integer("unchanged_count").notNull().default(0),
  skippedCount: integer("skipped_count").notNull().default(0),
  failedCount: integer("failed_count").notNull().default(0),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  ...timestamps,
});
