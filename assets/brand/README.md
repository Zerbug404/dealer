# DEALER brand files

The official DEALER logo is the three-layer symbol and the custom "Dealer" wordmark, drawn from the founder's original artwork. Do not change the shapes without the founder's approval.

| File | Use |
| --- | --- |
| `symbol-*`, `wordmark-*`, `lockup-*` | The symbol, the name, and the two together |
| `*-gradient`, `*-gradient-on-dark` | Marketing and presentations. The interface has no gradients (`docs/rules/ui.md`) |
| `*-flat`, `*-black`, `*-white` | One-colour uses |
| `icon-search` | Source of `app/icon.png` (192 px), `app/apple-icon.png` (180 px) and the 48 px size in `app/favicon.ico`, exported without the rounded corners. Search engines cut these icons to a circle, so the whole symbol stays inside one |
| `icon-browser` | Source of `app/icon.svg`, `app/favicon.ico` (16 and 32 px) and `public/assets/icons/` (home screens; the maskable one has more room around the symbol) |
| `icon-favicon` | Source of `public/dealer-mark.png` (120 px), used in emails |
| `icon-app` | The dark green square, for profile pictures |
| `haction/haction-yellow.svg` | The HACTION logo for the website footer, traced from the founder's supplied file, without the descriptor line. The website draws the same shape in `brand-900`, never in yellow |

- On screen, use `Logo` from `src/ui/logo.tsx`. It takes its colour from the design tokens, so a palette change needs no new file.
- Sent emails load `/dealer-mark.png`. Replace its contents if the logo changes, but never move or delete it.
- The teal shades in the flat and gradient files are references, not product colours.
- A store shows its own logo and accent colour, never this one.

Screens with the logo in place: `docs/design/brand/` (1,440 px and 360 px).
