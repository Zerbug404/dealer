"use server";

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { BusinessLimitError, createBusiness, isSlugAvailable, SlugTakenError } from "./businesses";
import { createBusinessInput, slugProblem } from "./rules";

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
      return { errors: { slug: "This address is taken. Choose another." }, values };
    }
    if (error instanceof BusinessLimitError) {
      return { formError: "You already own 10 businesses, the most allowed.", values };
    }
    console.error("createBusinessAction failed", error);
    return { formError: "The business was not created. Try again.", values };
  }
  redirect(`/w/${slug}`);
}

export type SlugCheck = { slug: string; available: boolean; message?: string };

/** Checks a store address while the person types. Signed-in users only. */
export async function checkSlugAction(rawSlug: string): Promise<SlugCheck> {
  const user = await requireUser("/w/new");
  const slug = String(rawSlug).trim().toLowerCase().slice(0, 60);
  const problem = slugProblem(slug);
  if (problem) return { slug, available: false, message: problem };
  const available = await isSlugAvailable(user.id, slug);
  return available
    ? { slug, available }
    : { slug, available, message: "This address is taken. Choose another." };
}
