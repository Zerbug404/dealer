# Email

Every automated email DEALER sends is built from one design system in `src/ui/email/`. No module writes its own HTML.

| File | What it holds |
| --- | --- |
| `tokens.ts` | Colours, light and dark. A test keeps the light ones equal to `app/globals.css` |
| `blocks.ts` | The building blocks: `text`, `section`, `button`, `code`, `summary`, `alert` |
| `layout.ts` | `writeEmail(content, origin)`: header, card, safety notice, footer, HTML and plain text |
| `samples.ts` | Examples for the preview and the tests |

Preview: `pnpm dev`, then open `/dev/emails` (development builds only). Screenshots: `docs/design/email/`.

## Adding an email

1. In the module that owns the event, write a function that returns `EmailContent`: subject, preview line, heading, blocks and the reason the person got it. Pass plain text only; the blocks escape it.
2. One `button` at most. A `summary` for facts and totals, an `alert` only when something needs attention.
3. For codes and account changes, set `security`: what to do if the reader did not expect it.
4. Never put a secret, an internal note, or a trade price the reader may not see in an email. Text typed by strangers stays out of the subject and preview.
5. Test the words, who gets it, and who does not.
6. Send it with `sendEmail` from `src/lib/email.ts`, after the work it reports is saved. A new kind of email gets a line in `senders` there. Count its recipients with `takeEmailAllowance` (`src/lib/email-allowance.ts`): Resend's free plan allows 100 a day for the whole platform. When security emails are built, give them a share of their own and lower the order emails' limit to match, so a flood of orders cannot hold back a security warning.

An email that Resend refuses or does not answer raises an error alert ([decision 0016](decisions/0016-error-alerts.md)), and so does the first one each day that is skipped because the platform's limit is used up. The alert names the reason, never the recipient or the text. An email Resend accepts and then cannot deliver (a bounce) raises none: look in Resend.

## Who emails come from

Machines send from `notify.dealer.lk` through Resend. People write from `dealer.lk` through Hostinger. Keeping them on separate names means neither service's DNS records touch the other's, and trouble with one does not hurt delivery of the other.

| Kind | From | Replies go to |
| --- | --- | --- |
| New orders (built) | `DEALER Orders <orders@notify.dealer.lk>` | `support@dealer.lk` at Hostinger |
| Store opening: a store asks, DEALER answers, an open store changes its name (built) | `DEALER Stores <stores@notify.dealer.lk>` | `support@dealer.lk` |
| Trade requests (built) | `DEALER Trade <trade@notify.dealer.lk>` | `support@dealer.lk` |
| Account security (later) | `DEALER Security <security@notify.dealer.lk>` | The contact address |
| Bills and subscriptions (later) | `DEALER Billing <billing@notify.dealer.lk>` | The contact address, or the seller for a seller's bill |
| Support and business conversations | `DEALER Support <support@dealer.lk>` | The same mailbox |

Replies go to `NEXT_PUBLIC_CONTACT_EMAIL`. Until it is set, emails carry no reply address or help link, and a reply would bounce; set it before turning emails on.

## DNS for dealer.lk

The domain uses Vercel's name servers, so its records are edited in Vercel (Domains, dealer.lk). It was registered through LankaHost, where changing the name servers would take the website and the mailboxes offline. Checked on 22 December 2026: Hostinger's MX, SPF and DKIM are complete, DMARC is `v=DMARC1; p=none`, and `notify.dealer.lk` has no email records yet.

Copy the exact values from each service's own screen; the ones below show what to expect.

| For | Name | Records |
| --- | --- | --- |
| Hostinger mailboxes | `dealer.lk` | Two MX, one SPF (`v=spf1 include:_spf.mail.hostinger.com ~all`), three DKIM CNAMEs named `hostingermail-a`, `-b` and `-c._domainkey` |
| Resend | Names under `notify.dealer.lk` | One DKIM (TXT) on `resend._domainkey.notify.dealer.lk`, and two CNAMEs that carry SPF and bounces: `rsend.notify.dealer.lk` and `send.notify.dealer.lk`, both pointing to names under `forge.rmta.net`. Leave Resend's "Enable receiving" off: it asks for an MX record we do not need |
| Both | `_dmarc.dealer.lk` | One DMARC record. `v=DMARC1; p=none; rua=mailto:dmarc@dealer.lk`, once that alias of the support mailbox exists |

- Keep one SPF record on `dealer.lk`, and do not add Resend to it. Two SPF records on one name break both.
- DMARC on `dealer.lk` also covers `notify.dealer.lk`. After at least a week of real sending, with reports showing that both services pass, move it to `p=quarantine`, then `p=reject`. That stops others from sending as DEALER.

## Turning it on

1. Set `NEXT_PUBLIC_CONTACT_EMAIL` to `support@dealer.lk` in Vercel.
2. Create the Resend account with two-step sign-in, add the domain `notify.dealer.lk` in the Tokyo region, add its records, and wait for "Verified".
3. Leave open and click tracking off for the domain: it rewrites links and records what people do.
4. Create an API key with sending access only, limited to that domain. Put it straight into Vercel as `RESEND_API_KEY`, for Production only, never in a chat or a file.
5. Set `EMAIL_DOMAIN` to `notify.dealer.lk` for Production only, and redeploy.
6. Place a test order, then check the email in Gmail, Outlook and Apple Mail, light and dark. In Gmail, "Show original" must say PASS for SPF, DKIM and DMARC.

## Mail apps

| Mail app | What it gets |
| --- | --- |
| Apple Mail (Mac, iPhone, iPad) | Light and dark versions as designed |
| Outlook.com and Outlook phone apps | Light as designed. Dark: our colours where the app allows them, its own otherwise |
| Outlook on Windows | Tables and Arial, square corners. Dark: the app changes the colours itself |
| Gmail | Light as designed. Dark: the app changes the colours itself and gives senders no control |

The logo sits on its own dark green tile, so it stays readable whatever an app does to the background. Images may be blocked: nothing depends on them, and the name DEALER is text.

These are checked in a browser and by tests. Real Gmail, Outlook and Apple Mail need one test send each once Resend is connected.

The logo is served from `/dealer-mark.png`. Sent emails keep pointing there, so never move or delete that file. It is the official symbol, exported from `assets/brand/icon-favicon.svg`; `assets/brand/README.md` lists the other logo files.

## Planned header, after MVP acceptance

Chosen by the founder on 23 December 2026; not built yet. A dark green (`brand-900`) band across the full width of the card, with the official white wordmark on it, replaces the icon and the typed name DEALER. `writeEmail()` holds the one header, so every email changes together.

- Export the wordmark from `assets/brand/wordmark-white.svg`, shapes unchanged, as a transparent PNG shown 24 px high. Give the file a new address: Gmail may keep showing its saved copy of an old one.
- Set `alt="DEALER"` in white text, so the name still shows on the band when images are blocked.
- In the same update, the new-order email says "1 product · 2 units" instead of "Items: 1", in the summary and the inbox preview line. Two sizes of one product count as one product. The lines from `app.order_by_token` hold what this needs, so no migration.
- `/dealer-mark.png` stays for emails already sent, and the symbol stays for the browser tab and app icon.
- Some apps change colours in dark mode, the band included. Check one real email in Gmail, light and dark, before calling it done.

## What is sent, and what comes later

| Email | When |
| --- | --- |
| New order, to the seller's members | Built (`src/modules/orders/notifications.ts`) |
| New trade request, to the seller's owners | Built (`src/modules/pricing/trade-request-email.ts`) |
| Account security: two-step sign-in changed, admin access changed | First after launch |
| Team invitations | After launch. Links are shared by hand today (decision 0007) |
| Order confirmed and bill, to buyers | When buyers' email addresses are collected. Guests give only a WhatsApp number today |
| Subscription receipts and reminders | With paid plans |
| Verification codes | Only if sign-in ever needs them. Sign-in is with Google, so none are sent |
