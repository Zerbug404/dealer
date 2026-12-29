# 0044 Registering for the beta

Date: 2026-12-28. Status: built for the founder's review. The privacy wording, applying migration 0033 to the live database, and the release each need their own approval.

## Context

The website's way in was an email or a WhatsApp message that people had to write themselves. The founder asked for an official form: website, form, confirmation, with WhatsApp only as an extra afterwards, managed in Super Admin and easy to take out.

## Decision

1. **`/beta` is one page in the frame of "Add your business"**, with the same fields and town search. The website, the sign-in page and the footer lead there. `beta` is a reserved store address.
2. **Asked:** full name, business name, WhatsApp number, city, and whether they want to sell or buy (one tap; it decides whether an invitation is needed). Business type is optional. Since 2026-12-29 also the Google email they will sign in with (migration 0035), so an invitation can go to it. It is only typed: nobody has proved it is theirs, and it gives nothing by itself. Registrations from before have none.
3. **Registering makes no account and invites nobody.** Sign-in, sign-ups and seller invitations are unchanged.
4. **One registration per WhatsApp number.** Sending it again gives the same answer and keeps the first details, because anyone can type any number. This holds for the email too: one sent later is not added to an older registration, because then anyone who knows the number could have the invitation sent to themselves. Super Admin shows that it was sent again. So the page never tells whether a number is registered.
5. **Protection:** Cloudflare Turnstile with its own action, 1,000 registrations an hour in all (past it DEALER gets one alert a day), checks in the form's action and again in the table. The tables have RLS and no grants; the app reaches them only through definer functions.
6. **Super Admin, Beta registrations:** search, filters, status, CSV export, delete, open or close the page, and its three texts. Restricted admins only look. Status changes, exports, deletions and page changes go to `beta_log`, without personal details.
7. **Statuses are kept on the registration** (new, contacted, approved, invited, onboarded, declined). Seller invitations could not carry them: they are for sellers only.

## Taking it out

- **Pause:** the switch in Super Admin.
- **Open sign-up:** turn the switch off first, so that a page still open saves nothing more. Then set `site.access` to `open` in `app/(site)/content.ts`. The buttons change and `/beta` leads to sign-in.
- **Remove:** delete `app/(auth)/beta`, `app/admin/registrations`, `src/modules/admin/beta-*` and their menu lines, then drop the three tables and the functions in a migration. The privacy page promises to delete registrations within 30 days after the beta ends.

## Consequences

- **Migration 0033 goes to the live database before this code does.** The version that was live before keeps working with it.
- Setting someone to "Invited" does not invite them: that is done on the Invitations page.
- DEALER gets no email about a new registration; the menu and the Overview show the number.
