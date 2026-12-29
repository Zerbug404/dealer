# Glossary

| Term | Meaning |
| --- | --- |
| Business | An account for a company. Every business can buy (places orders with other businesses). One that was invited to sell also has a storefront; the others are buying-only businesses. Code name: `business`. |
| Member | A user who belongs to a business with a role: `owner` or `staff`. |
| Owner | Full control of a business: settings, prices, staff, orders. |
| Staff | Can manage products and orders; cannot change settings, price lists, trade access or staff. |
| Platform admin | DEALER staff who can find, suspend and restore businesses. Every action is audited. |
| Storefront / store | The public pages of a business at `/{slug}`. |
| Store state | `none` (buying only), `closed`, `waiting` (asked DEALER to open), `open`, `declined`. Buyers can use a store only while it is open. Separate from suspension. |
| Seller invitation | A Google email a super admin allowed to set up one store. |
| Beta registration | Someone who asked on `/beta` to join the beta. Not an account and not an invitation (decision 0044). |
| Buyer | Anyone ordering from a store: a guest, or a signed-in user acting for their own business or, when they have no active one, for themselves. |
| Guest | A buyer who is not signed in. Identified on an order by name and WhatsApp number. |
| Product | An item a business sells. Has at least one variant. |
| Variant | A sellable version of a product (for example Size L, Black). Holds SKU, barcode, retail price and optional stock. A product without options has one default variant. |
| Price list | A named set of prices a business offers. Every business has a `Retail` list. Others (Reseller, Wholesale, Dealer...) are created by the business. |
| Label | The buyer-facing name of a price list, shown on product cards and in the cart. |
| Trade access | Permission from a seller business for a buyer business to see and order at one price list. Status: requested, approved, declined, revoked. |
| Order | One record of a buyer's request to a seller, created at checkout before WhatsApp opens. Shown as a Sale to the seller and a Purchase to a signed-in buyer. |
| Purchases | The orders a buyer placed while signed in. An order placed for a business is in that business's Purchases; one a person placed for themselves is in Your purchases. An order never moves between them. |
| Order status | `pending`, `confirmed`, `completed`, `declined`, `cancelled`. Only pending orders can be edited. |
| Order link | The buyer-facing order page at `/o/{token}`. The token is long and random. It opens in full for the buyer and the seller's team, and as a short view for anyone else (decision 0030). The seller can replace it. |
| Bill | The numbered document generated from a confirmed order. Called "Invoice" in the interface where the business prefers. |
| Payment | A manually recorded payment against a bill. |
| Analytics event | An anonymous record of a storefront action (visit, product view, add to cart, checkout started, order submitted, order confirmed). No personal data. |
| Demo business | A made-up business for trying DEALER. A *master* is prepared and never changes; a *copy* belongs to one invited person and closes after 14 days. |
| Demo access | A Google email a super admin allowed to open the demos, with an end date. It gives nothing else. |
