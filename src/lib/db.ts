import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as accounts from "@/modules/accounts/schema";
import * as analytics from "@/modules/analytics/schema";
import * as billing from "@/modules/billing/schema";
import * as catalog from "@/modules/catalog/schema";
import * as orders from "@/modules/orders/schema";
import * as pricing from "@/modules/pricing/schema";
import { databaseTls } from "./database-tls";
import { assertIsolated } from "./supabase-projects.mjs";

const schema = { ...accounts, ...analytics, ...billing, ...catalog, ...orders, ...pricing };
export type Database = PostgresJsDatabase<typeof schema>;
export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

let database: Database | undefined;

/**
 * The app's connection, as the `dealer_app` role (no BYPASSRLS). Do not use it
 * directly: go through `withBusiness()` or another helper in `src/lib/tenancy.ts`.
 */
export function appDatabase(): Database {
  if (!database) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    assertIsolated();
    database = drizzle(postgres(url, { prepare: false, ssl: databaseTls(url) }), { schema });
  }
  return database;
}
