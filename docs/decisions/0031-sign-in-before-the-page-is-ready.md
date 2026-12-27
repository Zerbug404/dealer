# 0031 Sign-in before the page is ready

Date: 2026-12-27 · Status: approved to build by the founder. The merge and the release each need their own approval. No database change.

## Context

The sign-in and invite pages can carry a secret invite link in their address, so they used the `no-referrer` policy. That policy also makes the browser send `Origin: null` with a form it submits by itself, which is what happens when the button is pressed before the page's scripts run. Next.js then refuses the server action as a possible forged request, and the person saw a plain "Internal Server Error" (Sentry DEALER-9). Order links had the same fault, fixed with decision 0030.

New accounts are also closed on purpose, but the pages said that signing in creates one.

## Decision

1. **These pages use `same-origin`.** Other sites still get no referrer at all, so invite links stay private, and our own forms carry their origin. The server's check stays on.
2. **An early press works** instead of being locked out. A button that waits for scripts would never unlock for someone whose scripts never load.
3. **One form for both pages** (`app/(auth)/google-form.tsx`): it says "Opening Google", ignores a second press, and shows a message with the button ready again when DEALER cannot be reached.
4. **The words follow one setting**, `newAccounts` in `app/(auth)/words.ts`. A Google account without a DEALER account is told that new accounts are not open yet.

## Consequences

- A page with a server-action form must never use `no-referrer`.
- When sign-ups open in Supabase, change `newAccounts` to `"open"` in the same release.
- With JavaScript turned off completely, the button does not appear, as before: the form is streamed in.
