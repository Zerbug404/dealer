import { execFileSync } from "node:child_process";
import postgres from "postgres";

/**
 * Resets the test database, applies migrations and lets `dealer_app` log in with a
 * test password. Refuses to run against anything but a local `*_test` database.
 */
function localTestDatabase(variable: string): URL {
  const url = new URL(process.env[variable] ?? "");
  const database = url.pathname.slice(1);
  if (!["localhost", "127.0.0.1"].includes(url.hostname) || !/^[a-z0-9_]+_test$/.test(database)) {
    throw new Error(
      `${variable} must point at a local *_test database, not ${url.host}/${database}`,
    );
  }
  return url;
}

export default async function setup() {
  const adminUrl = localTestDatabase("DATABASE_ADMIN_URL");
  const appUrl = localTestDatabase("DATABASE_URL");
  const database = adminUrl.pathname.slice(1);
  if (appUrl.pathname !== adminUrl.pathname || appUrl.port !== adminUrl.port) {
    throw new Error("DATABASE_URL and DATABASE_ADMIN_URL must use the same test database");
  }

  const maintenance = new URL(adminUrl);
  maintenance.pathname = "/postgres";
  const sql = postgres(maintenance.toString(), { max: 1, onnotice: () => {} });
  await sql.unsafe(`drop database if exists ${database} with (force)`);
  await sql.unsafe(`create database ${database}`);
  await sql.end();

  // Recreate the Supabase data API roles, their default grants and a stand-in for
  // auth.users, so the migrations run as they would on Supabase.
  const fresh = postgres(adminUrl.toString(), { max: 1, onnotice: () => {} });
  await fresh.unsafe(`
    do $$ begin
      if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
      if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
      if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
    end $$;
    grant usage on schema public to anon, authenticated, service_role;
    -- Minimal stand-in for Supabase Auth's users table.
    create schema if not exists auth;
    create table if not exists auth.users (
      id uuid primary key,
      email text,
      raw_user_meta_data jsonb not null default '{}'::jsonb
    );
    -- And of its authenticator factors.
    create table if not exists auth.mfa_factors (
      id uuid primary key default gen_random_uuid(),
      user_id uuid not null references auth.users (id) on delete cascade,
      status text not null
    );
    create table if not exists auth.sessions (
      id uuid primary key default gen_random_uuid(),
      user_id uuid not null references auth.users (id) on delete cascade,
      aal text,
      factor_id uuid
    );
    -- And of the sign-in providers a person used.
    create table if not exists auth.identities (
      user_id uuid not null references auth.users (id) on delete cascade,
      provider text not null,
      identity_data jsonb not null
    );
    -- Supabase's auth.uid(): the user id from the request's token.
    create or replace function auth.uid() returns uuid language sql stable as
      $fn$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $fn$;
    -- Minimal stand-in for Supabase Storage, so the storage policies are tested.
    create schema if not exists storage;
    grant usage on schema storage to anon, authenticated;
    create table if not exists storage.buckets (
      id text primary key,
      name text not null,
      public boolean default false,
      file_size_limit bigint,
      allowed_mime_types text[]
    );
    create table if not exists storage.objects (
      id uuid primary key default gen_random_uuid(),
      bucket_id text references storage.buckets (id),
      name text not null,
      owner uuid default auth.uid(),
      unique (bucket_id, name)
    );
    alter table storage.objects enable row level security;
    grant select, insert, update, delete on storage.objects to anon, authenticated;
    create or replace function storage.foldername(name text) returns text[] language sql immutable as
      $fn$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $fn$;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  `);
  await fresh.end();

  execFileSync("node", ["scripts/migrate.mjs"], {
    env: { ...process.env, DATABASE_ADMIN_URL: adminUrl.toString() },
    stdio: "inherit",
  });

  const admin = postgres(adminUrl.toString(), { max: 1, onnotice: () => {} });
  await admin.unsafe(`alter role dealer_app login password 'dealer_app'`);
  await admin.end();
}
