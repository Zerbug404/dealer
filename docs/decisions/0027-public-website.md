# 0027 Public website

Date: 2026-12-24 · Status: built in a pull request at the founder's request; merging and going live need the founder's approval.

## Context

The founder approved the complete website design as the foundation for the real one: headline "A better way to deal.", then "Built for the business behind every business.", the Sell, Buy, Manage and Grow sections, the logo opening, and matching sign-in screens. A future admin panel should be able to manage words, order, brand values and access mode; it is not built now.

## Decision

1. **One content file.** Words, section order, what is switched on, sample figures, links and search text live in `app/(site)/content.ts`. Components only lay them out. A later admin panel can store the same object with drafts and versions.
2. **Access mode.** `site.access` is `pilot`: new businesses register on `/beta` ("Get beta access", decision 0044); WhatsApp is only for questions, once `NEXT_PUBLIC_CONTACT_WHATSAPP` is set. `open` offers account creation, and is only for after open registration is approved. This changes the website's words, not who can sign in.
3. **No plans or prices.** When they are approved they need one source that the website, the app and billing all read. They never go in `content.ts`.
4. **What is always free for buyers** (founder, 24 Dec 2026): ordering, purchase history, supplier connections, asking for business prices, browsing stores, and their own bills. The website promises nothing beyond that.
5. **The opening** is 1.75 seconds, each time the home page is opened or refreshed (founder, 24 Dec 2026), and never when moving between pages of the site or going back. It stores nothing in the browser. It is plain script over a page that is already complete and clickable. It does not play with reduced motion, data saving, a link to a section, or when the page took more than 3 seconds to arrive. `/?opening` replays it.
6. **Sign in stays Google only.** The sign-in, business setup and invitation screens got a new frame (`src/ui/auth-frame.tsx`); their forms and rules are unchanged.
7. **CSS modules for the website.** Its large type and layer shapes do not fit the app's utility scale. Colours still come only from tokens (`docs/design/tokens.md`, "Website").
8. **HACTION** appears as "A product of HACTION Business Solutions" with its supplied logo in DEALER's dark green, linked to haction.lk. It is a brand line, not a statement of legal ownership, so the copyright line names only DEALER, and terms and privacy do not use it. The copyright year follows Colombo time by itself.
9. **Search.** `robots.txt` allows everything, because private pages carry a noindex tag, which crawlers must be able to read, or redirect to sign in. Workspace, admin, account and invitation addresses also answer with a noindex header. The sign-in page may be listed, but never with a `next` or `error` in its address, because `next` can hold an invitation. `/beta` joins the sitemap when registration opens. The sitemap lists the home, terms and privacy pages; stores join when search listing for them is built. The preferred address is `https://www.dealer.lk`. Structured data describes an organization, a website and a software platform, and leaves out everything unconfirmed: company, address, ratings and prices.
10. **No industry of its own, and nobody named** (founder, 24 Dec 2026): DEALER is about how businesses trade, not what they trade. The visitor is "Your business"; suppliers are named by what they are (importer, manufacturer, wholesaler), never by an invented company name that could read as a customer. In Sell the visitor can pick the goods the page is shown with (`trades` in `content.ts`); Buy, Manage and Grow follow. Nothing rotates by itself. The sample order comes to the same total for every choice, and a unit test checks it.
11. **Browser titles** read "Page · Dealer", and the home page "Dealer: B2B Commerce Platform for Importers & Wholesalers". Titles never carry a customer, an order number or an amount. This change covers the website, sign-in, invitation, business setup and not-found pages. The rest is listed in `docs/design/browser-titles.md`.
12. **Browser icon.** The official symbol, unchanged, in white on `brand-600`. The former dark green ground almost disappeared in a dark browser. The symbol takes a larger share of the square, so it reads at 16 px. Search engines cut the icon to a circle, so `app/icon.png`, `app/apple-icon.png` and the 48 px favicon keep the whole symbol inside one. Phones get their own sizes through `app/apple-icon.png` and `app/manifest.ts`.

## Pictures

The sample goods in Sell, Buy and Grow are real product photographs (founder, 28 Dec 2026), from several industries so the page never looks like one industry's store. They show no brand name and no face. Sources, licence and changes are in `home/photos/README.md`; the licence (CC BY 4.0) needs the credit in the footer. The first screen has no photographs, and there is no decorative stock: everything else is the product at work or DEALER's own business icons (`home/industry-icon.tsx`). The footer says that products and figures are examples.
