# Browser titles

One rule: **what the page is, then whose it is**, with a middle dot between them.

| Where | Title | State |
| --- | --- | --- |
| Home | `Dealer: B2B Commerce Platform for Importers & Wholesalers` | Done |
| Terms, privacy, not found | `Terms · Dealer` | Done |
| Sign in, invitation, business setup | `Sign in · Dealer`, `Join a business · Dealer`, `Create your business · Dealer` | Done |
| Workspace, account and admin pages | `Orders · Dealer`, `Products · Dealer`, `Your purchases · Dealer`, `... · Dealer admin` | Follow-up: they read `· DEALER` today |
| Order link and its bill | `Your order · Dealer`, `Your bill · Dealer` | Follow-up |
| Store not available | `Store not available · Dealer` | Follow-up |
| A store | `{Store name}`, inner pages `Cart · {Store name}` | Keep: the store's own brand comes first |

- `Dealer` in titles; `DEALER` stays the brand name in text and on the logo.
- A private page's title never holds a customer, a buyer's business, an order or bill number, or an amount. Browser history, shared screens and bookmarks all show titles.
- The follow-up changes only the ending of about 20 `metadata.title` lines, and the tests that read them (`e2e/purchases`, `e2e/store`, `e2e/orders`). It is a separate change so that the website release does not touch the workspace.
