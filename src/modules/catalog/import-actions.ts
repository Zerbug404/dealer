"use server";

import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { listMyBusinesses } from "@/modules/accounts/businesses";
import { importBatchInput } from "./import-input";
import { previewImportBatch, type RowResult } from "./imports";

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
