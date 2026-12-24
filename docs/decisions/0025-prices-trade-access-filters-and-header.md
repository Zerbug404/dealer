# 0025 Unit prices, business pricing, filters and store header

Date: 2026-12-23 · Status: direction agreed by the founder, for after the MVP is accepted. This is not approval to start building, and nothing is built.

## Context

The founder asked for clear prices per unit, pack and minimum order, better words than "Trade prices", better filters, and a store header with one request button. The reasoning, checks and sketches are in [Storefront cards and cart: assessment](https://claude.ai/artifact/1GsiTxDpfjPm2LReWfPrc1). This continues decision 0021.

A price in DEALER is always for one unit, and quantity, stock, minimum and pack size count the same units. A local check on 2026-12-23 found every calculation correct, from cart to part-paid bill. What is missing is the wording: cards show no unit or minimum, and orders and bills do not store the unit.

## Decision

1. **The large price is always one selling unit**, named beside it: "Rs 10,300 / piece". The smallest order and its total sit under it: "Min 10 pieces: Rs 103,000".
2. **Goods sold only by the carton, box or pack** use that as their selling unit. The carton price is large; the pieces inside and the price per piece are small. This needs a new "pieces in one carton" field.
3. **The same words appear everywhere:** product card, product page, cart, checkout, order message and bill. Orders and bills copy the unit, as they copy the price.
4. **"Trade" is our internal word.** Buyers read "business pricing", or the seller's own list label, such as "Wholesale pricing available". One "Request business pricing" button replaces the Trade prices tab.
5. **The public message is true for the product shown.** It appears only when a list the seller chose to mention has a lower price for it. Each list has one setting: show its name, mention it without the name, or don't mention it.
6. **Sellers see who is asking** before deciding, may ask on WhatsApp, and the buyer gets an email with the answer.
7. **Filters:** a phone sheet that closes on the results, a removable chip for each choice, and separate actions to clear the search, the filters or everything.
8. **Header:** a white DEALER bar with store search, cart and account, above the store's own logo and name.

## Design rules

1. The price per piece inside a carton is worked out for display only. Totals always use the stored price times the quantity.
2. The message is worked out from stored prices, never from a second flag.
3. Visitors never receive amounts, percentages or the name of a list the seller has not made public. Existing lists start on "mention it without the name".
4. A buyer may say which list they want. Only the seller chooses it.
5. The business pricing message stays out of link previews, search data and shared caches.
6. The address, the filter fields and the results always agree.

## Order of work

1. After acceptance, before the first pilot buyers: units and minimums beside prices, the unit saved on orders and bills, the filter sheet and chips, business pricing words and settings, the request button, buyer details for sellers, the answer by email.
2. DEALER bar with search suggestions, request panel, selling by the carton, the number of results on the filter button.
3. By need: a minimum for each price list, quantity discounts.

## Consequences

- Migrations: the unit on order and bill lines, the visibility setting with a store function that returns public names, buyer details for sellers, and later the pieces in a carton.
- `docs/specs/M3-pricing.md` says list labels are never sent to others. That rule changes with step 1 and needs a security review and cross-business tests.
- Orders and bills made before the unit is saved will show quantities without a unit.
- Each step needs its own spec and approval.
