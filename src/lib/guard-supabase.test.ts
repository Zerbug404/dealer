import { afterEach, expect, test } from "vitest";
import { needsApproval } from "../../.claude/hooks/guard-supabase.mjs";
import { supabaseProjects } from "./supabase-projects.mjs";

const live = supabaseProjects.production;
const development = "abcdefghijklmnopqrst";
const configured = supabaseProjects.development;
const sql = (project_id: string, query: string) =>
  needsApproval("mcp__Supabase__execute_sql", { project_id, query });

afterEach(() => {
  supabaseProjects.development = configured;
});

test("reading needs no approval", () => {
  expect(needsApproval("mcp__Supabase__list_tables", { project_id: live })).toBeNull();
  expect(sql(live, "select name, created_at from migrations.applied")).toBeNull();
  expect(
    sql(
      live,
      "select status, count(*), max(created_at) from orders where status in ('pending') and exists (select 1 from bills) group by status",
    ),
  ).toBeNull();
});

test.each([
  "delete from orders",
  "with gone as (delete from orders returning 1) select * from gone",
  "select 1; drop table orders",
  "select app.admin_set_business_status('x', 'suspended', 'y')",
  "select * into copy_of_orders from orders",
  "select public.archive_orders()",
  "select archive_orders ()",
  'select "archive_orders"()',
  "select public.count(1)",
  "select public . count(1)",
  "select archive_orders/**/()",
  "select archive_orders -- note\n ()",
])("changing production needs approval: %s", (query) => {
  expect(sql(live, query)).toContain("PRODUCTION");
});

test("migrations and infrastructure changes need approval under either connector name", () => {
  expect(needsApproval("mcp__supabase__apply_migration", { project_id: live })).toContain(
    "PRODUCTION",
  );
  expect(needsApproval("mcp__Supabase__pause_project", { project_id: development })).not.toBeNull();
  expect(needsApproval("mcp__Supabase__create_project", { name: "x" })).not.toBeNull();
});

test("only SQL on the development project skips approval", () => {
  expect(sql(development, "drop table orders")).not.toBeNull();
  supabaseProjects.development = development;
  expect(sql(development, "drop table orders")).toBeNull();
  expect(needsApproval("mcp__Supabase__apply_migration", { project_id: development })).toBeNull();
  expect(needsApproval("mcp__Supabase__pause_project", { project_id: development })).not.toBeNull();
  expect(sql(live, "drop table orders")).not.toBeNull();
});
