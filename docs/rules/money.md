# Money and data rules

## Money

- Amounts are integer **cents** in `bigint` columns, with the currency code (`LKR` by default) on the business and on each order and bill.
- Never use floating point for money in TypeScript or SQL. Use the helpers in `src/lib/money.ts` for arithmetic, percentage changes and rounding (round half up to the cent, once, at line level).
- Display on screens: `Rs 12,990` (no decimals when whole, otherwise `Rs 12,990.50`). Display on bills: `LKR 12,990.00`.

## Prices and history

- When an order is submitted, each line copies product name, variant label, SKU, unit price and the price list name. Bills copy seller and buyer details when issued.
- Later edits to products, prices or business details never change existing orders or bills.
- Orders, bills and payments are never hard-deleted.

## Numbers

- Order and bill numbers come from counters on `businesses` (`next_order_no`, `next_bill_no`), incremented in the same transaction under `SELECT ... FOR UPDATE`. Bill numbers have no gaps.

## Time and language

- Store timestamps as `timestamptz` in UTC. Show them in the business's time zone (default `Asia/Colombo`) as `20 Dec 2026, 10:24 AM`.
- All interface text lives in translation files. English only at launch.

## Personal data

- Analytics events never contain names, phone numbers, emails or addresses.
- A business can export its products, buyers and orders. Personal data can be deleted on request without breaking order totals (replace with "Deleted customer").
