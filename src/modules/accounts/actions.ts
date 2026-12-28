"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { storeReturnPath } from "@/lib/auth-paths";
import { demoKind, demoNoFiles } from "@/lib/demo";
import { looksLikeAcceptedImage, toLogoWebp, UnreadableImageError } from "@/lib/images";
import { logFailure } from "@/lib/log-failure";
import { clearResizedCopies, storedFileCacheSeconds } from "@/lib/photo-cache";
import { hitRateLimit, rateLimitKey, rateLimits } from "@/lib/rate-limit";
import { siteOrigin } from "@/lib/site-origin";
import { logoUrl } from "@/lib/storage";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ForbiddenError, NotFoundError } from "@/lib/tenancy";
import {
  BusinessLimitError,
  createBusiness,
  createBuyingBusiness,
  isSlugAvailable,
  listMyBusinesses,
  NotInvitedError,
  setBusinessLogo,
  SlugTakenError,
  startSelling,
  updateBusinessDetails,
} from "./businesses";
import {
  businessDetailsInput,
  buyingBusinessInput,
  createBusinessInput,
  formatWhatsapp,
  maxLogoBytes,
  slugProblem,
  startSellingInput,
} from "./rules";
import type { StoreState } from "./schema";
import { sendStoreRenamedEmail } from "./store-opening";

export type CreateBusinessField = "name" | "slug" | "whatsapp" | "businessType" | "city";

export type CreateBusinessState = {
  errors?: Partial<Record<CreateBusinessField, string>>;
  formError?: string;
  values?: Partial<Record<CreateBusinessField, string>>;
};

const fields: CreateBusinessField[] = ["name", "slug", "whatsapp", "businessType", "city"];

function readFields(formData: FormData, names: readonly CreateBusinessField[]) {
  return Object.fromEntries(
    names.map((field) => [field, String(formData.get(field) ?? "").slice(0, 200)]),
  ) as Partial<Record<CreateBusinessField, string>>;
}

/** The first problem of each field. */
function fieldErrors(error: z.ZodError): CreateBusinessState["errors"] {
  const errors: CreateBusinessState["errors"] = {};
  for (const issue of error.issues) {
    errors[issue.path[0] as CreateBusinessField] ??= issue.message;
  }
  return errors;
}

/** What the form says when the business was not made. */
function creationFailure(name: string, error: unknown): CreateBusinessState {
  if (error instanceof SlugTakenError) {
    return { errors: { slug: "This link is taken. Choose another." } };
  }
  if (error instanceof BusinessLimitError) {
    return { formError: "You already own 10 businesses, the most allowed." };
  }
  if (error instanceof NotInvitedError) {
    return { formError: "Setting up a store is by invitation for now." };
  }
  // Log no input values: database errors can carry the submitted details.
  logFailure(`${name} failed`, error);
  return { formError: "The business was not saved. Try again." };
}

async function mayCreateBusiness(userId: string) {
  return hitRateLimit(rateLimitKey("create-business", "user", userId), rateLimits.createBusiness);
}

const tooManyNew = "Too many new businesses in a short time. Try again in an hour.";

/** Creates a business with a store for the signed-in, invited user and opens its workspace. */
export async function createBusinessAction(
  _previous: CreateBusinessState,
  formData: FormData,
): Promise<CreateBusinessState> {
  const user = await requireUser("/w/new");
  const values = readFields(formData, fields);
  const parsed = createBusinessInput.safeParse(values);
  if (!parsed.success) return { errors: fieldErrors(parsed.error), values };

  let slug: string;
  try {
    if (!(await mayCreateBusiness(user.id))) return { formError: tooManyNew, values };
    ({ slug } = await createBusiness(user.id, parsed.data));
  } catch (error) {
    return { ...creationFailure("createBusinessAction", error), values };
  }
  redirect(storeReturnPath(String(formData.get("next") ?? "")) ?? `/w/${slug}`);
}

/**
 * Creates a business that only buys for the signed-in user, then returns to the store they
 * came from or opens its purchases. Anyone may (decision 0032).
 */
export async function createBuyingBusinessAction(
  _previous: CreateBusinessState,
  formData: FormData,
): Promise<CreateBusinessState> {
  const user = await requireUser("/w/new");
  const values = readFields(formData, ["name", "whatsapp", "city"]);
  const parsed = buyingBusinessInput.safeParse(values);
  if (!parsed.success) return { errors: fieldErrors(parsed.error), values };

  let slug: string;
  try {
    if (!(await mayCreateBusiness(user.id))) return { formError: tooManyNew, values };
    ({ slug } = await createBuyingBusiness(user.id, parsed.data));
  } catch (error) {
    return { ...creationFailure("createBuyingBusinessAction", error), values };
  }
  redirect(storeReturnPath(String(formData.get("next") ?? "")) ?? `/w/${slug}/purchases`);
}

/** Gives a buying-only business a store. Its invited owner only; opens the new workspace. */
export async function startSellingAction(
  rawSlug: string,
  _previous: CreateBusinessState,
  formData: FormData,
): Promise<CreateBusinessState> {
  const user = await requireUser(`/w/${encodeURIComponent(String(rawSlug))}/settings`);
  const values = readFields(formData, ["slug", "businessType"]);
  const parsed = startSellingInput.safeParse(values);
  if (!parsed.success) return { errors: fieldErrors(parsed.error), values };

  try {
    if (!(await mayCreateBusiness(user.id))) {
      return { formError: "Too many tries in a short time. Try again in an hour.", values };
    }
    const business = (await listMyBusinesses(user.id)).find(
      (item) => item.slug === String(rawSlug) && item.status === "active",
    );
    if (business?.role !== "owner" || business.storeState !== "none") {
      return { formError: "Only an owner can add a store, once.", values };
    }
    await startSelling(business.id, user.id, parsed.data);
  } catch (error) {
    return { ...creationFailure("startSellingAction", error), values };
  }
  redirect(`/w/${parsed.data.slug}`);
}

export type SlugCheck = { slug: string; available: boolean; message?: string };

/**
 * Checks a store address while the person types. Signed-in users only. Null after too many
 * checks, so nobody can list the stores that are not open yet; the form is still checked
 * when it is sent.
 */
export async function checkSlugAction(rawSlug: string): Promise<SlugCheck | null> {
  const user = await requireUser("/w/new");
  const parsed = z.string().max(60).safeParse(rawSlug);
  if (!parsed.success) return { slug: "", available: false, message: "Enter a store address." };
  const slug = parsed.data.trim().toLowerCase();
  const problem = slugProblem(slug);
  if (problem) return { slug, available: false, message: problem };
  const key = rateLimitKey("check-slug", "user", user.id);
  if (!(await hitRateLimit(key, rateLimits.checkSlug))) return null;
  const available = await isSlugAvailable(user.id, slug);
  return available
    ? { slug, available }
    : { slug, available, message: "This link is taken. Choose another." };
}

export type DetailsField =
  "name" | "legalName" | "businessType" | "city" | "address" | "whatsapp" | "description";

export type DetailsState = {
  errors?: Partial<Record<DetailsField, string>>;
  formError?: string;
  saved?: boolean;
  values?: Partial<Record<DetailsField, string>>;
};

const detailFields: DetailsField[] = [
  "name",
  "legalName",
  "businessType",
  "city",
  "address",
  "whatsapp",
  "description",
];

/** Saves business details from Settings. The business comes from the URL and is checked again here. */
export async function updateBusinessDetailsAction(
  slug: string,
  _previous: DetailsState,
  formData: FormData,
): Promise<DetailsState> {
  const user = await requireUser(`/w/${encodeURIComponent(String(slug))}/settings`);
  const values = Object.fromEntries(
    detailFields.map((field) => [field, String(formData.get(field) ?? "").slice(0, 600)]),
  ) as Record<DetailsField, string>;

  const parsed = businessDetailsInput.safeParse(values);
  if (!parsed.success) {
    const errors: DetailsState["errors"] = {};
    for (const issue of parsed.error.issues) {
      const field = issue.path[0] as DetailsField;
      errors[field] ??= issue.message;
    }
    return { errors, values };
  }

  const business = (await listMyBusinesses(user.id)).find(
    (item) => item.slug === slug && item.status === "active",
  );
  try {
    if (!business) throw new NotFoundError();
    // DEALER approved the store, or is checking it, under its old name.
    const checked = (state: StoreState) => state === "open" || state === "waiting";
    const { name } = parsed.data;
    if (checked(business.storeState) && business.role === "owner" && business.name !== name) {
      const key = rateLimitKey("store-rename", business.id);
      if (!(await hitRateLimit(key, rateLimits.storeRename))) {
        return {
          errors: { name: "You changed the name three times today. Try again tomorrow." },
          values,
        };
      }
    }
    const origin = await siteOrigin();
    const before = await updateBusinessDetails(business.id, user.id, parsed.data);
    if (checked(before.storeState) && before.name !== name) {
      after(() => sendStoreRenamedEmail({ ...business, name }, before.name, origin));
    }
  } catch (error) {
    if (error instanceof ForbiddenError) {
      return { formError: "Only an owner can change business details.", values };
    }
    if (error instanceof NotFoundError) {
      return { formError: "This business was not found.", values };
    }
    logFailure("updateBusinessDetailsAction failed", error);
    return { formError: "The details were not saved. Try again.", values };
  }
  revalidatePath(`/w/${slug}`, "layout");
  // Show what was stored: trimmed text and the number in its display form.
  const { whatsapp, ...saved } = parsed.data;
  const stored = Object.fromEntries(
    Object.entries(saved).map(([field, value]) => [field, value ?? ""]),
  ) as Partial<Record<DetailsField, string>>;
  return { saved: true, values: { ...stored, whatsapp: formatWhatsapp(whatsapp) } };
}

export type LogoResult = { ok: true; logoUrl: string | null } | { ok: false; error: string };

const logoBucket = "logos";

async function ownedBusinessId(userId: string, slug: string): Promise<string | null> {
  const business = (await listMyBusinesses(userId)).find(
    (item) => item.slug === slug && item.status === "active",
  );
  return business && business.role === "owner" ? business.id : null;
}

async function replaceLogo(
  slug: string,
  businessId: string,
  userId: string,
  path: string | null,
): Promise<LogoResult> {
  const storage = (await createSupabaseServerClient()).storage.from(logoBucket);
  try {
    await setBusinessLogo(businessId, userId, path);
  } catch (error) {
    logFailure("setBusinessLogo failed", error);
    if (path) await removeFiles(storage, [path]);
    if (error instanceof ForbiddenError || error instanceof NotFoundError) {
      return { ok: false, error: "Only an owner can change the logo." };
    }
    return { ok: false, error: "The logo was not saved. Try again." };
  }
  // Delete every other file in the folder: the previous logo and any left by failed uploads.
  try {
    const { data, error } = await storage.list(businessId, { limit: 100 });
    if (error) throw error;
    const others = (data ?? [])
      .map((file) => `${businessId}/${file.name}`)
      .filter((name) => name !== path);
    if (others.length > 0) await removeFiles(storage, others);
  } catch (error) {
    logFailure("listing old logos failed", error);
  }
  revalidatePath(`/w/${slug}`, "layout");
  return { ok: true, logoUrl: logoUrl(path) };
}

type LogoStorage = ReturnType<
  Awaited<ReturnType<typeof createSupabaseServerClient>>["storage"]["from"]
>;

async function removeFiles(storage: LogoStorage, paths: string[]) {
  try {
    const { error } = await storage.remove(paths);
    if (error) throw error;
  } catch (error) {
    logFailure("removing logo files failed", error);
  }
  await clearResizedCopies(paths.map(logoUrl));
}

const logoSlug = z.string().min(1).max(60);

/** Saves an uploaded logo: PNG, JPG or WebP up to 2 MB, rebuilt as a clean WebP. Owners only. */
export async function uploadLogoAction(slug: string, formData: FormData): Promise<LogoResult> {
  const user = await requireUser(`/w/${encodeURIComponent(String(slug))}/settings`);
  const input = z
    .object({ slug: logoSlug, file: z.instanceof(File).refine((file) => file.size > 0) })
    .safeParse({ slug, file: formData.get("logo") });
  if (!input.success) return { ok: false, error: "Choose an image to upload." };
  if (demoKind(input.data.slug)) return { ok: false, error: demoNoFiles };
  const { file } = input.data;
  if (file.size > maxLogoBytes) return { ok: false, error: "The image must be 2 MB or smaller." };
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!looksLikeAcceptedImage(bytes)) {
    return { ok: false, error: "Use a PNG, JPG or WebP image." };
  }

  const businessId = await ownedBusinessId(user.id, input.data.slug);
  if (!businessId) return { ok: false, error: "Only an owner can change the logo." };

  // Rebuilt here, so what is stored never holds camera or location data (decision 0040).
  let webp: Buffer;
  try {
    webp = await toLogoWebp(bytes);
  } catch (error) {
    if (!(error instanceof UnreadableImageError)) logFailure("logo conversion failed", error);
    return { ok: false, error: "This image could not be read. Try another file." };
  }

  const path = `${businessId}/${randomUUID()}.webp`;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.storage.from(logoBucket).upload(path, webp, {
    contentType: "image/webp",
    cacheControl: storedFileCacheSeconds,
    upsert: false,
  });
  if (error) {
    logFailure("logo upload failed", error);
    return { ok: false, error: "The logo was not uploaded. Try again." };
  }
  return replaceLogo(input.data.slug, businessId, user.id, path);
}

/** Removes the business logo. Owners only. */
export async function removeLogoAction(slug: string): Promise<LogoResult> {
  const user = await requireUser(`/w/${encodeURIComponent(String(slug))}/settings`);
  const parsed = logoSlug.safeParse(slug);
  const businessId = parsed.success ? await ownedBusinessId(user.id, parsed.data) : null;
  if (!parsed.success || !businessId) {
    return { ok: false, error: "Only an owner can change the logo." };
  }
  return replaceLogo(parsed.data, businessId, user.id, null);
}
