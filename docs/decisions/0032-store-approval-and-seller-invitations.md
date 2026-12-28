# 0032 Stores open after approval, sellers are invited, buyers join freely

Date: 2026-12-27. Status: accepted (plan approved by the founder on 2026-12-27; applying migration 0030 to the live database needs its own approval).

## Context

During the invite-only beta DEALER decides who sells. Until now anyone who could sign in got an open store at once, and a business that only wanted to buy also had to pick a store address and could upload files.

## Decision

1. **`businesses.store_state`** holds `none`, `closed`, `waiting`, `open` or `declined`. It is separate from `status`: suspending and restoring a business does not change it. Existing businesses became `open`; new ones start `closed`, or `none` when they only buy.
2. **Selling needs an invitation** (`seller_invitations`), written by a super admin and spent on one store in the same transaction that makes it. It is matched to the email of the person's **Google identity**, not the email on their Supabase account, which a person can ask to change.
3. **A buying-only business** has a name, WhatsApp number and city. `slug` stays required, so it gets an internal address (`buyer-` and 16 random characters) that no store can take. The database refuses its categories, products, imports, price lists and uploads. With an invitation its owner can turn it into one that sells and keep its purchases and team.
4. **Only a super admin opens a store**, after its owner asks. Asking needs a WhatsApp number and a visible product, at most three times a day. Opening, declining and closing are in the audit log.
5. **Everything public finds a store through `app.store_id_for_slug`**, which returns open stores only: pages, checkout, trade prices, price requests and visits. The team can preview through a separate function, and so can a platform admin while the store waits. A preview is never counted as a visit and cannot order.
6. **Closing a store** stops new visits and orders. Existing order links, purchases and bills keep working.
7. **A seller sees the WhatsApp number** of a business that asks it for prices, while the request waits or access is approved, so it can check who asks.

## Screens (release 2)

- **Admin:** Invitations page, a Waiting tab with its count, and Open, Decline and Close on the business page. Restricted admins only look. An invitation sends no email: whoever invites tells the seller.
- **Seller:** a card on the Overview says where the store stands, with DEALER's message, the preview and "Ask to open".
- **Preview:** store pages read through `viewStore` (`src/modules/storefront/viewing.ts`), which tries the open store first and asks for a preview only when there is none. The person and the session come from the verified sign-in. Checkout, price requests, visits and link preview pictures use the open store only.
- **Emails** (`src/modules/accounts/store-opening.ts`): to DEALER when a store asks and when an open store changes its name; to the owners with the answer. A store that is open or waiting can change its name three times a day, so DEALER hears of each one.

## Joining (release 3)

- **`/w/new`** shows the store form to someone with an unused invitation, and a short form (name, WhatsApp number, city) to everyone else. Both return to the store the person came from.
- **A buying-only business** has Purchases, Team and Settings. Every page about selling uses `loadSellerWorkspace`, which answers "not found" for it, and so does the workspace search. Its Settings leave out what only a store or a bill shows.
- **Starting to sell:** an invited owner sees "Add your store" on Purchases and in Settings. The internal address is replaced by the store link, so old links to that workspace stop working.
- **WhatsApp number:** the seller sees it on open trade requests; the buyer is told on the form and before asking.
- **Settings actions** about selling still accept a direct call from the owner of a buying-only business. Nothing shows those settings until it starts to sell, so they are left as they are.
- **Text typed early:** the store form forgot a name or type entered before the page's scripts were ready, so the business was not created. This was the cause of the "Create business" test failures. The fields now keep it.
- **Sign-in wording:** `newAccounts` in `app/(auth)/words.ts` stays `closed` until sign-ups reopen in Supabase, after all three releases are live and checked.

## Consequences

- Public seller registration later means changing `app.may_set_up_store` and `app.use_seller_invitation`; nothing else depends on invitations.
- The migration also holds what the next two releases need (admin lists, preview, asking to open), so the live database changes once. Until those screens are live, nobody can be invited or opened from the interface.
- **Migration 0030 goes to the live database before this code does**: the app reads the new `store_state`. The version that was live before keeps working with it, except that nobody can add a business until they are invited.
- An order sent at the very moment a store closes can still arrive, as with suspension. The seller can decline it.
- Google must stay the only sign-in method in Supabase.
