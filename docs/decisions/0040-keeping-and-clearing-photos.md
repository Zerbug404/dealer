# 0040 Keeping resized photos longer, clearing removed ones, and whole logos

Date: 2026-12-28 · Status: built as release 9 of the quality plan the founder approved on 28 December. The merge needs its own approval. No database change.

## Context

Vercel makes a resized copy of a photo for each size a screen asks for. The free plan allows 5,000 a month, and after that new photos fail. Copies lived one day, so a busy store paid for the same photo again every day. Logos were cropped to a square in the browser and stored exactly as sent.

## Decision

1. **Resized copies are kept for 31 days** (`images.minimumCacheTTL`), the longest Vercel keeps them.
2. **Removing or replacing a file clears its copies at once,** with `clearResizedCopies` in `src/lib/photo-cache.ts`. It tries three times, then raises an alert. Any new code that deletes a stored picture calls it. It uses Vercel's `@vercel/functions`, a new dependency: it is the only way to clear by picture without storing a Vercel access key.
3. **Supabase's own copies live for one minute.** The free plan does not clear them when a file is deleted. Visitors use the resized copies, so this costs almost nothing.
4. **The first four product photos of a page load at once.** On the store home, only when there are no banners, which come first.
5. **Logos are shown whole.** The browser fits them within 512 px, the owner sees a preview, and the server rebuilds them as WebP, which removes camera and location data. Logos saved earlier stay as they are.
6. **Photos from import links may have up to 25 megapixels.** One conversion of that size used 30 to 100 MB for ordinary files and at most about 300 MB for the most demanding ones, and conversions run one at a time. Above that, the message says so.

## Consequences

- A browser that already showed a photo may keep its own copy for up to 31 days. Clearing cannot reach it.
- Files uploaded before this release keep their old setting at Supabase: one day for photos and banners, one year for logos.
- For about a minute after a photo is removed, someone who opens its exact address could cause a new copy, kept for up to 31 days. For a file uploaded before this release, that is a day (photos, banners) or a year (logos) instead of a minute. Release 10 closes this for product photos by checking every address. Logos and banners are public by design.
- Clearing works only on Vercel, so it is checked on the live site after release: remove a test photo, then open its address.
- Product photos on cards and in the cart are still cropped to a square. That changes with the new cards in release 5.
