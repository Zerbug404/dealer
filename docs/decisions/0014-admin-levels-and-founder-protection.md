# 0014 Admin levels, a protected founder, and a log of admin access

Date: 2026-12-22 · Status: accepted (approved by the founder; migration 0025 applied only after a separate approval)

## Context

The first platform admin also owns a shop on DEALER. Decision 0013 kept admin access apart from business membership, so one person can hold both without either changing the other. It gave every admin the same rights, though, with nothing to stop a mistaken removal of the founder and no record of who was given access. The founder wants to appoint more admins later.

## Decision

- `platform_admins.level` is `super` (everything) or `restricted` (looking only). The default is `restricted`. Functions that change something call `app.require_super_admin()`; functions that only read call `app.require_platform_admin()`.
- One super admin can carry `is_founder`. A trigger refuses to remove, demote or move that row, for every role. Deleting the person's account would remove the row, so it is refused too.
- A trigger writes every change of `platform_admins` to `admin_access_log`: who, old and new level, who did it (empty when done by hand), the database role, and the reason in `app.admin_change_reason` when one is set. The log is append-only.
- `platform_admins.authenticator_id` names the one authenticator approved for an admin. The admin functions refuse anyone whose account has no finished authenticator, a different one, or a second one. They also check in `auth.sessions` that this authenticator is the one the current session used. Otherwise someone with a stolen session could add their own through Supabase, enter its code, remove it again, and so renew the 12 hours. Ending a session in Supabase ends its admin access at once. Until it is approved, the admin pages answer "Page not found". A change of it is logged as `authenticator_changed`.
- These triggers are `enable always`, so replica mode doesn't skip them. `service_role` loses its default rights on the three admin tables, which 0021 had left in place.
- An authenticator code opens the admin pages for 12 hours, measured from the `amr` claim in Supabase's verified token. After that the code screen comes back. The workspace is not affected.
- The app still can't change `platform_admins`. The management screen comes when a second admin is needed, as definer functions that call `app.require_super_admin()`, refuse changes to the caller's own row, ask for a fresh code, and set the actor and reason. They must also refuse any change of the founder's `authenticator_id`: the trigger allows it, because recovering from a lost phone needs it by hand, and another admin could lock the founder out with it. The triggers above then log without further changes.

## Consequences

- Someone who controls the Supabase account can disable a trigger. The founder protection stops mistakes and other admins, not that person, so the Supabase, Vercel, GitHub, Cloudflare and domain accounts need two-step sign-in.
- Handing over the founder role takes a migration that disables `platform_admins_protect_founder` on purpose, and turns it back on with `enable always trigger`.
- An admin's account can't be deleted from Supabase Auth, because the log refers to it. Remove their `platform_admins` row instead; access ends at once. The founder can't be removed even that way.
- If the founder loses their phone, 0013's steps can't remove their row. Delete their authenticator in Supabase Auth instead and end their sessions: every admin page then refuses them. After their identity is confirmed and they have set up a new one, approve it by updating `authenticator_id`. Someone else who sets one up first gains nothing without that approval.
- Migration 0025 makes no one an admin, and stops if an admin already exists instead of demoting them in silence. Until the founder is added, with separate approval, no one can suspend a business.
- An admin who finds "Page not found" may have an authenticator they did not add, or have lost theirs. End all their sessions and have them secure their Google account, delete every row of theirs in Supabase Auth's authenticators that is not the approved one, and if the approved one is gone, have them set up a new one and approve it.
- Adding an admin by hand: they set up one authenticator at `/account/two-step`, its id is read from `auth.mfa_factors` and confirmed with them by its creation time, and the `platform_admins` row is inserted with it. The management screen must include this approval step.
