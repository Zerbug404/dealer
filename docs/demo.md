# Demo businesses

Made-up businesses for participants, training and sales. Why it works this way: `docs/decisions/0045-demo-businesses.md`.

| Demo | Shows |
| --- | --- |
| Sunrise Distributors | Groceries by the piece, pack and carton; a trade buyer who is already approved |
| Lanka Tech Imports | Options such as size and colour, packs, low stock; asking for trade prices and approving it |
| Kandy Home Store | A retail shop with one price |
| Ceylon Tools and Supply | Three trade price lists and VAT invoices |
| PackRight Packaging | A manufacturer with minimum quantities; a price request that waits |
| Pinnora Business Studio | Services: no stock, no delivery. Prices are samples |

**The data is synthetic.** Never show it as a real customer, a result or a testimonial. Picture credits: `public/demo/CREDITS.md`.

## Loading

```
DATABASE_ADMIN_URL=postgres://... node scripts/demo/load.mjs   # a local or the development database
node scripts/demo/load.mjs --sql demo.sql                       # one file, for a reviewed run
node scripts/demo/load-hosted.mjs development                   # a hosted project, run by the founder
```

`load.mjs` refuses the live database. `load-hosted.mjs production` is for the founder alone, after a backup and their own yes. It uses the Supabase sign-in of the backup scripts (`docs/backups.md`), asks before it writes, and compares the number of real businesses, products and orders before and after. It sends about 25 parts, which takes a minute or two; if it stops halfway, run it again. Don't run it again while people are opening demos: a copy made at that moment can miss orders (Start again fixes it).

Loading again replaces the masters and leaves people's copies alone.

## Running it

Admin > Demos: give a Google email access for 7 to 90 days, see how much they use it, delete their copies, end access, switch a demo off, or make its store public. An admin can email the invitation when giving access, and send it again later (once in ten minutes for the same end date). The screen says whether the email service took it; Resend shows what was delivered. A person with access and no business of their own lands on `/demo` after signing in.

## Changing a demo

- Catalogue, words, prices and settings: `scripts/demo/stores/`.
- Orders, bills, visits and buyers: `scripts/demo/activity.mjs`. It always makes the same activity from the same input, apart from order links.
- Then load again.
