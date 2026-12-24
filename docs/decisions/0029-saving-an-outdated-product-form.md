# 0029 Saving an outdated product form

Date: 2026-12-24 · Status: plan approved by the founder. The merge and the release each need their own approval. No database change.

## Context

The product form saves every field, including those the person never touched. A form left open while a colleague, a second tab, an import or a bulk change changed the product put the old prices, list prices, stock and status back, and deleted sizes added meanwhile, without a word.

## Decision

1. **The form carries a version**: a fingerprint of every value it can change, worked out from the values (`product-version.ts`). `updated_at` is not used: it misses price changes and moves when a photo is added.
2. **Saving compares it under a lock.** The product and its variants are locked `FOR NO KEY UPDATE`, which makes other writers wait but not a checkout, the version is worked out again, and on a difference nothing is saved. An edit without a version counts as outdated.
3. **A save sent again after a lost answer is accepted** when the stored product already equals it.
4. **The person decides.** The refusal returns the newest version. The form lists what changed, and one button puts the person's edits on top of it (`product-draft.ts`). A field both changed keeps what they typed, with the other value beside it. Nothing is merged and saved without a second press of Save.
5. **Closing a form with typed details asks first.** An untouched form closes at once.

## Consequences

- A new product field must be added to the version. A test fails until it is, or until it is listed as not part of the form.
- A size the person changed that was removed meanwhile comes back as a new size when they save, and the form says so.
- Turning options off while the sizes changed is undone and asked again, because it would delete sizes the person has not seen.
- A save deletes only the variants its form knew, so a size an import adds at that instant stays.
- An import and a save that block each other: the database stops one, nothing is half saved, and the person tries again.
- DEALER cannot say who made the other change; there is no product history yet.
- The phone's Back button still closes the form without asking.
