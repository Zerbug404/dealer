# 0006 Creating a business

Date: 2026-12-20 · Status: accepted

**Decisions**

1. **One database function creates everything.** `app.create_business` (security definer) creates the business, makes the signed-in user its owner and creates its Retail price list in one call. No business can exist without an owner or a Retail list, and the app has no insert rights on `businesses`, `memberships` or `price_lists`.
2. **A sanctioned exception to the module rule.** The function lives with accounts but writes `price_lists`, a pricing table. This is the only cross-module write, accepted so that creation is atomic and the app needs no insert grant on price lists in M0. Creating and editing other lists (owner only) arrives with pricing, through pricing's own functions.
3. **`withUser(userId, fn)`** runs a transaction with only `app.user_id` set, for work that comes before a business exists (creating one, checking a store address). It shows no business rows.
4. **Reserved store addresses are checked twice:** in `src/lib/reserved-slugs.ts` for clear form messages, and in `app.reserved_slugs` inside the function as the last line of defence. A test keeps the two lists equal. Any address starting with `dealer` is refused.
5. **At most 10 owned businesses per person**, enforced in the function under a row lock, to limit address squatting. Rate limits on address checks and creation come with the form.
6. **WhatsApp numbers are stored in international form** (`+94771234567`); a check constraint enforces it.
