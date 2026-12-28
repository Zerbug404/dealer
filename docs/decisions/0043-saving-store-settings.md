# 0043: Store settings save together, and leaving asks first

Date: 2026-12-28. Status: accepted.

## Context

The Storefront and Checkout forms had one save button at the end of a long page. Typed changes were lost without a word when the owner opened another page, pressed Back or reloaded.

## Decision

- `SaveForm` (`src/ui/save-form.tsx`) shows a bar at the bottom of the screen while something is unsaved, with Undo changes and Save. A form that was never saved shows it too, so the starting settings can be accepted and the Overview step gets done.
- `UnsavedGuard` asks before a link, Back or a workspace search result loses changes. Reload and closing the tab use the browser's own question.
- Next.js has no way to stop Back. The first change therefore adds one history entry for the same page; Back lands on it and the guard asks. After a save the entry is skipped on its own.
- No drafts are stored. Saved means live, as before.

## Consequences

- Code that calls `router.push` from the workspace frame asks `mayLeavePage(href)` first.
- Signing out is not guarded.
- The product form keeps its own question, because it is a panel that closes rather than a page.
