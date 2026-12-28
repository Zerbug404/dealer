# 0041: Photos open only while buyers may see them

Status: proposed with the pull request; migration 0032 needs its own approval for the live database.

## Problem

Product photos were in a public bucket. Anyone who had a photo's address could open it after the product was hidden or deleted, or while the store was closed, waiting or suspended.

## Decision

- The `product-images` bucket stops being public. DEALER serves its photos and asks Storage for them as whoever is looking, so the database decides. No secret key is on the server.
- `/images/{path}` is what buyers see. It opens for photos of active products, and of categories, in an open store of an active business. `next/image` resizes from it.
- `/images/own/{path}?w={width}` is for the workspace and for previews of a store that is not open. It opens for the seller's team, and for a platform admin while the store waits to be opened. The photo is resized on our server, in fixed widths, and only the person's browser keeps it, for an hour.
- The rules answer only when Storage opens one photo by its exact name. Listing, signing and copying stay closed to everyone but the seller's team.
- Every way a photo stops being public also clears its resized copies on Vercel, after the answer: hiding or deleting a product (form, bulk, import), removing a photo, and suspending or closing a store. A failure raises an alert (decision 0040).
- Exports link to `/images/...`. When some of those links do not open, the export says so. Imports read our own links, new and old, straight from Storage under the same public rule.
- Logos and store banners stay public.

## Release order

1. The app version with these addresses. It works with the bucket public or not.
2. Migration 0032 on the live database, after a tested backup.
   Keep the time between 1 and 2 short.
3. Clear all of the project's resized images on Vercel, right after step 2 and again a day later. Until step 2, a hidden photo can still open and leave a resized copy for 31 days, and Supabase's own copies of older files last up to a day.
4. Later, a small clean-up: `readWhilePublic` in `src/lib/photo-files.ts`.

Suspending or closing a store between steps 1 and 2 raises an alert, because the list of its photos comes with migration 0032. Step 3 covers those photos.

To undo step 2: `update storage.buckets set public = true where id = 'product-images'`. The app keeps working and photos are public again.

Never roll the app back to a version from before step 1 while the bucket is closed: that version links to the public address, so its product photos would not load. Undo step 2 first.

## Limits

- A phone or computer that already showed a photo may keep its copy, for up to 31 days for resized copies (decision 0040). A photo someone saved is theirs.
- A photo being resized at the very moment its product is hidden can leave one copy behind. Hiding the product again clears it.
- `/images/...` has no request limit. Someone who asks for the same photo again and again costs traffic, as they could at the old public address. If it happens, limit it in the Vercel firewall.
- Old photo addresses in link previews and in files exported before this change stop opening. Importing such a file still works while the product is public.
