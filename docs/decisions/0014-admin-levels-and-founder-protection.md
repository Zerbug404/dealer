# 0014 Admin levels, a protected founder, and a log of admin access

Date: 2026-12-22 · Status: accepted (approved by the founder; migration 0025 applied only after a separate approval)

## Context

The first platform admin also owns a shop on DEALER. Decision 0013 kept admin access apart from business membership, so one person can hold both without either changing the other. It gave every admin the same rights, though, with nothing to stop a mistaken removal of the founder and no record of who was given access. The founder wants to appoint more admins later.

## Decision

- `platform_admins.level` is `super` (everything) or `restricted` (looking only). The default is `restricted`. Functions that change something call `app.require_super_admin()`; functions that only read call `app.require_platform_admin()`.
- One super admin can carry `is_founder`. A trigger refuses to remove, demote or move that row, for every role. Deleting the person's account would remove the row, so it is refused too.
- A trigger writes every change of `platform_admins` to `admin_access_log`: who, old and new level, who did it (empty when done by hand), the database role, and the reason in `app.admin_change_reason` when one is set. The log is append-only.
- An authenticator code opens the admin pages for 12 hours, measured from the `amr` claim in Supabase's verified token. After that the code screen comes back. The workspace is not affected.
- The app still can't change `platform_admins`. The management screen comes when a second admin is needed, as definer functions that call `app.require_super_admin()`, refuse changes to the caller's own row, ask for a fresh code, and set the actor and reason. The triggers above then protect and log without further changes.

## Consequences

- Someone who controls the Supabase account can disable a trigger. The founder protection stops mistakes and other admins, not that person, so the Supabase, Vercel, GitHub, Cloudflare and domain accounts need two-step sign-in.
- Handing over the founder role takes a migration that disables `platform_admins_protect_founder` on purpose, and turns it back on.
- An admin's account can't be deleted from Supabase Auth, because the log refers to it. Remove their `platform_admins` row instead; access ends at once. The founder can't be removed even that way.
- If the founder loses their phone, 0013's steps can't remove their row. Delete their authenticator in Supabase Auth instead and end their sessions: every admin page then refuses them until they set up a new one, after their identity is confirmed. Until they do, whoever can sign in to their Google account could set one up first, so secure that account before deleting the authenticator.
