# 0028 Sending a checkout again finds its first order

Date: 2026-12-24 · Status: plan approved by the founder. The database change, the merge and the release each need their own approval.

## Context

An order is saved before its answer reaches the buyer. When the answer was lost (weak signal, a closed tab, a phone that slept), the buyer could not tell, and sending again saved a second order with its own number and a second email to the seller. The checkout only warned about it.

## Decision

1. **Each checkout has a random submission id**, made by the browser on the first send and kept in `localStorage` per store (`dealer:checkout:{storeId}`) until an order is confirmed as saved, for 24 hours at most. Next to it are only the time and the cart lines that were sent. No name, phone number or price.
2. **The database saves the id with the order** (`orders.submission_id`, unique per business) in the same transaction. A lock per id makes a repeat wait for the first send.
3. **A repeat is recognised before everything else**: the Turnstile check, limits, prices and stock. It gives back the saved order as it is now. No second number, email or analytics event.
4. **Orders are never matched by their contents.** Wholesale buyers repeat orders on purpose. The contents are compared only after the id matched, to tell the buyer "saved before your changes".
5. **The id gives away little.** A signed-in person's order is given back only to them. To anyone else, after 24 hours, or once the customer's details were deleted, the answer is only that the id was used. At another store it means nothing. Members of the seller cannot read it (no column grant, as with `session_id`).

## How it is built

`app.submit_order` with seven inputs looks up the id (`app.find_submission`), then calls the six-input function from 0017 and records the id. The six-input function does not change: the previous release keeps working on the new database, and the pricing rules stay in one place. The app itself calls only the seven-input one from this release on, so a later migration can take the app role's right to call the other away.

## Consequences

- A later change to how orders are saved edits the six-input function and leaves the repeat check alone.
- The same person ordering from two phones or browsers still makes two orders.
- If the server stops between saving and emailing, the seller gets no email, as before. The order is in their list.
- If a seller edits a pending order before the buyer's repeat arrives, the buyer is told about an order saved before their changes, and can open it.
- When a person's account is deleted, their own orders become guest orders, so for the rest of the 24 hours the id gives such an order back to whoever has that browser. Accepted: it takes the random id and a deletion on the same day.
- A buyer who was signed out is told that a different account sent an order. The id is kept, so signing in again shows it.
