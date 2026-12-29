# 0047 Whole photos, level cards and uncut banners

Date: 2026-12-29 · Status: built. The founder asked for it after comparing the store with the approved clickable design on a phone. The merge needs its own approval. No database change.

## Context

The built store differed from the approved design in ways nobody had decided:

- Product photos filled their square edge to edge, so tall and wide products were cut.
- Names were larger than the design and prices smaller. A long name pushed its card's price below the one beside it.
- "from Rs 15,480" could break inside the amount, and "1 kg" between the number and the unit.
- On phones, a banner without a phone picture lost a third of its width, and its button covered the picture.
- On phones 375 to 424 px wide, the category row ended exactly on a whole tile, so nothing showed that it moves.
- On 360 px phones, "Business pricing" no longer fitted beside "WhatsApp" and took a row of its own.

## Decision

1. **Whole photos on white**, centred with a margin, on cards, in the cart and in the product page's small photos.
2. **Cards of one line share their rows** (CSS subgrid): name, brand, price, order sizes and button start at the same height, and a line is only as tall as its fullest card needs. Browsers without subgrid get cards of equal height with the button at the foot.
3. **Type as designed:** names 14 px, prices 18 px (16 px on phones narrower than 375 px, so the unit usually stays beside the price).
4. **Phones show a wide banner whole** (3:1). A separate phone picture keeps its 2:1 frame, and a wide picture beside one stands whole in the middle of that frame. The button text stands under the picture on phones, because no place on a picture we haven't seen is safe to cover. From 640 px the button stays on the picture, bottom left.
5. The owner still chooses every picture, text and link. Nothing about banners is fixed.

## Consequences

- Text inside a wide banner is small on a phone. A phone picture is the way to large text there.
- Store cards must sit in a `grid` list item inside `productGrid`, and keep their six parts in order.

Pictures: `docs/design/store-polish/`. The sample product photos are from Amazon Berkeley Objects, CC BY 4.0.
