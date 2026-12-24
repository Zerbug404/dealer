# 0027 Public website

Date: 2026-12-24 · Status: built in a pull request at the founder's request; merging and going live need the founder's approval.

## Context

The founder approved the complete website design as the foundation for the real one: headline "A better way to deal.", then "Built for the business behind every business.", the Sell, Buy, Manage and Grow sections, the logo opening, and matching sign-in screens. A future admin panel should be able to manage words, order, brand values and access mode; it is not built now.

## Decision

1. **One content file.** Words, section order, what is switched on, sample figures, links and search text live in `app/(site)/content.ts`. Components only lay them out. A later admin panel can store the same object with drafts and versions.
2. **Access mode.** `site.access` is `pilot`: new businesses write to DEALER ("Request access"). `open` offers account creation, and is only for after open registration is approved. This changes the website's words, not who can sign in.
3. **No plans or prices.** When they are approved they need one source that the website, the app and billing all read. They never go in `content.ts`.
4. **What is always free for buyers** (founder, 24 Dec 2026): ordering, purchase history, supplier connections, asking for business prices, browsing stores, and their own bills. The website promises nothing beyond that.
5. **The opening** is 1.75 seconds, on the first visit only. It is plain script over a page that is already complete and clickable. It does not play with reduced motion, data saving, a link to a section, or when the page took more than 3 seconds to arrive. `/?opening` replays it.
6. **Sign in stays Google only.** The sign-in, business setup and invitation screens got a new frame (`src/ui/auth-frame.tsx`); their forms and rules are unchanged.
7. **CSS modules for the website.** Its large type and layer shapes do not fit the app's utility scale. Colours still come only from tokens (`docs/design/tokens.md`, "Website").
8. **HACTION** appears as "A product of" with its supplied logo. There is no copyright or ownership line until the founder confirms the legal company name.
9. **Search.** `robots.txt` allows everything, because private pages carry a noindex tag, which crawlers must be able to read, or redirect to sign in. The sitemap lists the home, terms and privacy pages; stores join when search listing for them is built.

## Pictures

The sample businesses are invented, and the footer says so. Product pictures are from Amazon Berkeley Objects (CC BY 4.0); photographs are CC BY 2.0 from Flickr. Credits are in the footer under "About the pictures". They are stand-ins until DEALER has its own photographs.
