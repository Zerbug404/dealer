# Design tokens

Brand inputs from the founder: Deep Forest Green `#103B32`, Primary Green `#087F4F`, Background `#F7F8FA`, Primary Text `#17212B`, Geist typography.

## Colour

| Token | Value | Use |
| --- | --- | --- |
| `brand-900` | `#103B32` | Workspace sidebar, dark storefront header |
| `brand-700` | `#06683F` | Primary hover and pressed; text on `brand-50` |
| `brand-600` | `#087F4F` | Primary buttons, active nav, links, focus ring, positive change |
| `brand-50` | `#E8F4EE` | Selected rows, success badges |
| `bg` | `#F7F8FA` | Page background |
| `surface` | `#FFFFFF` | Cards, tables, panels, inputs |
| `muted` | `#EEF0F3` | Skeletons, neutral badges, ghost button hover |
| `border` | `#E4E7EC` | Card and table borders, dividers |
| `border-strong` | `#CDD3DB` | Input borders, hover borders |
| `text` | `#17212B` | Primary text |
| `text-secondary` | `#5B6672` | Labels, descriptions, secondary lines |
| `text-on-brand` | `#FFFFFF` | Text on `brand-900` and `brand-600` |
| `scrim` | `#17212B` at 40% | Backdrop behind dialogs and side panels |
| `warning` / `warning-bg` | `#B54708` / `#FEF3E2` | Pending, low stock |
| `danger` / `danger-bg` | `#C0362C` / `#FDECEB` | Declined, out of stock, destructive |
| `info` / `info-bg` | `#1D5FBF` / `#EAF1FC` | Information notes, some price list badges |

Contrast (WCAG): `text` on `bg` 15.3:1 · white on `brand-600` 5.1:1 · white on `brand-900` 12.4:1 · `text-secondary` on white 5.9:1 · status colours on their backgrounds 4.8 to 5.4:1. `brand-600` on `brand-50` is 4.47:1, so green badges use `brand-700` text.

Store accents: a store colours its buttons, links and active states with one of six accents. Each has `accent` (white text on it and it on white both pass 4.5:1), `accent-strong` (hover, and text on the tint) and `accent-tint`. Layout, type and spacing never change per store.

| Accent | `accent` | `accent-strong` | `accent-tint` | White on accent |
| --- | --- | --- | --- | --- |
| green (default) | `#087F4F` | `#06683F` | `#E8F4EE` | 5.1:1 |
| blue | `#1D5FBF` | `#174C99` | `#EAF1FC` | 6.1:1 |
| violet | `#6A3FC1` | `#55329A` | `#F1ECFA` | 6.8:1 |
| teal | `#0F766E` | `#0B5E58` | `#E6F4F2` | 5.5:1 |
| rose | `#BE123C` | `#9A0F31` | `#FCE9EE` | 6.3:1 |
| amber | `#A4500A` | `#833F08` | `#FBF0E6` | 5.6:1 |

Price list badge colours: Retail uses neutral grey; other lists take, in creation order, one of six fixed hues (green, blue, violet, amber, teal, rose), each as dark text on a light tint that passes 4.5:1. These hues are for the workspace, where an owner compares lists. On store pages a buyer only ever sees their own list, so its label badge is neutral grey: the store's accent colour stays for actions, and the label never reads like a stock status.

## Type

- Geist Sans for interface text; Geist Mono for SKUs, order and bill numbers. Load with `next/font` (`geist` package).
- Tabular figures for all money and counts.

| Token | Size / line height (px) | Use |
| --- | --- | --- |
| `caption` | 12 / 16 | Captions, badge text |
| `small` | 13 / 20 | Table secondary lines |
| `body` | 14 / 20 | Workspace body |
| `body-lg` | 16 / 24 | Storefront body, inputs on phones |
| `title-sm` | 18 / 28 | Card and section titles |
| `value` | 24 / 32 | Stat card values |
| `title` | 30 / 38 | Page titles |
| `display` | 40 / 48 | Storefront hero, desktop only |

Weights: 400 regular, 500 medium, 600 semibold. No 700+.

## Space, shape, elevation, motion

- Spacing scale (px): 4, 8, 12, 16, 20, 24, 32, 40, 48, 64.
- Radius (px): `sm` 6 (inputs, badges) · `md` 8 (buttons) · `lg` 12 (cards, panels) · `xl` 16 (banners) · `full`.
- Aspect ratios: `banner` 3:1 (store banners), `banner-phone` 2:1 (the separate phone picture of a banner).
- Elevation: cards have a 1 px `border`, no shadow. Menus, popovers and the order side panel use `0 8px 24px rgb(16 24 40 / 0.08)`.
- Layout: sidebar 264 px; phone bottom bar 56 px; content max 1,440 px; gutters 24 px desktop, 16 px phone; breakpoints 320 (`xs`, only for very large text, which leaves a phone fewer pixels), 640, 900 (`md`, four products a row), 1,024, 1,280 px. Store bar 60 px on phones, 64 px on computers.
- On store pages DEALER's own marks use `site-logo-ink`, and the WhatsApp mark uses `brand-600`, whatever accent the store chose.
- Motion: 150 ms ease-out for hover and press; 200 ms for panels and menus; disabled under `prefers-reduced-motion`.
- Icons: Lucide, 1.5 px stroke, 20 px in workspace, 22 px on storefronts.

## Website

The public website and the sign-in screens (decision 0027) use tints of the two brand greens and one display font. The workspace does not use them. In stores only the DEALER part of the footer does (decision 0042).

| Token | Value | Use |
| --- | --- | --- |
| `site-ink` / `site-text` / `site-line` | `#0E1F1B` / `#4C5D57` / `#D3DED8` | Text, secondary text, dividers |
| `site-mist` | `#F9FBFA` | The footer |
| `site-pale` / `site-mint` / `site-mint-line` | `#F1F6F3` / `#DDEDE4` / `#A9CBB9` | Light grounds, and dividers on mint |
| `site-layer` / `site-leaf` | `#BFDDCD` / `#9BD3B5` | Back layer of the symbol; accents on dark green |
| `site-forest-2` / `site-forest-3` / `site-on-forest` | `#1B4E43` / `#246354` / `#B9CFC6` | Shapes, dividers and quiet text on `brand-900` |
| `site-logo` / `site-logo-ink` | `#035B5D` / `#023130` | The logo's own teal, in the opening and headers |
| `site-track` | `#4B7864` | Steps of the shared record that have not happened yet |

- Headlines: Archivo, width 106 to 112%, weight 620 to 760 (`src/ui/display-font.ts`). Everything else is Geist.
- Shape: one corner, top right, is much rounder than the others, as in the DEALER symbol.
- Movement: things come forward from behind, up and to the left, once. Nothing moves under `prefers-reduced-motion`.

## Formats

- Money: `Rs 12,990` on screens; `LKR 12,990.00` on bills.
- Dates: `20 Dec 2026, 10:24 AM` (Asia/Colombo by default).
- Phone: `+94 77 345 6789`.

## Email

Emails use the same light colours, sizes and spacing (`docs/email.md`), with system fonts because most mail apps do not load Geist. Mail apps that follow the reader's dark setting get these values; the website has no dark mode.

| Token | Dark value in emails |
| --- | --- |
| `bg` / `surface` / `muted` / `border` | `#10161C` / `#1A222B` / `#26303B` / `#33404D` |
| `text` / `text-secondary` | `#EDF0F3` / `#A9B4BF` |
| `brand-600` (buttons) / `brand-700` (links, success) / `brand-50` | `#087F4F` / `#6FD3A5` / `#17382C` |
| `warning` / `warning-bg` | `#F6B766` / `#3A2A14` |
| `danger` / `danger-bg` | `#F59A92` / `#40211F` |
| `info` / `info-bg` | `#93BBF5` / `#1A2C47` |

## Status colours

Pending: warning · Confirmed: brand · Completed: neutral grey · Declined: danger · Cancelled: grey outline.
