# 0022 Storefront branding and banners

Date: 2026-12-23 · Status: proposed, waiting for the founder's agreement. For after the MVP is accepted. This is not approval to start building, and nothing is built.

## Context

The founder asked for controlled brand customization: merchants express their identity, and DEALER keeps its layout, type, components and accessibility. The reasoning, tests and drawings are in [Storefront branding and banners: assessment](https://claude.ai/artifact/5zR48wgVXHRipfkrRveSoV). Today a store has six accent presets and up to six banners at 3:1, with an optional 2:1 phone picture. Without one, phones show the middle of the wide picture, and the settings page does not show the seller that result.

## Decision

1. **Merchants choose** a logo, one brand colour, banner pictures with their crop and order, and a few words. **DEALER decides** everything else on the page.
2. **A custom colour is corrected, not refused.** The typed HEX is stored; DEALER works out the button, text-on-button, link, pressed and tint colours so that text always has 4.5:1 contrast. Presets keep their exact values.
3. **Banner frames stay fixed** at 3:1 (2400 × 800 px) and 2:1 on phones (1600 × 800 px). Sellers see both results before saving and can set a focal point.
4. **Crops are stored as numbers.** Editing never changes the original, which is kept in private storage.
5. **Banners never move by themselves.**

## Design rules

1. Store branding applies to store pages only, never to the workspace or DEALER's own brand. The DEALER name in the store footer is neutral.
2. The merchant colour is the one exception to "colours only from tokens". It is validated as a six-digit HEX on the server, and only derived values reach the page.
3. The derived shades are calculated when rendering and not stored.
4. Panels that render outside the store frame (cart panel, option sheet; decision 0021) must carry the store's colours.
5. Errors and warnings keep their own colours and always have words.
6. No custom fonts, custom CSS, second brand colour, video banners or page builder.

## Order of work

1. Before pilot sellers style their stores: phone and desktop preview, focal point, replace, size guidance and warnings, a public page with designer templates, a "1 of 3" counter, reduced motion and keyboard focus fixes.
2. During the pilot: custom colour with a live preview; a typed headline and line of text on banners.
3. When pilot sellers need it: crop, zoom and reset, with private originals.

The work already planned before the pilot in decisions 0019, 0020 and 0021 comes first.

## Consequences

- Steps 1 and 2 need no migration; they extend the validated store settings.
- Step 3 needs a storage migration, a private bucket, cross-business tests and a security review.
- Splitting the accent token into button, text-on-button and link roles touches shared components, so presets need a before and after screenshot check.
- Each step needs its own spec and approval.
