# 0007 Invite links

Date: 2026-12-20 · Status: accepted

## Context

M0 adds staff by link, shared by the owner on WhatsApp or by copy and paste. Email invitations come in M4.

## Decision

- A link is `/invite/{token}`, where the token is 32 random bytes in base64url. The database stores only its SHA-256 hash, so a database leak gives no working links, and a link cannot be shown again after it is created.
- A link is for one role (owner or staff) and works once. Staff links expire after 7 days. Owner links expire after 24 hours, because owners cannot be removed in M0 and a leaked owner link would be permanent. Owners can revoke unused links; a revoked link cannot be restored.
- The app role cannot read `token_hash`, so nothing the app selects can be turned back into a working link.
- The person accepting is not a member yet, so accepting runs in `app.accept_invitation`, a security definer function that locks the invitation row, checks it, and adds the membership in one transaction. Opening a link a second time as the person who used it goes to the workspace.
- The invite page shows the business name and role before sign-in through `app.invitation_preview`, only for a link that still works.
- Owners can remove staff (a delete policy on `memberships` limited to staff rows). Owners cannot be removed in M0, so a business always has an owner. Removing someone also revokes every unused link of the business: a member who opens a link does not use it up, so they could otherwise join again with it, even as an owner (found in the MVP security review, 2026-12-22).
- The team list comes from `app.business_members()`, because each person can read only their own `users` row.

## Consequences

A signed-out person's sign-in carries `next=/invite/{token}` through Google and back, so the token appears in Supabase Auth and hosting request logs. The token is single use and short-lived, so we accept this for M0. An owner can have at most 20 unused links at a time.

Anyone holding an unused link can join, which is the point of a link. Short expiry (24 hours for owner links), single use and revoking limit the risk. Changing roles and removing owners wait until there is a need.
