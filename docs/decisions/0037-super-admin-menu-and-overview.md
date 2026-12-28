# 0037 The Super Admin menu and Overview

Date: 2026-12-28 · Status: built as release 11 of the quality plan the founder approved on 28 December, moved forward to follow the seller menu. The merge needs its own approval. No database change.

## Context

The admin pages had a row of links in their own header, and opened on the list of businesses. A store waiting to open was one tab away. The seller menu (decision 0036) made one sidebar component that any area can use.

## Decision

1. **One frame, two menus.** `AppFrame` and `UserMenu` in `src/ui/` draw the sidebar, top bar, bottom bar and account menu for both areas. Each area keeps its own list: `workspace-menu.ts` for sellers, `admin-menu.ts` for Super Admin.
2. **The area says what it is.** The sidebar carries a "Super Admin" mark, and the account menu shows the person's real level: super admin or restricted admin.
3. **Groups:** Overview; Sellers: Businesses (with the count of waiting stores), Invitations; Security: Audit log, Admin access (super admins only). Plans, prices and billing are not listed, because they do not exist.
4. **`/admin` is the Overview:** stores waiting to open, longest wait first; the newest open stores; unused invitations. The list of businesses moved to `/admin/businesses`. Old addresses with a tab, search or page go there.
5. **Access is unchanged.** Every page still calls `loadAdmin`, and the database functions check the person, the code and the authenticator again. The menu is not a permission.

## Consequences

- The database functions have no filter for open stores and give 100 rows a call. The Overview reads their pages in one statement, which suits hundreds of businesses. With thousands, add the filter and count to the functions.
