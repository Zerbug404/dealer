# 0008 Imports without a job queue

Date: 2026-12-21 · Status: accepted

## Context

M1 imports 2 to 5,000 rows from Excel or CSV and fetches product images from URLs. The specification planned Inngest for this. A job service adds an account, keys, a second deploy target and a new failure mode before we know we need one.

## Decision

- The browser parses the file (ExcelJS for `.xlsx`, Papa Parse for `.csv`), applies the column mapping and shows the preview. The raw file never reaches the server.
- The browser then sends validated rows in batches of 250 to a server action, which validates them again with the same Zod schemas and saves each batch in one `withBusiness` transaction. Progress is the number of batches done.
- Image URLs are fetched by a separate server action, 24 links per call, 12 downloading at a time (one by one until 2026-12-22), after the products are saved, with strict network and content guards.
- `import_jobs` records each import (mapping, mode, totals, who and when) so mappings can be reused and imports audited.

## Consequences

- Closing the tab stops an import between batches. Saved batches stay saved, and running the same file again finishes the rest because updates are matched by SKU (generated SKUs are the same on every run).
- Each server call stays well inside Vercel's function time limit.
- If imports grow past what a browser can drive (tens of thousands of rows, scheduled supplier feeds), we add a job queue then, behind the same `catalog` actions.
- ExcelJS runs only in the browser, from its own prebuilt bundle. `pnpm audit` reports old transitive packages in its Node code: unzipper and uuid are overridden to patched versions (`pnpm-workspace.yaml`); the glob advisory under archiver is accepted, because it only applies when zipping folders from disk, which DEALER never does. Revisit when ExcelJS 5 ships.
- The browser checks are for the preview only. The server validates every batch again with Zod, with limits on rows, text lengths, options and image links, before any shared rule runs.
