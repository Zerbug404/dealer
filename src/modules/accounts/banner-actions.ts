"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { demoKind, demoNoFiles, isDemoFile } from "@/lib/demo";
import { toBannerWebp, UnreadableImageError } from "@/lib/images";
import { logFailure } from "@/lib/log-failure";
import { clearResizedCopies, storedFileCacheSeconds } from "@/lib/photo-cache";
import { bannerUrl } from "@/lib/storage";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { NotFoundError } from "@/lib/tenancy";
import {
  addStoreBanner,
  discardWaitingBanners,
  getStorefrontSettings,
  listMyBusinesses,
  removeStoreBanner,
  setStoreBannerPhone,
  TooManyBannersError,
} from "./businesses";
import { bannerFiles, isBannerPath, maxStoreBanners, type StoreBanners } from "./settings";

const bannerPathInput = z.string().min(1).max(200);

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

/** Deletes files, only ever from this business's own folder. */
async function removeFile(businessId: string, ...paths: string[]) {
  const files = paths.filter((path) => path && !isDemoFile(path) && isBannerPath(businessId, path));
  if (files.length === 0) return;
  try {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.storage.from(bucket).remove(files);
    if (error) throw error;
  } catch (error) {
    logFailure("removing a store banner failed", error);
  }
  await clearResizedCopies(files.map(bannerUrl));
}

// Files no slide points to (a failed delete, or a crash between upload and save)
// count against the bucket's 14-file limit per business (migration 0011), so each upload first
// removes them. Files under 10 minutes old are left alone: another upload may be
// about to record them.
const orphanAgeMs = 10 * 60 * 1000;

async function removeOrphanFiles(businessId: string, stored: StoreBanners) {
  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.storage.from(bucket).list(businessId, { limit: 100 });
    if (error) throw error;
    const kept = new Set(bannerFiles(stored));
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
      await clearResizedCopies(orphans.map(bannerUrl));
    }
  } catch (error) {
    logFailure("removing unused store banners failed", error);
  }
}

function revalidate(slug: string) {
  revalidatePath(`/w/${slug}/storefront`);
  revalidatePath(`/s/${slug}`, "layout");
}

/** Reads an uploaded picture and converts it to WebP, or says what is wrong with it. */
async function readBannerFile(
  formData: FormData,
  maxWidth: number,
): Promise<{ ok: true; webp: Buffer } | { ok: false; error: string }> {
  const file = formData.get("banner");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "Choose an image." };
  if (file.size > maxBannerUploadBytes) {
    return { ok: false, error: "This image is too large. Try another." };
  }
  let webp: Buffer;
  try {
    webp = await toBannerWebp(new Uint8Array(await file.arrayBuffer()), maxWidth);
  } catch (error) {
    if (!(error instanceof UnreadableImageError)) logFailure("banner conversion failed", error);
    return { ok: false, error: "This image could not be read. Use a PNG, JPG or WebP image." };
  }
  if (webp.length > maxStoredBannerBytes) {
    return { ok: false, error: "This image is too large. Try another." };
  }
  return { ok: true, webp };
}

/** Stores a converted picture under a new name in the business's folder, or returns null. */
async function storeBannerFile(businessId: string, stored: StoreBanners, webp: Buffer) {
  await removeOrphanFiles(businessId, stored);
  const path = `${businessId}/${randomUUID()}.webp`;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.storage.from(bucket).upload(path, webp, {
    contentType: "image/webp",
    cacheControl: storedFileCacheSeconds,
    upsert: false,
  });
  if (error) {
    logFailure("store banner upload failed", error);
    return null;
  }
  return path;
}

const phoneMaxWidth = 1600;

/** Adds a banner as the last slide. The server converts it to a WebP at most 2,400 px wide. */
export async function uploadStoreBannerAction(
  slug: string,
  formData: FormData,
): Promise<BannersResult> {
  const found = await ownedBusiness(slug);
  if (!found) return ownerOnly;
  const { user, business } = found;
  if (demoKind(business.slug)) return { ok: false, error: demoNoFiles };
  // Checked again under lock when the slide is recorded; this only saves the work.
  const stored = (await getStorefrontSettings(business.id, user.id)).settings.banners;
  if (stored.slides.length >= maxStoreBanners) {
    return { ok: false, error: `A store can have up to ${maxStoreBanners} banners.` };
  }
  const read = await readBannerFile(formData, 2400);
  if (!read.ok) return read;
  const path = await storeBannerFile(business.id, stored, read.webp);
  if (!path) return { ok: false, error: "The banner was not uploaded. Try again." };
  try {
    const banners = await addStoreBanner(business.id, user.id, path);
    revalidate(business.slug);
    return { ok: true, banners };
  } catch (failure) {
    await removeFile(business.id, path);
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
    const { banners, removed } = await removeStoreBanner(found.business.id, found.user.id, path);
    await removeFile(found.business.id, removed.path, removed.phonePath);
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

/** Deletes new banners that were never shown to buyers, and their files. */
export async function discardWaitingBannersAction(
  slug: string,
  paths: string[],
): Promise<BannersResult> {
  const found = await ownedBusiness(slug);
  if (!found) return ownerOnly;
  const parsed = z.array(bannerPathInput).max(maxStoreBanners).safeParse(paths);
  const failed = { ok: false as const, error: "Your changes were not undone. Try again." };
  if (!parsed.success) return failed;
  const { user, business } = found;
  try {
    const { banners, removed } = await discardWaitingBanners(business.id, user.id, parsed.data);
    await removeFile(business.id, ...removed.flatMap((slide) => [slide.path, slide.phonePath]));
    revalidate(business.slug);
    return { ok: true, banners };
  } catch (error) {
    if (error instanceof NotFoundError) return ownerOnly;
    logFailure("discardWaitingBanners failed", error);
    return failed;
  }
}

/**
 * Sets the phone picture of the banner whose wide picture is `bannerPath`, replacing
 * any earlier one. The server converts it to a WebP at most 1,600 px wide.
 */
export async function uploadStoreBannerPhoneAction(
  slug: string,
  bannerPath: string,
  formData: FormData,
): Promise<BannersResult> {
  const found = await ownedBusiness(slug);
  if (!found) return ownerOnly;
  const { user, business } = found;
  if (demoKind(business.slug)) return { ok: false, error: demoNoFiles };
  const notFound = { ok: false as const, error: "This banner was not found. Reload the page." };
  if (!bannerPathInput.safeParse(bannerPath).success) return notFound;
  const stored = (await getStorefrontSettings(business.id, user.id)).settings.banners;
  if (!stored.slides.some((slide) => slide.path === bannerPath)) return notFound;
  const read = await readBannerFile(formData, phoneMaxWidth);
  if (!read.ok) return read;
  const phonePath = await storeBannerFile(business.id, stored, read.webp);
  if (!phonePath) return { ok: false, error: "The phone picture was not uploaded. Try again." };
  try {
    const { banners, replaced } = await setStoreBannerPhone(
      business.id,
      user.id,
      bannerPath,
      phonePath,
    );
    await removeFile(business.id, replaced);
    revalidate(business.slug);
    return { ok: true, banners };
  } catch (failure) {
    await removeFile(business.id, phonePath);
    if (failure instanceof NotFoundError) return notFound;
    logFailure("setStoreBannerPhone failed", failure);
    return { ok: false, error: "The phone picture was not added. Try again." };
  }
}

/** Removes a banner's phone picture; phones then show the middle of the wide one. */
export async function removeStoreBannerPhoneAction(
  slug: string,
  bannerPath: string,
): Promise<BannersResult> {
  const found = await ownedBusiness(slug);
  if (!found) return ownerOnly;
  if (!bannerPathInput.safeParse(bannerPath).success) {
    return { ok: false, error: "This banner was not found. Reload the page." };
  }
  try {
    const { banners, replaced } = await setStoreBannerPhone(
      found.business.id,
      found.user.id,
      bannerPath,
      "",
    );
    await removeFile(found.business.id, replaced);
    revalidate(found.business.slug);
    return { ok: true, banners };
  } catch (error) {
    if (error instanceof NotFoundError) {
      return { ok: false, error: "This banner was not found. Reload the page." };
    }
    logFailure("removing a banner phone picture failed", error);
    return { ok: false, error: "The phone picture was not removed. Try again." };
  }
}
