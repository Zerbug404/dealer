# 0012 Bills are stored data; PDFs and analytics are computed on request

Date: 2026-12-22 · Status: proposed (M5)

## Context

The build spec lists a `pdf_path` on bills (PDFs in Supabase Storage) and an Inngest job for daily analytics totals. Both add moving parts: a storage bucket with its own policies, a job runner, and copies of data that can drift from their source. A bill must never change once issued, and dashboard numbers must match orders and events exactly.

## Decision

- A bill is rows in `bills` and `bill_items`, with the seller and buyer snapshots and every total stored at issue. Nothing about it is computed from live data later.
- The PDF is rendered from those rows each time it is requested (`@react-pdf/renderer` in a route handler) and is not stored. The same rows always give the same document, so storing the file would add a bucket and policies without adding safety.
- Overview and Analytics read `orders` and `analytics_events` directly, with indexes on `(business_id, kind, occurred_at)` and the existing order indexes. There is no daily totals table and no background job.

## Consequences

- No storage bucket, totals table or background job in M5. The only schema change is migration 0019 (bills, bill lines, payments and the events index).
- Each PDF download costs one render (well under a second for a 20-line bill). If downloads become heavy, caching the file per bill is safe because bills never change.
- When a business's events grow large enough for range counts to be slow, a daily totals table filled by a job can be added behind the same query functions without changing the screens.
