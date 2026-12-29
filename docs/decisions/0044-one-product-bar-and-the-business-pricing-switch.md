# 0044 One bar on the product page, and a switch for business pricing

Date: 2026-12-28 · Status: built as release 5 of the quality plan. The founder approved the plan and the design on 28 December, and asked for the switch after testing the design on a phone. The merge needs its own approval. No database change.

## Context

After adding on a phone there was no clear way to the cart. Two taps on a product with a minimum of 24 put 48 in the cart. Cards sent buyers to products with options through an arrow without words, and a sold-out option was only named after it was picked. "Trade prices available" showed as soon as a second price list existed, and the seller could not turn it off.

## Decision

1. **One bar on the product page for phones and tablets**, in place of the store's menu and as tall. Nothing in the cart: price and Add. This item in the cart: its quantity and "View cart" with the count and total. Only other products in the cart: the cart, price and Add. A product with nothing left to buy keeps the normal menu. Computers have the same controls on the page.
2. **The bar follows the chosen option.** It names it ("Black, 1 m") and adds that one. The design's bar said "Select options" and scrolled to a list with a quantity for each option; that list comes later, with Quick order.
3. **Add becomes the quantity in the cart**, on cards and on the product page. The button says how many it adds, and a second tap can't add the minimum twice. The quantity can be typed and becomes the nearest one the product is sold in. At the smallest quantity, fewer removes the product.
4. **The total in "View cart" comes from the server**, read once for each set of products and only while the button shows. If a price is missing, the button shows the count alone.
5. **"Select options"** is the words on cards of products with options, never built from the seller's own option names. A value is marked "Sold out" when nothing behind it is left: a colour looks at all its sizes, a size at the chosen colour.
6. **Stores say "Business pricing"**, in one slim row under the price and above the product list. A waiting buyer reads "Pricing requested". An approved buyer sees their price and no row. The row never names a price list: that needs its own change to the rules.
7. **The seller's switch, "Invite buyers to ask for business pricing"**, is on Customers, Requests, for owners. Off hides every invitation, and the server refuses new requests. Approved buyers keep their prices, and buyers with a request still see its status. It is stored as `askForPricing` in the storefront settings. A store without the setting counts as on, so nothing changes for a store until its owner decides.

## Consequences

- Turning the switch does not count as styling the storefront in the setup list.
- The cart page's quantity can be typed too, because it uses the same control.
- The privacy page and the terms still say "trade prices". They are legal texts and change with the founder's approval.
- The cart and checkout (release 6) can reuse `CartQuantity`, `useCartTotal` and `PricingRow`.

Pictures: `docs/design/store-product/`. The sample product photos are from Amazon Berkeley Objects, CC BY 4.0.
