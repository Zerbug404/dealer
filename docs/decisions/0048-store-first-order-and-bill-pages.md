# 0048: The store first on the buyer's order and bill pages

Date: 29 December 2026. Approved by the founder.

Buyers open `/o/{token}` and its bill from WhatsApp. Until now those pages showed no logo at all.

- A bar on top shows the store's logo and name, which open the store, with DEALER's mark on the right. The short DEALER footer from checkout is below (`app/compact-footer.tsx`).
- They appear only around an order the visitor may see (decision 0030). An invalid link, a hidden order and a chat preview still say nothing about the store.
- The logo is read as any store page reads it. When buyers can't open the store, its initials stand in and the name is not a link.
- The bar and footer are left out of print. The printed bill and the PDF are unchanged.
