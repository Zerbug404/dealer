# DEALER brand files

The official DEALER logo is the three-layer symbol and the custom "Dealer" wordmark, drawn from the founder's original artwork. Do not change the shapes without the founder's approval.

| File | Use |
| --- | --- |
| `symbol-*`, `wordmark-*`, `lockup-*` | The symbol, the name, and the two together |
| `*-gradient`, `*-gradient-on-dark` | Marketing and presentations. The interface has no gradients (`docs/rules/ui.md`) |
| `*-flat`, `*-black`, `*-white` | One-colour uses |
| `icon-favicon` | Source of `app/favicon.ico` (16, 32 and 48 px) and `public/dealer-mark.png` (120 px) |
| `icon-app` | Source of `app/apple-icon.png` (180 px) |
| `haction/haction-yellow.svg` | The HACTION logo for the website footer, traced from the founder's supplied file, without the descriptor line. The website draws the same shape in `brand-900`, never in yellow |

- On screen, use `Logo` from `src/ui/logo.tsx`. It takes its colour from the design tokens, so a palette change needs no new file.
- Sent emails load `/dealer-mark.png`. Replace its contents if the logo changes, but never move or delete it.
- The teal shades in the flat and gradient files are references, not product colours.
- A store shows its own logo and accent colour, never this one.

Screens with the logo in place: `docs/design/brand/` (1,440 px and 360 px).
