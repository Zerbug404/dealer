import { randomBytes, randomUUID } from "node:crypto";
import type { BrowserContext } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { inviteSeller } from "./catalog";

/**
 * Test users on the local Supabase stack. A user is created with the admin API and
 * signed in with a password, and the session cookies Supabase would set after Google
 * sign-in are added to the browser. The app itself has no test-only sign-in.
 */

function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. See e2e/README.md.`);
  return value;
}

function localSupabase() {
  const url = env("NEXT_PUBLIC_SUPABASE_URL");
  const host = new URL(url).hostname;
  // The admin key below can create users: refuse anything but the local stack.
  if (!["127.0.0.1", "localhost"].includes(host)) {
    throw new Error(`End-to-end tests only run against local Supabase, not ${host}`);
  }
  return { url, publishableKey: env("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY") };
}

export type TestUser = { id: string; email: string; password: string; name: string };

/** Creates a confirmed user with a unique email, invited to set up a store. */
export async function createUser(name: string): Promise<TestUser> {
  const { url } = localSupabase();
  const admin = createClient(url, env("E2E_SUPABASE_SECRET_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const email = `e2e-${randomUUID()}@example.test`;
  const password = randomBytes(18).toString("base64url");
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: name },
  });
  if (error || !data.user) throw new Error(`Could not create test user: ${error?.message}`);
  await inviteSeller({ id: data.user.id, email });
  return { id: data.user.id, email, password, name };
}

/** A Supabase session kept in cookies, as the app keeps it, with its client. */
export async function cookieSession(user: TestUser) {
  const { url, publishableKey } = localSupabase();
  const jar = new Map<string, string>();
  const supabase = createServerClient(url, publishableKey, {
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (cookies) => {
        for (const { name, value } of cookies) {
          if (value) jar.set(name, value);
          else jar.delete(name);
        }
      },
    },
  });
  const { error } = await supabase.auth.signInWithPassword({
    email: user.email,
    password: user.password,
  });
  if (error) throw new Error(`Could not sign in test user: ${error.message}`);
  /** Puts the session as it is now into a browser. */
  const addTo = async (context: BrowserContext, baseURL: string) => {
    // The client writes its cookies after the auth event, which runs after the call returns.
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (jar.size === 0) throw new Error("Sign-in set no session cookies");
    await context.clearCookies();
    await context.addCookies(
      [...jar].map(([name, value]) => ({ name, value, url: baseURL, sameSite: "Lax" as const })),
    );
  };
  return { supabase, addTo };
}

/** Signs the user in and puts the session cookies into the browser context. */
export async function signIn(context: BrowserContext, user: TestUser, baseURL: string) {
  await (await cookieSession(user)).addTo(context, baseURL);
}

/** A direct Supabase session for the user, as someone with their sign-in would have. */
export async function directSession(user: TestUser) {
  const { url, publishableKey } = localSupabase();
  const supabase = createClient(url, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await supabase.auth.signInWithPassword({
    email: user.email,
    password: user.password,
  });
  if (error) throw new Error(`Could not sign in test user: ${error.message}`);
  return supabase;
}
