"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { NotFoundError } from "@/lib/tenancy";
import { listMyBusinesses } from "@/modules/accounts/businesses";
import { importBatchInput } from "./import-input";
import { importFieldKeys, maxImportRows } from "./import-rules";
import { finishImport, saveImportBatch, startImport, type SavedImages } from "./import-save";
import { previewImportBatch, type RowResult } from "./imports";
import { importModes } from "./schema";

// Server actions for importing products. Staff and owners may both import.

export type PreviewResult = { ok: true; rows: RowResult[] } | { ok: false; error: string };

const slugInput = z.string().min(1).max(60);

async function myBusiness(userId: string, slug: unknown) {
  const parsed = slugInput.safeParse(slug);
  if (!parsed.success) return null;
  const business = (await listMyBusinesses(userId)).find(
    (item) => item.slug === parsed.data && item.status === "active",
  );
  return business ?? null;
}

function logFailure(where: string, error: unknown) {
  const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
  console.error(where, {
    name: error instanceof Error ? error.name : typeof error,
    code: (cause as { code?: string } | undefined)?.code,
  });
}

/** What one batch of checked rows would do. Saves nothing. */
export async function previewImportAction(slug: string, batch: unknown): Promise<PreviewResult> {
  const user = await requireUser(`/w/${encodeURIComponent(String(slug))}/products/import`);
  const business = await myBusiness(user.id, slug);
  if (!business) return { ok: false, error: "This business was not found. Reload the page." };
  const input = importBatchInput.safeParse(batch);
  if (!input.success) {
    return { ok: false, error: "Some rows could not be read. Upload the file again." };
  }
  try {
    return { ok: true, rows: await previewImportBatch(business.id, user.id, input.data) };
  } catch (error) {
    logFailure("previewImportAction failed", error);
    return { ok: false, error: "The preview did not load. Try again." };
  }
}

export type StartResult = { ok: true; jobId: string } | { ok: false; error: string };
export type SaveResult =
  { ok: true; rows: RowResult[]; images: SavedImages[] } | { ok: false; error: string };
export type FinishResult = { ok: true } | { ok: false; error: string };

const startInput = z
  .object({
    fileName: z.string().trim().min(1).max(255),
    mapping: z.partialRecord(z.enum(importFieldKeys), z.string().max(200)),
    mode: z.enum(importModes),
    totalRows: z.int().min(0).max(maxImportRows),
  })
  .strict();
const jobInput = z.uuid();
const notFound = { ok: false as const, error: "This import was not found. Start again." };

/** Starts an import record before the first batch is saved. */
export async function startImportAction(slug: string, input: unknown): Promise<StartResult> {
  const user = await requireUser(`/w/${encodeURIComponent(String(slug))}/products/import`);
  const business = await myBusiness(user.id, slug);
  const parsed = startInput.safeParse(input);
  if (!business || !parsed.success) return notFound;
  try {
    return { ok: true, jobId: await startImport(business.id, user.id, parsed.data) };
  } catch (error) {
    logFailure("startImportAction failed", error);
    return { ok: false, error: "The import did not start. Try again." };
  }
}

/** Saves one batch of checked rows into a running import. */
export async function saveImportBatchAction(
  slug: string,
  jobId: string,
  batch: unknown,
): Promise<SaveResult> {
  const user = await requireUser(`/w/${encodeURIComponent(String(slug))}/products/import`);
  const business = await myBusiness(user.id, slug);
  const job = jobInput.safeParse(jobId);
  if (!business || !job.success) return notFound;
  const input = importBatchInput.safeParse(batch);
  if (!input.success)
    return { ok: false, error: "Some rows could not be read. Upload the file again." };
  try {
    const result = await saveImportBatch(business.id, user.id, job.data, input.data);
    revalidatePath(`/w/${business.slug}/products`, "layout");
    return { ok: true, ...result };
  } catch (error) {
    if (error instanceof NotFoundError) return notFound;
    logFailure("saveImportBatchAction failed", error);
    return { ok: false, error: "This part of the import was not saved. Try again." };
  }
}

/** Marks an import as done and adds the rows the browser could not use. */
export async function finishImportAction(
  slug: string,
  jobId: string,
  failedBeforeSaving: unknown,
): Promise<FinishResult> {
  const user = await requireUser(`/w/${encodeURIComponent(String(slug))}/products/import`);
  const business = await myBusiness(user.id, slug);
  const job = jobInput.safeParse(jobId);
  const failed = z.int().min(0).max(maxImportRows).safeParse(failedBeforeSaving);
  if (!business || !job.success || !failed.success) return notFound;
  try {
    await finishImport(business.id, user.id, job.data, { failedBeforeSaving: failed.data });
    return { ok: true };
  } catch (error) {
    if (error instanceof NotFoundError) return notFound;
    logFailure("finishImportAction failed", error);
    return { ok: false, error: "The import record was not closed. Your products are saved." };
  }
}
