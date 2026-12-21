"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { toBannerWebp, UnreadableImageError } from "@/lib/images";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { NotFoundError } from "@/lib/tenancy";
import {
  addStoreBanner,
  getStorefrontSettings,
  listMyBusinesses,
  removeStoreBanner,
  TooManyBannersError,
} from "./businesses";
import { maxStoreBanners, type StoreBanners } from "./settings";

// Store banner files (M2 ticket 7). Owners only. Order, descriptions and on/off are
// saved with the rest of the Storefront page (saveStorefrontSettingsAction).

export type BannersResult = { ok: true; banners: StoreBanners } | { ok: false; error: string };

const bucket = "store-banners";
// Owners pick images up to 5 MB; the browser optimises them (at most 2,400 px)
// before upload. Vercel refuses request bodies over 4.5 MB, so the server takes up
// to 3 MB of optimised image. What is stored is the server's WebP re-encode, which
// the bucket caps at 2 MB.
const maxBannerUploadBytes = 3 * 1024 * 1024;
const maxStoredBannerBytes = 2 * 1024 * 1024;
const ownerOnly = { ok: false as const, error: "Only an owner can change the storefront." };

function logFailure(where: string, error: unknown) {
  const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
  console.error(where, {
    name: error instanceof Error ? error.name : typeof error,
    code: (cause as { code?: string } | undefined)?.code,
  });
}

/** The active business at `slug` if the person owns it. */
async function ownedBusiness(slug: unknown) {
  const user = await requireUser(`/w/${encodeURIComponent(String(slug))}/storefront`);
  const parsed = z.string().min(1).max(60).safeParse(slug);
  if (!parsed.success) return null;
  const business = (await listMyBusinesses(user.id)).find(
    (item) => item.slug === parsed.data && item.status === "active" && item.role === "owner",
  );
  return business ? { user, business } : null;
}

async function removeFile(path: string) {
  try {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.storage.from(bucket).remove([path]);
    if (error) throw error;
  } catch (error) {
    logFailure("removing a store banner failed", error);
  }
}

// Files no slide points to (a failed delete, or a crash between upload and save)
// count against the bucket's 6-file limit per business, so each upload first
// removes them. Files under 10 minutes old are left alone: another upload may be
// about to record them.
const orphanAgeMs = 10 * 60 * 1000;

async function removeOrphanFiles(businessId: string, stored: StoreBanners) {
  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.storage.from(bucket).list(businessId, { limit: 100 });
    if (error) throw error;
    const kept = new Set(stored.slides.map((slide) => slide.path));
    const cutoff = Date.now() - orphanAgeMs;
    const orphans = (data ?? [])
      .map((file) => ({
        path: `${businessId}/${file.name}`,
        created: Date.parse(file.created_at ?? ""),
      }))
      .filter(
        (file) => !kept.has(file.path) && Number.isFinite(file.created) && file.created < cutoff,
      )
      .map((file) => file.path);
    if (orphans.length > 0) {
      const removed = await supabase.storage.from(bucket).remove(orphans);
      if (removed.error) throw removed.error;
    }
  } catch (error) {
    logFailure("removing unused store banners failed", error);
  }
}

function revalidate(slug: string) {
  revalidatePath(`/w/${slug}/storefront`);
  revalidatePath(`/s/${slug}`, "layout");
}

/** Adds a banner as the last slide. The server converts it to a WebP at most 2,400 px wide. */
export async function uploadStoreBannerAction(
  slug: string,
  formData: FormData,
): Promise<BannersResult> {
  const found = await ownedBusiness(slug);
  if (!found) return ownerOnly;
  const file = formData.get("banner");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "Choose an image." };
  if (file.size > maxBannerUploadBytes) {
    return { ok: false, error: "This image is too large. Try another." };
  }
  const { user, business } = found;
  // Checked again under lock when the slide is recorded; this only saves the work.
  const stored = (await getStorefrontSettings(business.id, user.id)).settings.banners;
  if (stored.slides.length >= maxStoreBanners) {
    return { ok: false, error: `A store can have up to ${maxStoreBanners} banners.` };
  }
  let webp: Buffer;
  try {
    webp = await toBannerWebp(new Uint8Array(await file.arrayBuffer()));
  } catch (error) {
    if (!(error instanceof UnreadableImageError)) logFailure("banner conversion failed", error);
    return { ok: false, error: "This image could not be read. Use a PNG, JPG or WebP image." };
  }
  if (webp.length > maxStoredBannerBytes) {
    return { ok: false, error: "This image is too large. Try another." };
  }

  await removeOrphanFiles(business.id, stored);
  const path = `${business.id}/${randomUUID()}.webp`;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.storage.from(bucket).upload(path, webp, {
    contentType: "image/webp",
    cacheControl: "86400",
    upsert: false,
  });
  if (error) {
    logFailure("store banner upload failed", error);
    return { ok: false, error: "The banner was not uploaded. Try again." };
  }
  try {
    const banners = await addStoreBanner(business.id, user.id, path);
    revalidate(business.slug);
    return { ok: true, banners };
  } catch (failure) {
    await removeFile(path);
    if (failure instanceof TooManyBannersError) return { ok: false, error: failure.message };
    if (failure instanceof NotFoundError) return ownerOnly;
    logFailure("addStoreBanner failed", failure);
    return { ok: false, error: "The banner was not added. Try again." };
  }
}

/** Removes one banner and deletes its file. */
export async function removeStoreBannerAction(slug: string, path: string): Promise<BannersResult> {
  const found = await ownedBusiness(slug);
  if (!found) return ownerOnly;
  if (typeof path !== "string" || path.length > 200) {
    return { ok: false, error: "This banner was not found. Reload the page." };
  }
  try {
    const banners = await removeStoreBanner(found.business.id, found.user.id, path);
    await removeFile(path);
    revalidate(found.business.slug);
    return { ok: true, banners };
  } catch (error) {
    if (error instanceof NotFoundError) {
      return { ok: false, error: "This banner was not found. Reload the page." };
    }
    logFailure("removeStoreBanner failed", error);
    return { ok: false, error: "The banner was not removed. Try again." };
  }
}
