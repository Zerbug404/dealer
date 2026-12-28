// Reads product photos from Storage as the person who is looking, so its access rules decide
// (migration 0032, decision 0041). Server only.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { logFailure } from "./log-failure";
import { isPhotoPath } from "./photo-path";
import { supabaseEnv } from "./supabase/env";
import { createSupabaseServerClient } from "./supabase/server";

const bucket = "product-images";
const timeoutMs = 10_000;

let everyone: SupabaseClient | undefined;

/** Supabase as nobody in particular. */
function publicClient() {
  if (!everyone) {
    const { url, key } = supabaseEnv();
    everyone = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
  }
  return everyone;
}

/** Storage did not answer, so nothing is known about the photo. */
export class PhotoUnavailableError extends Error {
  constructor() {
    super("Photo storage did not answer");
    this.name = "PhotoUnavailableError";
  }
}

async function read(client: Pick<SupabaseClient, "storage">, path: string) {
  if (!isPhotoPath(path)) return null;
  const { data, error } = await client.storage
    .from(bucket)
    // A new address each time, so no copy kept on the way outlives a change of the rules.
    .download(
      path,
      { cacheNonce: randomUUID() },
      { cache: "no-store", signal: AbortSignal.timeout(timeoutMs) },
    );
  if (data) return new Uint8Array(await data.arrayBuffer());
  const status = Number((error as { status?: unknown }).status);
  if (status >= 400 && status < 500) return readWhilePublic(path);
  logFailure("reading a photo failed", error);
  throw new PhotoUnavailableError();
}

/**
 * Until migration 0032 is applied, the bucket is public and has no rule for everyone. After
 * it, this address answers nobody; the nonce avoids copies kept from before. Remove this once
 * the live database has the migration.
 */
async function readWhilePublic(path: string) {
  const response = await fetch(
    `${supabaseEnv().url.replace(/\/$/, "")}/storage/v1/object/public/${bucket}/${path}?cacheNonce=${randomUUID()}`,
    { cache: "no-store", signal: AbortSignal.timeout(timeoutMs) },
  ).catch(() => null);
  return response?.ok ? new Uint8Array(await response.arrayBuffer()) : null;
}

/** A photo anyone may see, or null. */
export function readPublicPhoto(path: string): Promise<Uint8Array<ArrayBuffer> | null> {
  return read(publicClient(), path);
}

/** A photo the signed-in person may see, or null. */
export async function readOwnPhoto(path: string): Promise<Uint8Array<ArrayBuffer> | null> {
  const client = await createSupabaseServerClient();
  // Only to spare Storage a question: it checks the session itself.
  const { data } = await client.auth.getSession();
  return data.session ? read(client, path) : null;
}
