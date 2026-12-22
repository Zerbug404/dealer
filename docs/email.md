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

## Mail apps

| Mail app | What it gets |
| --- | --- |
| Apple Mail (Mac, iPhone, iPad) | Light and dark versions as designed |
| Outlook.com and Outlook phone apps | Light as designed. Dark: our colours where the app allows them, its own otherwise |
| Outlook on Windows | Tables and Arial, square corners. Dark: the app changes the colours itself |
| Gmail | Light as designed. Dark: the app changes the colours itself and gives senders no control |

The logo sits on its own dark green tile, so it stays readable whatever an app does to the background. Images may be blocked: nothing depends on them, and the name DEALER is text.

These are checked in a browser and by tests. Real Gmail, Outlook and Apple Mail need one test send each once Resend is connected.

The logo is served from `/email/dealer-mark.png`. Sent emails keep pointing there, so never move or delete that file. It is traced from the founder's reference screen (`assets/brand/dealer-mark.svg`) until the original artwork is available.

## What is sent, and what comes later

| Email | When |
| --- | --- |
| New order, to the seller's members | Built (`src/modules/orders/notifications.ts`) |
| Account security: two-step sign-in changed, admin access changed | First after launch |
| Team invitations | After launch. Links are shared by hand today (decision 0007) |
| Order confirmed and bill, to buyers | When buyers' email addresses are collected. Guests give only a WhatsApp number today |
| Subscription receipts and reminders | With paid plans |
| Verification codes | Only if sign-in ever needs them. Sign-in is with Google, so none are sent |
