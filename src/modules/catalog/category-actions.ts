"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { NotFoundError } from "@/lib/tenancy";
import { listMyBusinesses } from "@/modules/accounts/businesses";
import {
  CategoryLimitError,
  CategoryNameTakenError,
  createCategory,
  deleteCategory,
  maxCategories,
  maxCategoryNameLength,
  moveCategory,
  renameCategory,
} from "./categories";

// Server actions for categories. Staff and owners may both use them (product work).

export type CategoryResult = { ok: true } | { ok: false; error: string };

const slugInput = z.string().min(1).max(60);
const nameInput = z
  .string()
  .transform((name) => name.trim().replace(/\s+/g, " "))
  .pipe(
    z
      .string()
      .min(1, "Enter a name.")
      .max(maxCategoryNameLength, `Use ${maxCategoryNameLength} characters or fewer.`)
      .refine(
        (text) => !/[\u0000-\u001f\u007f]/.test(text),
        "Use letters, numbers and punctuation.",
      ),
  );
const notFound = { ok: false as const, error: "This category was not found. Reload the page." };

function logFailure(where: string, error: unknown) {
  const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
  console.error(where, {
    name: error instanceof Error ? error.name : typeof error,
    code: (cause as { code?: string } | undefined)?.code,
  });
}

async function myBusiness(userId: string, slug: unknown) {
  const parsed = slugInput.safeParse(slug);
  if (!parsed.success) return null;
  const business = (await listMyBusinesses(userId)).find(
    (item) => item.slug === parsed.data && item.status === "active",
  );
  return business ?? null;
}

function failed(error: unknown, where: string, message: string): CategoryResult {
  if (error instanceof CategoryNameTakenError) {
    return { ok: false, error: "A category with this name already exists." };
  }
  if (error instanceof CategoryLimitError) {
    return { ok: false, error: `You can have up to ${maxCategories} categories.` };
  }
  if (error instanceof NotFoundError) return notFound;
  logFailure(where, error);
  return { ok: false, error: message };
}

function refresh(slug: string) {
  revalidatePath(`/w/${slug}/products`, "layout");
}

async function start(slug: unknown) {
  const user = await requireUser(`/w/${encodeURIComponent(String(slug))}/products/categories`);
  return { user, business: await myBusiness(user.id, slug) };
}

/** Adds a category at the end of the list. */
export async function createCategoryAction(slug: string, name: unknown): Promise<CategoryResult> {
  const { user, business } = await start(slug);
  if (!business) return notFound;
  const input = nameInput.safeParse(name);
  if (!input.success) return { ok: false, error: input.error.issues[0]!.message };
  try {
    await createCategory(business.id, user.id, input.data);
  } catch (error) {
    return failed(error, "createCategoryAction failed", "The category was not added. Try again.");
  }
  refresh(business.slug);
  return { ok: true };
}

/** Renames a category. */
export async function renameCategoryAction(
  slug: string,
  categoryId: string,
  name: unknown,
): Promise<CategoryResult> {
  const { user, business } = await start(slug);
  const id = z.uuid().safeParse(categoryId);
  if (!business || !id.success) return notFound;
  const input = nameInput.safeParse(name);
  if (!input.success) return { ok: false, error: input.error.issues[0]!.message };
  try {
    await renameCategory(business.id, user.id, id.data, input.data);
  } catch (error) {
    return failed(error, "renameCategoryAction failed", "The category was not renamed. Try again.");
  }
  refresh(business.slug);
  return { ok: true };
}

/** Moves a category one place up or down. */
export async function moveCategoryAction(
  slug: string,
  categoryId: string,
  direction: unknown,
): Promise<CategoryResult> {
  const { user, business } = await start(slug);
  const id = z.uuid().safeParse(categoryId);
  const to = z.enum(["up", "down"]).safeParse(direction);
  if (!business || !id.success || !to.success) return notFound;
  try {
    await moveCategory(business.id, user.id, id.data, to.data);
  } catch (error) {
    return failed(error, "moveCategoryAction failed", "The category was not moved. Try again.");
  }
  refresh(business.slug);
  return { ok: true };
}

/** Deletes a category; its products move to "No category". */
export async function deleteCategoryAction(
  slug: string,
  categoryId: string,
): Promise<CategoryResult> {
  const { user, business } = await start(slug);
  const id = z.uuid().safeParse(categoryId);
  if (!business || !id.success) return notFound;
  try {
    await deleteCategory(business.id, user.id, id.data);
  } catch (error) {
    return failed(error, "deleteCategoryAction failed", "The category was not deleted. Try again.");
  }
  refresh(business.slug);
  return { ok: true };
}
