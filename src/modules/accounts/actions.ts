"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { ForbiddenError, NotFoundError } from "@/lib/tenancy";
import {
  BusinessLimitError,
  createBusiness,
  isSlugAvailable,
  listMyBusinesses,
  SlugTakenError,
  updateBusinessDetails,
} from "./businesses";
import { businessDetailsInput, createBusinessInput, formatWhatsapp, slugProblem } from "./rules";

export type CreateBusinessField = "name" | "slug" | "whatsapp" | "businessType" | "city";

export type CreateBusinessState = {
  errors?: Partial<Record<CreateBusinessField, string>>;
  formError?: string;
  values?: Partial<Record<CreateBusinessField, string>>;
};

const fields: CreateBusinessField[] = ["name", "slug", "whatsapp", "businessType", "city"];

/** Creates a business for the signed-in user and opens its workspace. */
export async function createBusinessAction(
  _previous: CreateBusinessState,
  formData: FormData,
): Promise<CreateBusinessState> {
  const user = await requireUser("/w/new");
  const values = Object.fromEntries(
    fields.map((field) => [field, String(formData.get(field) ?? "").slice(0, 200)]),
  ) as Record<CreateBusinessField, string>;

  const parsed = createBusinessInput.safeParse(values);
  if (!parsed.success) {
    const errors: CreateBusinessState["errors"] = {};
    for (const issue of parsed.error.issues) {
      const field = issue.path[0] as CreateBusinessField;
      errors[field] ??= issue.message;
    }
    return { errors, values };
  }

  let slug: string;
  try {
    ({ slug } = await createBusiness(user.id, parsed.data));
  } catch (error) {
    if (error instanceof SlugTakenError) {
      return { errors: { slug: "This link is taken. Choose another." }, values };
    }
    if (error instanceof BusinessLimitError) {
      return { formError: "You already own 10 businesses, the most allowed.", values };
    }
    // Log no input values: database errors can carry the submitted details.
    const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
    console.error("createBusinessAction failed", {
      name: error instanceof Error ? error.name : typeof error,
      code: (cause as { code?: string } | undefined)?.code,
    });
    return { formError: "The business was not created. Try again.", values };
  }
  redirect(`/w/${slug}`);
}

export type SlugCheck = { slug: string; available: boolean; message?: string };

/** Checks a store address while the person types. Signed-in users only. */
export async function checkSlugAction(rawSlug: string): Promise<SlugCheck> {
  const user = await requireUser("/w/new");
  const parsed = z.string().max(60).safeParse(rawSlug);
  if (!parsed.success) return { slug: "", available: false, message: "Enter a store address." };
  const slug = parsed.data.trim().toLowerCase();
  const problem = slugProblem(slug);
  if (problem) return { slug, available: false, message: problem };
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
    await updateBusinessDetails(business.id, user.id, parsed.data);
  } catch (error) {
    if (error instanceof ForbiddenError) {
      return { formError: "Only an owner can change business details.", values };
    }
    if (error instanceof NotFoundError) {
      return { formError: "This business was not found.", values };
    }
    const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
    console.error("updateBusinessDetailsAction failed", {
      name: error instanceof Error ? error.name : typeof error,
      code: (cause as { code?: string } | undefined)?.code,
    });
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
