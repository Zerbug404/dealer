# 0046 A cart strip, and a checkout that keeps what was typed

Date: 2026-12-28 · Status: built as release 6 of the quality plan. The founder approved the plan and the design on 28 December. The merge needs its own approval. No database change.

## Context

On phones, nothing said what was in the cart while shopping, "Check out" was below the last product, and the way from checkout to the cart was only a small step in the list of steps. Back on the review left checkout instead of returning to the form.

## Decision

1. **A cart strip above the store's menu** on phones and tablets: how many products, the total, "View cart". It shows once something is in the cart, on every page without a bar of its own. The total comes from the server, read once for each set of products, and never on computers, where the strip does not show.
2. **One bar at the bottom of the cart and checkout** with the total and the one action, in place of the store's menu. It takes two rows with large text. An empty cart keeps the menu.
3. **The cart stays a page**, not the panel of the clickable design: it has an address, Back works, and links to it already exist.
4. **"Edit cart" and the Cart step open the cart, and "Back to checkout" returns.** What was typed is kept in the store frame's memory in this tab only. It is never written to browser storage, a reload forgets it, and it is dropped when the order is saved or another person's details are filled in.
5. **Back on the review returns to the details**, by a marked history entry at the same address. The address does not change, because a server action on a changed address could load the page anew and lose the answer to a sent order.
6. **"Back to checkout" always opens the details**, also from the review: the order has just changed.
7. **The order's lines are in the summary on both steps**, and the review card holds the buyer's details only.
8. The cart keeps a separate remove button for each product. The design removes with "fewer" at the minimum, which is many taps away from a large quantity.

## Consequences

- The repeat check of decision 0028 is unchanged: same id, same lookup when checkout opens.
- "Buying for a business?" in the cart follows the seller's switch of decision 0044.
- Quick order and choosing several sizes at once are not part of this.

Pictures: `docs/design/store-cart/`. The sample product photos are from Amazon Berkeley Objects, CC BY 4.0.
