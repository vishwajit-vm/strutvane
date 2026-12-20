# Strata: the official Strutvane design (spec)

- **Status:** Draft spec, 2026-12-21. Ready to build. The default switch waits for [ADR-0024](../adr/0024-strata-becomes-the-default-design.md) (Proposed) and [RFC-0028](../rfcs/0028-design-strata-and-default-switch.md) (Draft).
- **Package:** `@strutvane/design-strata` (repo `vishwajit-vm/strutvane-design-strata`, not created yet).
- **Plan:** [strata-plan.md](strata-plan.md).
- **Guiding words:** **bold, clear, clean.** When a choice is unclear, pick the option that is bolder in shape, clearer to read, and cleaner on the screen.

This file is written for the agent (or person) who builds the package. Follow it literally. Where this spec and the `@strutvane/ui` design contract disagree, **the contract wins** and this spec is wrong: report it.

Values marked *(unverified)* were not checked against a source on 2026-12-21. Check them before you rely on them.

---

## 1. Name and idea

**Strata** means layers. The look is built from stacked layers of paper and ink:

- outlined paper cards sit on a warm cream ground;
- each card casts a hard, offset, unblurred "slab" shadow, like a sheet of card on top of another;
- when you point at something, it lifts one layer up; when you press, it presses flat.

The name sounds professional, it is short, and it pairs well with Strutvane. The lead chose it on 2026-12-21.

**Where it comes from.** Strata is the project lead's own portfolio design (<https://vishwajit-labs-web.vercel.app/>), turned into a design system for business admin screens. The coordinator and this author studied the live site's CSS on 2026-12-21. The docs site already uses an early version of this look (strutvane-docs `src/styles/docs.css`, "the portfolio design", live since 2026-11-30). Strata makes that look official and gives it one source of truth.

**Personality.** Confident, friendly and honest. Thick outlines and flat colour say "this is a tool, and it is solid". The motion is springy but short. It never gets in the way of work.

**The one-line description** (installer, package.json, catalogue):

> Bold, clear and clean: ink outlines and paper layers (recommended).

### 1.1 How Strata differs from Crisp and Vivid

| | **Strata** (new default) | **Crisp** | **Vivid** |
|---|---|---|---|
| Feel | bold, clear, clean, a little playful | quiet, minimal, business-first | colourful, soft, roomy |
| Page | warm cream `#f4efe6` | cool off-white `#f7f7f8` | faintly tinted white |
| Edges | **2 px ink outlines** on every card and control | 1 px hairlines | hairlines and soft shadows |
| Shadows | **hard offset slabs, no blur** (`3px 3px 0`, `6px 6px 0`) | almost none | large blurred shadows |
| Shape | pills for controls, 22 px cards | 6 px corners | large rounded cards |
| Headings | **Bricolage Grotesque 800**, tight tracking | Inter | Plus Jakarta Sans |
| Accent | orange (`--brand-hue` 38), ink text on it | cobalt (272), white text | indigo-violet gradient |
| Motion | springy lift and press, short and purposeful | near none | gentle fades |
| Best for | most apps; the Strutvane brand look | very dense back-office data | analytics, customer dashboards |

Crisp and Vivid stay available and supported. Strata only takes over the **default** slot (§13 and ADR-0024).

---

## 2. The contract Strata must satisfy (read before you write code)

Strata is a design for `@strutvane/ui` (0.5.x on 2026-12-21). It must satisfy the same contract as Crisp and Vivid. Sources: ui `docs/design-contract.md`, ui `src/design/tokens.ts`, `src/design/slots.ts`, `src/design/define-design.ts`, `src/testing/*` (all on ui `origin/main` 1214046), and Crisp's package on `origin/main` 5a7891e.

### 2.1 `defineDesign()` input (all required unless marked)

```ts
defineDesign({
  name: 'strata',                      // also the CSS hook [data-sv-design="strata"]
  description: 'Bold, clear and clean: ink outlines and paper layers.',
  tokens: { light: strataLight, dark: strataDark },   // ThemeTokens: { color: 28 roles, shadow: { sm, pop } }
  scale: strataScale,                  // ScaleTokens: 10 size roles
  defaults: STRATA_DEFAULTS,           // { brandHue: 38, radius: '22px', density: 1 }
  fonts: STRATA_FONTS,                 // { sans, mono, faces? }
  shell: { Shell, Sidebar, TopBar, AuthLayout, PageHeader },
  skins: { Button, Input, Textarea, Select, Checkbox, Field, Card, Badge, Alert,
           Table, Dialog, Popover, Toast, Chip, Skeleton, Icon },
  chartPalette: strataChartPalette,    // ≥ 4 colours per theme; Strata uses 7
  illustrations: { Empty, NotFound, Forbidden, Error },
  stylesheet: STRATA_STYLESHEET,       // CSS text; colours only through var(--sv-*)
})
```

### 2.2 The 28 colour roles (both themes, every one required)

`bg, surface, surfaceSubtle, surfaceMuted, fg, fgMuted, border, input, accent, accentHover, accentFg, accentSubtle, accentText, ring, danger, dangerHover, dangerFg, dangerSubtle, dangerText, success, successSubtle, successText, warning, warningSubtle, warningText, overlay, mark, markFg`.

- Each becomes `--sv-<kebab-name>` (`surfaceSubtle` → `--sv-surface-subtle`).
- Allowed value forms: `#hex`, `rgb()`/`rgba()`, `oklch()`. In `oklch()` the hue may be `var(--brand-hue)` or `calc(var(--brand-hue) + N)`. Nothing else (no `color-mix`, no other `var()`).
- Each theme also has `shadow.sm` and `shadow.pop` → `--sv-shadow-sm`, `--sv-shadow-pop`. Shadows may hold colour literals.
- Chart colours become `--sv-chart-1` … `--sv-chart-N`.

### 2.3 The 10 size roles

`radiusSm, radiusMd, radiusLg` (must use `var(--radius)`), `controlHeight, rowHeight` (must use `var(--density)`), `space, sidebarWidth, fontSizeSm, fontSize, fontSizeLg`. Values: `Npx`, `Nrem`, `calc(…)` or `var(…)`. They become `--sv-radius-sm` and so on. The compact-rows toggle multiplies control and row height by 0.8 for you.

Fonts become `--sv-font-sans` (always `var(--font-sans)`, defaulting to `fonts.sans`) and `--sv-font-mono`.

### 2.4 The four public override tokens (decision #31)

`--brand-hue`, `--font-sans`, `--radius`, `--density`. Strata's defaults: hue **38**, radius **22px**, density **1**. The conformance kit checks that each one changes `--sv-accent`/`--sv-accent-text`/`--sv-ring` (hue), `--sv-font-sans`, the radii and the heights, **and** that the stylesheet reads them (`var(--sv-accent`, `var(--sv-font-sans`, `var(--sv-radius-`, `var(--sv-control-height`/`var(--sv-row-height`).

### 2.5 Conformance rules Strata must pass (`designConformance()`)

1. every slot present, every token well formed;
2. every pair in `CONTRAST_PAIRS` meets WCAG AA in light and dark, **at every brand hue 0–345° in 15° steps** (because Strata's accent follows `--brand-hue`);
3. **no hard-coded colours** outside `src/tokens.ts`: not in the stylesheet, not in `fonts.faces`, not in any file under `src/` (hex, any colour function including `color-mix(`, Tailwind palette classes, the 148 named colours). Only `var(--sv-…)`, `currentColor`, `transparent`;
4. each public override token changes the rendered result;
5. no fixed width above 375 px in the stylesheet (use `min()`/`clamp()`);
6. axe finds 0 violations and the page never scrolls sideways, on the reference screens (sign-in, list, empty list, delete confirmation, form with errors, record, record with related list, command palette, shortcuts help).

### 2.6 What this means for Strata (important)

The contract has **no extra colour roles**. Strata needs more than the 28 roles (pastels, an outline colour, a slab colour). It solves this **without any change to ui**:

- **Pastels are the chart palette.** Series 2–7 are lilac, mint, sky, peach, rose and butter. The stylesheet reads them as `var(--sv-chart-2)` … `var(--sv-chart-7)`. They are Strata's category colours, which is also what a chart series is.
- **Outline, slab and display accent are derived variables.** The stylesheet defines `--strata-*` custom properties per theme that point at roles (`--strata-outline: var(--sv-fg)`), never at literals. That passes rule 3.
- **Ink on a pastel** uses `var(--sv-mark-fg)` (ink in both themes; the `mark` role is butter in both themes).

RFC-0028 §6 proposes an *optional* ui addition (named extra colours that the kit contrast-checks). Strata does **not** depend on it. Build with the approach above.

### 2.7 Package shape (mirror Crisp)

```text
strutvane-design-strata/
  package.json            see §2.8
  README.md  DESIGN.md  CHANGELOG.md  CLAUDE.md  LICENSE  RELEASE-READINESS.md
  scripts/build-css.mjs        writes dist/strata.css (designStylesheet) and dist/fonts.css
  scripts/build-tokens-css.mjs writes dist/tokens.css (plain --strata-* literals for the docs site, §12)
  src/index.ts            public exports only
  src/design.ts           createStrata(), strata, StrataOptionsError
  src/tokens.ts           THE ONLY FILE WITH COLOUR LITERALS
  src/fonts.ts            STRATA_FONTS (stacks + fallback @font-face in faces)
  src/fonts.css           @fontsource imports
  src/motion.ts           STRATA_MOTION (durations, easings) + keyframe CSS (no colours)
  src/tilt.ts             usePointerTilt() for the few places tilt is allowed (§7.6)
  src/icons.ts            STRATA_ICONS (Tabler), STRATA_ICON_NAMES
  src/illustrations.tsx   BrandMark, EmptyArt, NotFoundArt, ForbiddenArt, ErrorArt
  src/flourish/blocks.tsx the optional "blocks" flourish (lazy, opt-in, §7.7)
  src/shell/              shell.tsx (Shell, TopBar, PageHeader), sidebar.tsx, auth-layout.tsx
  src/skins/              button.tsx, fields.tsx, surfaces.tsx, overlays.tsx, icon.tsx
  src/styles/             base.ts, shell.ts, controls.ts, surfaces.ts, parts.ts, screens.ts, motion.ts, index.ts
  test/                   conformance, tokens (contrast incl. Strata's own pairs), stylesheet, skins,
                          shell, screens, csp, package, types.test-d.ts, motion (reduced-motion rules)
```

### 2.8 `package.json` essentials

```jsonc
{
  "name": "@strutvane/design-strata",
  "description": "Strata: the official Strutvane admin design. Bold, clear and clean: ink outlines, paper layers, hard offset shadows and springy motion, light and dark, for the @strutvane/ui Design contract.",
  "type": "module",
  "sideEffects": ["*.css"],
  "exports": {
    ".":            { "types": "./dist/index.d.mts", "default": "./dist/index.mjs" },
    "./flourish":   { "types": "./dist/flourish.d.mts", "default": "./dist/flourish.mjs" },
    "./strata.css": { "types": "./dist/css.d.mts", "default": "./dist/strata.css" },
    "./fonts.css":  { "types": "./dist/css.d.mts", "default": "./dist/fonts.css" },
    "./tokens.css": { "types": "./dist/css.d.mts", "default": "./dist/tokens.css" },
    "./package.json": "./package.json"
  },
  "files": ["dist", "README.md", "DESIGN.md", "CHANGELOG.md", "LICENSE"],
  "engines": { "node": ">=24.3" },
  "dependencies": {
    "@fontsource-variable/bricolage-grotesque": "5.3.0",
    "@fontsource-variable/inter": "5.3.0",
    "@fontsource/geist-mono": "5.3.0",
    "@tabler/icons-react": "3.52.0"
  },
  "peerDependencies": { "@strutvane/ui": "^0.5.0", "react": "^19.2.0" },
  "strutvane": {
    "kind": "design",
    "id": "strata",
    "displayName": "Strata",
    "description": "Bold, clear and clean: ink outlines and paper layers (recommended).",
    "category": "design",
    "tags": ["design", "default", "bold", "clear", "light", "dark"],
    "compat": "^0.5.0",
    "docs": "https://github.com/vishwajit-vm/strutvane-design-strata#readme"
  }
}
```

Dev dependencies, scripts, `devEngines`, `publishConfig` and `allowScripts`: copy Crisp's exactly (same versions), then let `strutvane-tooling` sync own the shared files. The versions above are the ones Crisp and the docs site use on 2026-12-21 (checked in their package.json files). Crisp's `"default"` tag moves to Strata only when ADR-0024 is accepted; until then Strata's tags omit `default`.

### 2.9 Public API (exports of `src/index.ts`)

| Export | What |
|---|---|
| `strata: Design` | the ready design (`createStrata()`) |
| `createStrata(options?: StrataOptions): Design` | build with options; throws `StrataOptionsError` listing every problem (fail closed) |
| `StrataOptions` | `{ icons?: Record<string, IconComponent>; flourish?: 'none' \| 'blocks'; tilt?: boolean }` (defaults: no extra icons, `'none'`, `true`) |
| `StrataOptionsError` | `problems: readonly string[]` |
| `STRATA_DEFAULTS`, `strataLight`, `strataDark`, `strataScale`, `strataChartPalette` | the tokens (frozen) |
| `STRATA_FONTS` | font stacks and fallback faces |
| `STRATA_MOTION` | `{ duration: {…}, easing: {…} }` (frozen numbers and strings, for apps that animate their own pages) |
| `STRATA_STYLESHEET` | the CSS text |
| `STRATA_ICONS`, `STRATA_ICON_NAMES`, `StrataIconComponent`, `StrataIconProps` | icons |
| `BrandMark`, `EmptyArt`, `NotFoundArt`, `ForbiddenArt`, `ErrorArt` | illustrations |

`@strutvane/design-strata/flourish` exports `Blocks` (the physics flourish, §7.7). It is a separate entry so the main bundle never carries it.

TSDoc on every export: what, why, an example. `createStrata` validation: unknown option keys, a non-boolean `tilt`, a `flourish` outside `'none' | 'blocks'`, and bad icon names (same rule as Crisp) are each a problem line.

---

## 3. Colour

### 3.1 The palette (from the portfolio)

| Name | Hex | Use |
|---|---|---|
| cream | `#f4efe6` | the page ground (light) |
| paper | `#fffdf8` | cards, inputs' container, nav (light) |
| ink | `#15130f` | text, outlines, slab shadows (light); the dark page |
| ink2 | `#3b3832` | control outlines (light) |
| muted | `#6f6a62` on the portfolio; Strata uses `#625d55` for more contrast | secondary text |
| orange | `#ff5b1f` (OKLCH 0.6835 0.21 38) | the brand: hover fill, squiggle, highlights |
| lilac `#b9a6ff`, mint `#9fe8c8`, sky `#9fd0ff`, peach `#ffb59a`, rose `#ff8fb1`, butter `#ffe07a` | | category colours, chips, card bands, hover fills |

### 3.2 Three decisions you must understand

1. **Ink text on orange, never white.** White on `#ff5b1f` is only 3.1:1: it fails WCAG AA for normal text. Ink on orange is 5.98:1. So every orange button carries ink text. This also looks bolder.
2. **The resting button is a slightly deeper orange.** The contract needs the accent to reach 3:1 against the card surface **at every brand hue**, not only at orange. The portfolio's `#ff5b1f` (L 0.6835) fails that at teal hues (2.28:1). Strata's `accent` is `oklch(0.62 0.17 h)`, which is `#d8582e` at hue 38 and passes every hue (worst 3.05:1). The **exact portfolio orange** is `accentHover`, so a button lights up to `#ff5b1f` while it lifts. That keeps the portfolio's colour on screen exactly when the eye is on it. (Open question 1 asks the lead whether this trade is acceptable.)
3. **Orange text is darker than orange fills.** `#ff5b1f` on cream is 2.71:1, which fails even the 3:1 large-text rule. So orange *words* (links, the highlighted word in a headline) use `accentText` (`#a13a16` at hue 38, 5.85:1 on cream) in light, and the bright orange only in dark (5.98:1 on the ink page).

### 3.3 Dark mode ("ink paper")

The portfolio has no dark mode; the admin needs one. Strata's dark mode keeps the idea of outlined layers on a ground, with the values flipped:

- the **ground** is ink `#15130f` (same as the docs site's dark page), cards are a warm step up (`#1f1c17`);
- **text** is cream `#f4efe6`;
- **outlines** are chalk (`fgMuted` `#ada596`, 6.95:1 on cards): bright enough to draw the shape, calmer than full cream across a dense screen;
- **slabs** are a warm graphite (`border` `#4a453c`). A black slab on an ink page would be invisible (the docs site uses `#000` today and the slab disappears); graphite keeps the "sheet on a sheet" cue without glare;
- **hover slabs turn orange** (the bright accent), as on the docs site, so "this lifts" is still obvious;
- **pastels shrink**: in dark, pastels appear only as small chips, 6 px card bands and dots, always with ink text, never as large fills (they would glare on a dark screen).

Why not a straight inversion (cream outlines and cream slabs)? On a dense screen, every card and control would carry a bright cream edge plus a bright cream slab: too loud for daily work. Chalk outlines and graphite slabs keep the shapes and keep the screen calm. Check this in a browser during the build (plan task B12) and report if it looks wrong.

### 3.4 Strata's token values (`src/tokens.ts`)

Values in `oklch(… var(--brand-hue))` follow the app's brand hue; the hex after the arrow is the value at Strata's default hue 38.

| Role | CSS property | Light | Dark |
|---|---|---|---|
| `bg` | `--sv-bg` | `#f4efe6` | `#15130f` |
| `surface` | `--sv-surface` | `#fffdf8` | `#1f1c17` |
| `surfaceSubtle` | `--sv-surface-subtle` | `#f9f5ee` | `#27231d` |
| `surfaceMuted` | `--sv-surface-muted` | `#ece5d8` | `#322d26` |
| `fg` | `--sv-fg` | `#15130f` | `#f4efe6` |
| `fgMuted` | `--sv-fg-muted` | `#625d55` | `#ada596` |
| `border` | `--sv-border` | `#ddd5c6` | `#4a453c` |
| `input` | `--sv-input` | `#3b3832` | `#8f887b` |
| `accent` | `--sv-accent` | `oklch(0.62 0.17 var(--brand-hue))` → `#d8582e` | `oklch(0.62 0.17 var(--brand-hue))` → `#d8582e` |
| `accentHover` | `--sv-accent-hover` | `oklch(0.6835 0.21 var(--brand-hue))` → `#ff5b1f` | `oklch(0.6835 0.21 var(--brand-hue))` → `#ff5b1f` |
| `accentFg` | `--sv-accent-fg` | `#15130f` | `#15130f` |
| `accentSubtle` | `--sv-accent-subtle` | `oklch(0.955 0.03 var(--brand-hue))` → `#ffeae2` | `oklch(0.3 0.06 var(--brand-hue))` → `#472216` |
| `accentText` | `--sv-accent-text` | `oklch(0.49 0.145 var(--brand-hue))` → `#a13a16` | `oklch(0.8 0.12 var(--brand-hue))` → `#ffa285` |
| `ring` | `--sv-ring` | `#15130f` | `#ffe07a` |
| `danger` | `--sv-danger` | `#b3261e` | `#c9302a` |
| `dangerHover` | `--sv-danger-hover` | `#9a1f18` | `#b02822` |
| `dangerFg` | `--sv-danger-fg` | `#fffdf8` | `#fffdf8` |
| `dangerSubtle` | `--sv-danger-subtle` | `#ffe4df` | `#3d1613` |
| `dangerText` | `--sv-danger-text` | `#9f2219` | `#ffa196` |
| `success` | `--sv-success` | `#1f9d55` | `#30a46c` |
| `successSubtle` | `--sv-success-subtle` | `#dcf5e9` | `#12382a` |
| `successText` | `--sv-success-text` | `#0b6b3e` | `#8ee6bb` |
| `warning` | `--sv-warning` | `#e0a100` | `#e5a000` |
| `warningSubtle` | `--sv-warning-subtle` | `#fff0bd` | `#45360a` |
| `warningText` | `--sv-warning-text` | `#6e4700` | `#ffe39a` |
| `overlay` | `--sv-overlay` | `rgb(21 19 15 / 0.45)` | `rgb(0 0 0 / 0.6)` |
| `mark` | `--sv-mark` | `#ffe07a` | `#ffe07a` |
| `markFg` | `--sv-mark-fg` | `#15130f` | `#15130f` |


### 3.4.1 Chart palette (`strataChartPalette`), which is also Strata's pastel set

| Series | CSS property | Name | Light | Dark |
|---|---|---|---|---|
| 1 | `--sv-chart-1` | brand | `oklch(0.62 0.17 var(--brand-hue))` → `#d8582e` | `oklch(0.6835 0.21 var(--brand-hue))` → `#ff5b1f` |
| 2 | `--sv-chart-2` | lilac | `#b9a6ff` | `#b9a6ff` |
| 3 | `--sv-chart-3` | mint | `#9fe8c8` | `#9fe8c8` |
| 4 | `--sv-chart-4` | sky | `#9fd0ff` | `#9fd0ff` |
| 5 | `--sv-chart-5` | peach | `#ffb59a` | `#ffb59a` |
| 6 | `--sv-chart-6` | rose | `#ff8fb1` | `#ff8fb1` |
| 7 | `--sv-chart-7` | butter | `#ffe07a` | `#ffe07a` |


**Shadows** (`shadow.sm`, `shadow.pop`; they may hold literals because they are tokens):

| Token | Light | Dark |
|---|---|---|
| `shadow.sm` → `--sv-shadow-sm` | `3px 3px 0 #15130f` | `3px 3px 0 #4a453c` |
| `shadow.pop` → `--sv-shadow-pop` | `6px 6px 0 #15130f` | `6px 6px 0 #4a453c` |

**Defaults:** `STRATA_DEFAULTS = { brandHue: 38, radius: '22px', density: 1 }`.

### 3.5 Contrast proof

Computed on 2026-12-21 with ui's own colour maths (`src/design/color.ts`: OKLCH → linear sRGB clamped to gamut → WCAG luminance), over all 24 brand hues (0–345° in 15° steps). "Worst hue" is shown only when the ratio changes with the hue. Rows marked "ui kit" are the contract's `CONTRAST_PAIRS`; rows marked "Strata" are extra pairs that Strata's own `test/tokens.test.ts` must check, because the kit does not know about them. Every row passes (the one light-mode number under 3:1, `accentHover` on `bg`, shows why light mode uses `accentText` for orange words; that pair is dark-only).

| Text or mark | On | Needs | Light (38°) | Light, worst hue | Dark (38°) | Dark, worst hue | Checked by |
|---|---|---|---|---|---|---|---|
| `fg` | `bg` | 4.5:1 | 16.20 | — | 16.20 | — | ui kit |
| `fg` | `surface` | 4.5:1 | 18.25 | — | 14.83 | — | ui kit |
| `fg` | `surfaceSubtle` | 4.5:1 | 17.07 | — | 13.64 | — | ui kit |
| `fg` | `surfaceMuted` | 4.5:1 | 14.81 | — | 11.91 | — | ui kit |
| `fg` | `accentSubtle` | 4.5:1 | 15.99 | 15.93 at 15° | 12.16 | 11.48 at 195° | ui kit |
| `fgMuted` | `bg` | 4.5:1 | 5.70 | — | 7.60 | — | ui kit |
| `fgMuted` | `surface` | 4.5:1 | 6.42 | — | 6.95 | — | ui kit |
| `fgMuted` | `surfaceSubtle` | 4.5:1 | 6.01 | — | 6.40 | — | ui kit |
| `accentFg` | `accent` | 4.5:1 | 4.74 | 4.66 at 345° | 4.74 | 4.66 at 345° | ui kit |
| `accentFg` | `accentHover` | 4.5:1 | 5.98 | 5.86 at 285° | 5.98 | 5.86 at 285° | ui kit |
| `accentText` | `surface` | 4.5:1 | 6.59 | 5.26 at 195° | 8.69 | 8.57 at 15° | ui kit |
| `accentText` | `bg` | 4.5:1 | 5.85 | 4.67 at 195° | 9.49 | 9.37 at 15° | ui kit |
| `accentText` | `accentSubtle` | 4.5:1 | 5.77 | 4.74 at 195° | 7.13 | 7.06 at 15° | ui kit |
| `dangerFg` | `danger` | 4.5:1 | 6.43 | — | 5.24 | — | ui kit |
| `dangerFg` | `dangerHover` | 4.5:1 | 8.00 | — | 6.51 | — | ui kit |
| `dangerText` | `surface` | 4.5:1 | 7.60 | — | 8.72 | — | ui kit |
| `dangerText` | `dangerSubtle` | 4.5:1 | 6.41 | — | 8.16 | — | ui kit |
| `successText` | `surface` | 4.5:1 | 6.48 | — | 11.47 | — | ui kit |
| `successText` | `successSubtle` | 4.5:1 | 5.74 | — | 8.73 | — | ui kit |
| `warningText` | `surface` | 4.5:1 | 8.06 | — | 13.51 | — | ui kit |
| `warningText` | `warningSubtle` | 4.5:1 | 7.20 | — | 9.36 | — | ui kit |
| `markFg` | `mark` | 4.5:1 | 14.31 | — | 14.31 | — | ui kit |
| `ring` | `surface` | 3:1 | 18.25 | — | 13.10 | — | ui kit |
| `ring` | `bg` | 3:1 | 16.20 | — | 14.31 | — | ui kit |
| `input` | `surface` | 3:1 | 11.49 | — | 4.83 | — | ui kit |
| `accent` | `surface` | 3:1 | 3.85 | 3.05 at 195° | 4.33 | 4.26 at 345° | ui kit |
| `chart1` | `surface` | 3:1 | 3.85 | 3.05 at 195° | 5.47 | 5.36 at 285° | ui kit |
| `fgMuted` | `surfaceMuted` | 4.5:1 | 5.21 | — | 5.59 | — | Strata |
| `fg` | `dangerSubtle` | 4.5:1 | 15.39 | — | 13.86 | — | Strata |
| `fg` | `successSubtle` | 4.5:1 | 16.15 | — | 11.28 | — | Strata |
| `fg` | `warningSubtle` | 4.5:1 | 16.30 | — | 10.27 | — | Strata |
| `input` | `bg` | 3:1 | 10.20 | — | 5.28 | — | Strata |
| `fg` | `surface` | 3:1 | 18.25 | — | 14.83 | — | Strata: outline (light) / ink |
| `fgMuted` | `surface` | 3:1 | 6.42 | — | 6.95 | — | Strata: outline (dark) |
| `fgMuted` | `bg` | 3:1 | 5.70 | — | 7.60 | — | Strata: outline (dark) |
| `success` | `surface` | 3:1 | 3.44 | — | 5.38 | — | Strata: status dot |
| `accentText` | `bg` | 3:1 | 5.85 | 4.67 at 195° | 9.49 | 9.37 at 15° | Strata: display accent (light) |
| `accentHover` | `bg` | 3:1 | 2.71 | 2.03 at 195° | 5.98 | 5.86 at 285° | Strata: display accent (dark) |
| `markFg` | `chart2` | 4.5:1 | 8.80 | — | 8.80 | — | Strata: ink on pastel |
| `markFg` | `chart3` | 4.5:1 | 13.12 | — | 13.12 | — | Strata: ink on pastel |
| `markFg` | `chart4` | 4.5:1 | 11.43 | — | 11.43 | — | Strata: ink on pastel |
| `markFg` | `chart5` | 4.5:1 | 10.89 | — | 10.89 | — | Strata: ink on pastel |
| `markFg` | `chart6` | 4.5:1 | 8.67 | — | 8.67 | — | Strata: ink on pastel |
| `markFg` | `chart7` | 4.5:1 | 14.31 | — | 14.31 | — | Strata: ink on pastel |

`test/tokens.test.ts` must recompute every row above with `contrastRatio` from `@strutvane/ui/design` (or the kit's exported `checkContrast` for the ui rows) and fail below the minimum. Keep this table and the test in step: if you change a value, re-run and paste the new numbers here in the same PR.

### 3.6 Derived variables (in the stylesheet, no literals)

Declared once per theme in `src/styles/base.ts`:

```css
[data-sv-design="strata"] {
  --strata-outline: var(--sv-fg);            /* card and control edges */
  --strata-slab: var(--sv-fg);               /* offset shadow colour at rest */
  --strata-slab-hover: var(--sv-fg);         /* offset shadow colour while lifted */
  --strata-on-pastel: var(--sv-mark-fg);     /* ink, in both themes */
  --strata-display-accent: var(--sv-accent-text);   /* orange words in headings */
  --strata-hover-fill: var(--sv-mark);       /* butter: ghost buttons, nav links, rows of lists that are links */
  --strata-lilac: var(--sv-chart-2);  --strata-mint: var(--sv-chart-3);  --strata-sky: var(--sv-chart-4);
  --strata-peach: var(--sv-chart-5);  --strata-rose: var(--sv-chart-6);  --strata-butter: var(--sv-chart-7);
}
[data-sv-design="strata"][data-sv-theme="dark"] {
  --strata-outline: var(--sv-fg-muted);      /* chalk #ada596 */
  --strata-slab: var(--sv-border);           /* graphite #4a453c */
  --strata-slab-hover: var(--sv-accent-hover);   /* orange */
  --strata-display-accent: var(--sv-accent-hover);
}
```

The inputs' edge is `var(--sv-input)` in both themes (ink2 in light, `#8f887b` in dark), because the kit proves `input` reaches 3:1.

### 3.7 Colour rules

- **Pastels never carry meaning alone.** A pastel chip always has a text label; status uses the status roles plus a word plus (for live states) a dot.
- **Text on a pastel or on the butter hover fill is always ink** (`--strata-on-pastel`), in both themes. This includes hover states: when a ghost button, nav link, menu item or filter pill turns butter, its text and icon switch to `--strata-on-pastel` in the same rule. (Cream text on butter in dark mode would be 1.13:1.)
- **Category colour order** is fixed: lilac, mint, sky, peach, rose, butter (chart series 2–7). Cycle in that order (`:nth-child(6n+1)` … `6n+6`) for card bands, widget bands and avatar fills, so screens look the same every time.
- **One orange thing per region.** One primary button per form footer or toolbar; the rest are secondary or ghost.
- **Danger is red with paper text**, never orange, so a destructive action can't be mistaken for the primary one.
- **The page is cream, cards are paper.** Never put paper directly on paper without an outline.
- **Selection** (`::selection`): butter with ink, both themes (14.3:1).

### 3.8 Chart palette

`strataChartPalette.light = [accent, lilac, mint, sky, peach, rose, butter]`, `dark = [accentHover (bright orange), same pastels]`, as in the table above. Rules for charts:

- Series 1 (orange) is the lead. It passes 3:1 on the card in both themes at every hue.
- Pastel series 2–7 are light; a pastel bar or area **must** have a 2 px `--strata-outline` stroke, which gives it the 3:1 boundary (WCAG 1.4.11). A pastel **line** is not allowed (a 2 px pastel line on paper is under 3:1): multi-line charts use series 1 plus ink dashes, or bars.
- `ui` draws `[data-sv-part="chart-svg"]` geometry in `--sv-chart-1` (contract §7). Give it `height: 8rem; width: 100%`. Lines: `stroke-width: 2.5px; stroke-linecap: round; stroke-linejoin: round`. Bars: `stroke: var(--strata-outline); stroke-width: 2px`. Grid lines: `var(--sv-border)` 1 px. Axis text: Geist Mono 11 px `--sv-fg-muted`. *(unverified: the exact SVG elements ui 0.5 renders; read ui `src/` for the chart markup before you write selectors.)*

---

## 4. Typography

### 4.1 Families (all SIL Open Font License 1.1, self-hosted through @fontsource)

| Role | Family | Package (version) | Weights | Used for |
|---|---|---|---|---|
| Display | **Bricolage Grotesque** (variable) | `@fontsource-variable/bricolage-grotesque` 5.3.0 | 200–800 (Strata uses 650, 700, 800) | page titles, card and dialog headings, buttons, stat values, the brand name, nav labels |
| Body / UI | **Inter** (variable) | `@fontsource-variable/inter` 5.3.0 | 100–900 (Strata uses 400, 500, 600) | all running text, labels, table cells, inputs |
| Mono | **Geist Mono** | `@fontsource/geist-mono` 5.3.0 | 400, 500, 700 | eyebrows, ids, codes, amounts, keyboard hints, tags, axis labels, problem codes |

The docs site uses Bricolage and Inter today, with JetBrains Mono. Strata uses Geist Mono (as the portfolio and Crisp do); the docs site switches in plan task D3.

### 4.2 Stacks (`STRATA_FONTS`)

```ts
sans:    "'Inter Variable', 'Strata Inter Fallback', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
mono:    "'Geist Mono', 'Strata Mono Fallback', ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace"
display: "'Bricolage Grotesque Variable', 'Strata Display Fallback', 'Inter Variable', ui-sans-serif, system-ui, sans-serif"
```

The contract has no display slot, so the display stack lives in the stylesheet as `--strata-font-display` (not a colour, so it is allowed). An app's `--font-sans` override changes body text only; headings stay Bricolage. Say this in README. (RFC-0028 §6.2 proposes an optional `fonts.display`.)

### 4.3 Loading

- `src/fonts.css` (exported as `./fonts.css`):
  ```css
  @import "@fontsource-variable/inter/wght.css";
  @import "@fontsource-variable/bricolage-grotesque/wght.css";
  @import "@fontsource/geist-mono/400.css";
  @import "@fontsource/geist-mono/500.css";
  @import "@fontsource/geist-mono/700.css";
  ```
  *(unverified: the exact file names inside `@fontsource-variable/bricolage-grotesque` 5.3.0; Inter's `wght.css` is the one Crisp uses. List the package's files before you write the import.)*
- The app's bundler serves the files from its own origin, so `font-src 'self'` is enough and no third-party host is contacted.
- @fontsource sets `font-display: swap` and splits files by `unicode-range` (latin, latin-ext, …), so a browser downloads only the subsets a page uses. *(unverified for 5.3.0: confirm `font-display` in the generated CSS.)*
- No preload by default. The skeleton's `index.html` may preload the latin Bricolage file only (the largest heading font) in a later skeleton change; not part of Strata 0.x.

### 4.4 Fallback faces (no layout shift)

`fonts.faces` holds three `@font-face` rules that make a local system font the same size as the web font, so text does not jump when the web font arrives:

```css
@font-face { font-family: 'Strata Display Fallback'; src: local('Arial'); size-adjust: <A>%; ascent-override: <B>%; descent-override: <C>%; line-gap-override: 0%; }
@font-face { font-family: 'Strata Inter Fallback';   src: local('Arial'); size-adjust: <A>%; ascent-override: <B>%; descent-override: <C>%; line-gap-override: 0%; }
@font-face { font-family: 'Strata Mono Fallback';    src: local('Courier New'); size-adjust: <A>%; ascent-override: <B>%; descent-override: <C>%; line-gap-override: 0%; }
```

Compute `<A>`, `<B>`, `<C>` from each font's metrics (units per em, ascender, descender, average character width compared with Arial's) with a small script in `scripts/`, and record the numbers and the script output in `src/fonts.ts`'s TSDoc. *(unverified: the numbers; none are given here on purpose.)* Test: `fonts.faces` has three faces and no colour.

### 4.5 Type scale

Sizes in rem at a 16 px root. "Fluid" sizes use `clamp()` so nothing overflows at 375 px.

| Step | Family | Size | Weight | Line height | Tracking | Use |
|---|---|---|---|---|---|---|
| `display-xl` | Display | `clamp(3rem, 1.6rem + 6vw, 6.125rem)` (48→98 px) | 800 | 0.9 | -0.045em | sign-in hero, docs landing only |
| `display-l` | Display | `clamp(2.25rem, 1.5rem + 3vw, 3.5rem)` | 800 | 0.95 | -0.04em | docs page h1, error page title |
| `h1` (page title) | Display | `clamp(1.625rem, 1.3rem + 1.2vw, 2.125rem)` | 800 | 1.05 | -0.03em | `PageHeader` title |
| `h2` | Display | `1.375rem` | 750 | 1.15 | -0.02em | section titles, dialog titles |
| `h3` | Display | `1.0625rem` | 700 | 1.25 | -0.01em | card and widget headings |
| `stat` | Display | `clamp(1.75rem, 1.4rem + 1vw, 2.25rem)` | 800 | 1 | -0.03em | stat tiles (`font-variant-numeric: tabular-nums`) |
| `button` | Display | `0.875rem` (md), `0.8125rem` (sm) | 700 | 1 | 0 | buttons, pagination, nav labels |
| `body` (`--sv-font-size`) | Inter | `0.875rem` | 400 | 1.5 | 0 | admin text, cells, inputs |
| `body-l` | Inter | `1rem` | 400 | 1.6 | 0 | auth screens, empty states, docs body (docs uses 1.75 line height) |
| `small` (`--sv-font-size-sm`) | Inter | `0.75rem` | 500 | 1.4 | 0.005em | help text, meta |
| `label` | Inter | `0.8125rem` | 600 | 1.3 | 0 | field labels |
| `eyebrow` | Mono | `0.6875rem` | 700 | 1.2 | 0.14em, uppercase | section kickers, table headers, breadcrumbs |
| `mono` | Mono | `0.8125rem` | 500 | 1.4 | 0 | ids, amounts (`tabular-nums`), codes |
| `kbd` | Mono | `0.6875rem` | 600 | 1 | 0.02em | key hints |

`--sv-font-size-lg` = `1.375rem` (the `h2` step). Body text: `font-feature-settings: 'cv11', 'ss01'` on Inter (straight-sided figures and an open `a`, as the docs site does) *(unverified: Inter 4 feature names; keep only if they render)*. Use `-webkit-font-smoothing: antialiased` on the root.

---

## 5. Space, size, shape and layers

### 5.1 Scale tokens (`strataScale`)

| Token | Value | At defaults |
|---|---|---|
| `radiusSm` | `calc(var(--radius) * 0.375)` | 8.25 px (checkboxes, kbd, code chips) |
| `radiusMd` | `calc(var(--radius) * 0.5)` | 11 px (inputs, menus, toasts, table) |
| `radiusLg` | `var(--radius)` | 22 px (cards, dialogs, auth card) |
| `controlHeight` | `calc(36px * var(--density))` | 36 px (28.8 px compact) |
| `rowHeight` | `calc(44px * var(--density))` | 44 px (35.2 px compact) |
| `space` | `calc(4px * var(--density))` | 4 px unit |
| `sidebarWidth` | `264px` | |
| `fontSizeSm` | `0.75rem` | |
| `fontSize` | `0.875rem` | |
| `fontSizeLg` | `1.375rem` | |

**Pills follow `--radius` too:** `--strata-pill: calc(var(--radius) * 45)` (990 px at 22 px: a pill; 0 when an app sets `--radius: 0`, so a square brand gets square buttons). Use `--strata-pill` for buttons, nav links, chips, badges, pagination, the top bar and filters.

### 5.2 Spacing

Multiples of `--sv-space`: 1 = 4, 2 = 8, 3 = 12, 4 = 16, 5 = 20, 6 = 24, 8 = 32, 10 = 40, 12 = 48, 16 = 64 px. Write `calc(var(--sv-space) * 4)`. Card padding 20 px (24 px ≥ 1024 px); page gutter 16 px (< 768 px), 24 px, 32 px (≥ 1280 px); gap between cards 20 px; form field gap 16 px.

### 5.3 Borders

| Name | Width | Colour | Use |
|---|---|---|---|
| outline | **2px** solid | `--strata-outline` | cards, buttons (except ghost), top bar, dialogs, popovers, toasts, chips, badges, the sidebar edge |
| control | 2px solid | `--sv-input` | inputs, selects, textareas, checkboxes |
| heavy | 2.5px solid | `--strata-outline` | dialogs and the auth card |
| rule | 1px solid | `--sv-border` | table row dividers, list separators, card header/body split |

The portfolio's live CSS uses 2 px for 48 of its outline rules (checked 2026-12-21), not 1.6 px; Strata follows the live site.

### 5.4 Slab shadows (hard, offset, no blur)

| Name | Value | Use |
|---|---|---|
| `slab-0` | `0 0 0 var(--strata-slab)` | pressed |
| `slab-1` | `2px 2px 0 var(--strata-slab)` | chips, badges, small pills, checkbox |
| `slab-2` | `3px 3px 0 var(--strata-slab)` (`--sv-shadow-sm` at rest) | buttons, inputs on focus (orange, §8.4) |
| `slab-3` | `4px 4px 0 var(--strata-slab)` | top bar, popovers, toasts, menus |
| `slab-4` | `5px 5px 0 var(--strata-slab-hover)` | buttons while lifted |
| `slab-5` | `6px 6px 0 var(--strata-slab)` (`--sv-shadow-pop`) | cards, tables, widgets |
| `slab-6` | `8px 8px 0 var(--strata-slab)` | auth card, drawer |
| `slab-7` | `10px 10px 0 var(--strata-slab-hover)` | link cards while lifted |
| `slab-8` | `12px 12px 0 var(--strata-slab)` | dialogs |

Declare these as `--strata-slab-0` … `--strata-slab-8` in `base.ts`. Rule: an element's slab grows by the same number of pixels it moves up-left (lift 2 px → slab +2 px), so the slab's far corner stays still and the element reads as "lifting off" its shadow.

### 5.5 Layers (z-index)

| Layer | z-index |
|---|---|
| base | 0 |
| raised (a lifted card) | 1 |
| sticky (table header, list toolbar) | 10 |
| top bar | 20 |
| sidebar drawer + scrim | 40 / 39 |
| dialog scrim / dialog | 50 / 51 |
| popover, menu, palette list | 60 |
| toasts | 70 |
| skip link (focused) | 80 |

### 5.6 Breakpoints and layout

| Name | Min width | What changes |
|---|---|---|
| base | 0 | one column; sidebar is a drawer; top bar full width with 8 px margin |
| `sm` | 480 px | form actions in a row |
| `md` | 768 px | two-column forms where ui asks for it; dialog `md` width |
| `lg` | 1024 px | sidebar fixed on the left; top bar floats as a pill |
| `xl` | 1280 px | page gutter 32 px; widget grid 12 columns |
| `2xl` | 1536 px | main column max width 1440 px, centred |

Use container sizes with `min()`/`clamp()`; no fixed width above 375 px (rule 5). The main column has `min-width: 0`. The `Table` scroll box is `overflow-x: auto; position: relative`.

### 5.7 The ground

The page (`[data-sv-part="root"]`, `bg`) carries the portfolio's faint dot grid: `background-image: radial-gradient(var(--strata-dot) 1px, transparent 1.2px); background-size: 22px 22px;` where `--strata-dot` is `var(--sv-border)` (a gradient with a role colour is allowed). Decorative only; it never sits under text in a card, because cards are opaque paper.

---

## 6. Iconography and illustrations

- **Icons:** Tabler (`@tabler/icons-react` 3.52.0), stroke width **2** (Tabler's default; it matches the 2 px outlines), sizes 16 px (`sm`) and 20 px (`md`). Same built-in set as Crisp (copy `CRISP_ICONS`' names so every resource icon works when an app switches). Decorative, `aria-hidden`.
- **BrandMark:** an orange disc with a 2 px ink outline and the letter "S" in Bricolage 800 (the portfolio's logo shape: 42 px disc). It rotates 360° on hover (`--strata-dur-logo` 600 ms, spring). Colours: `--sv-accent-hover` fill, `--strata-outline` edge, `--sv-accent-fg` letter.
- **Illustrations:** stacked layers. Each picture is 3–4 flat, outlined, offset rectangles in pastels (the "strata"), with one small object on top: an empty tray (Empty), a torn sheet with "404" in mono (NotFound), a padlock (Forbidden), a cracked layer (Error). SVG, 2 px `currentColor`-style strokes using `var(--strata-outline)`, fills from `--strata-lilac` etc. Token colours only. `aria-hidden`.

---

## 7. Motion

### 7.1 Principles

1. **Motion explains.** Lift = "you can press this". Press = "pressed". Slide = "came from there". Nothing moves without a reason.
2. **Short.** Interactions finish in 150–200 ms; entrances in 250–400 ms. Only decorative loops are longer.
3. **Springy, not floaty.** Overshoot curves for things the user touches; a smooth ease-out for things that arrive.
4. **Cheap.** Animate only `transform` and `opacity` (plus `box-shadow` and `background-color` on hover, which are paint-only on small elements). Never animate width, height, top, left, margin or padding.
5. **Off when asked.** `prefers-reduced-motion: reduce` turns off every movement (§7.5).

### 7.2 Tokens (`STRATA_MOTION`, and `--strata-*` in `motion.ts`)

| Token | Value | Use |
|---|---|---|
| `--strata-dur-instant` | 80ms | colour change on press |
| `--strata-dur-quick` | 150ms | button lift and press, nav hover, checkbox |
| `--strata-dur-base` | 200ms | backgrounds, card lift, popover in |
| `--strata-dur-chip` | 250ms | chip hover (bouncy) |
| `--strata-dur-enter` | 320ms | drawer, page section reveal (admin) |
| `--strata-dur-modal` | 400ms | dialog and toast in |
| `--strata-dur-logo` | 600ms | brand mark spin |
| `--strata-dur-reveal` | 900ms | docs and sign-in hero reveal only |
| `--strata-ease-spring` | `cubic-bezier(.3, 1.6, .5, 1)` | toasts, popovers, logo, check mark |
| `--strata-ease-bounce` | `cubic-bezier(.3, 1.8, .5, 1)` | chips |
| `--strata-ease-modal` | `cubic-bezier(.3, 1.4, .5, 1)` | dialogs |
| `--strata-ease-out` | `cubic-bezier(.2, .9, .2, 1)` | reveals, drawer |
| `--strata-ease-standard` | `ease` | button lift and press (the portfolio's default) |

### 7.3 Keyframes (exact; from the portfolio's live CSS on 2026-12-21, renamed with a `strata-` prefix)

```css
@keyframes strata-rise     { 0% { opacity: 0; transform: translateY(40px) rotate(2deg) } }
@keyframes strata-rise-sm  { 0% { opacity: 0; transform: translateY(12px) } }                 /* Strata's admin variant */
@keyframes strata-pop-in   { 0% { opacity: 0; transform: translateY(8px) scale(.96) } }
@keyframes strata-modal-in { 0% { opacity: 0; transform: translateY(40px) scale(.94) rotate(-1deg) } }
@keyframes strata-toast-in { 0% { opacity: 0; transform: translate(40px) scale(.9) } }
@keyframes strata-fade     { 0% { opacity: 0 } }
@keyframes strata-squig    { to { background-position: 40px 0 } }        /* with a mask, see §8.15 */
@keyframes strata-ping     { 0% { box-shadow: 0 0 0 0 var(--strata-ping) } to { box-shadow: 0 0 0 10px transparent } }
@keyframes strata-shake    { 25% { transform: translate(-4px) rotate(-1deg) } 75% { transform: translate(4px) rotate(1deg) } }
@keyframes strata-heal     { 0% { box-shadow: 0 0 0 0 var(--strata-heal), var(--strata-slab-5) } to { box-shadow: 0 0 0 28px transparent, var(--strata-slab-5) } }
@keyframes strata-bob      { 50% { transform: translateY(-6px) rotate(-6deg) } }
@keyframes strata-dots     { 50% { transform: translateY(-5px) } }
@keyframes strata-blink    { 50% { opacity: 0 } }
@keyframes strata-spin     { to { transform: rotate(360deg) } }
@keyframes strata-pulse    { 50% { opacity: .5 } }
@keyframes strata-mq       { to { transform: translate(-50%) } }
@keyframes strata-wave     { 0%, 60%, to { transform: rotate(0) } 10%, 30% { transform: rotate(16deg) } 20%, 40% { transform: rotate(-10deg) } }
```

The portfolio's `ping` and `heal` use a literal green (`#16a34a`) with alpha. Strata can't write literals, and `color-mix` is refused by the kit, so `--strata-ping` and `--strata-heal` are `var(--sv-success)`: the ring starts as solid success colour and fades to `transparent` through the animation (browsers interpolate to `transparent` in premultiplied colour, so it fades, not greys). *(unverified: how it looks; check in a browser.)*

### 7.4 Where each motion is used

| Component | Motion | Admin? |
|---|---|---|
| Buttons (not ghost) | hover: `translate(-2px,-2px)` + `slab-4`; active: `translate(2px,2px)` + `slab-0`; `transition: transform 150ms ease, box-shadow 150ms ease, background-color 200ms ease` | yes |
| Ghost buttons, nav links, filter pills, tabs | hover: `--strata-hover-fill` + `translateY(-2px)` (sidebar links: `translateX(2px)`) | yes |
| Link cards (home tiles, docs cards) | hover: `translate(-3px,-3px)` + `slab-7`; optional pointer tilt (§7.6); footer arrow `translate(3px,-3px)` and turns `--sv-accent-text` | home and docs only |
| Plain cards, widgets, tables, forms | **no hover motion** | — |
| Chips (active filters) | hover: `translate(-2px,-4px) rotate(-3deg)` + `4px 6px 0` slab, fill with their pastel, 250 ms bounce; the remove (×) icon rotates 90° | yes |
| Close (×) buttons | rotate 90° on hover, 200 ms spring | yes |
| Brand mark | rotate 360° on hover, 600 ms spring | yes |
| Popover, menu, command palette | `strata-pop-in` 200 ms spring | yes |
| Dialog | `strata-modal-in` 400 ms modal ease; scrim `strata-fade` 200 ms | yes |
| Toast | `strata-toast-in` 400 ms spring | yes |
| Drawer (sidebar < 1024 px) | `translateX(-100%)` → 0, 320 ms ease-out | yes |
| Checkbox tick | `scale(.6)` → 1, 150 ms spring | yes |
| Live status dot | `strata-ping` 1.6 s infinite, **only** on states that are live right now (`running`, `online`), at most **three** on one screen | yes |
| Form submit with errors | the form-error Alert runs `strata-shake` 350 ms, **once** | yes |
| Recovered (a health check turns ok) | `strata-heal` 900 ms, once | yes (add-on screens) |
| Loading | button spinner `strata-spin` 1 s linear; skeleton `strata-pulse` 1.4 s | yes |
| Typing / waiting | `strata-dots` 900 ms (three dots) | yes |
| Page section reveal | `strata-rise-sm` 320 ms ease-out, staggered 40 ms, max 6 items, first load only | yes (dashboard widgets) |
| Hero reveal | `strata-rise` 900 ms ease-out, delays 0 / 250 / 350 ms | sign-in and docs landing only |
| Headline squiggle | `strata-squig` 1.2 s linear infinite | sign-in and docs landing only |
| Section title "scribble" (butter highlighter on hover) | background-size 400 ms | docs only |
| Marquee (logos, packages) | `strata-mq` 42 s linear infinite, pauses on hover and focus | docs landing only |
| Wave, bob | `strata-wave` 2.4 s, `strata-bob` 2–2.4 s | docs landing only |
| Physics blocks | §7.7 | opt-in, sign-in only; docs landing |

### 7.5 Reduced motion

```css
@media (prefers-reduced-motion: reduce) {
  [data-sv-design="strata"] *, [data-sv-design="strata"] *::before, [data-sv-design="strata"] *::after {
    animation: none !important;
    transition-duration: 0.01ms !important;
    scroll-behavior: auto !important;
  }
  [data-sv-design="strata"] :is(.strata-btn, .strata-card-link, .strata-chip, .strata-nav-link):is(:hover, :active) {
    transform: none !important;              /* no lift, no press travel: the slab and fill still change */
  }
}
```

Plus: no pointer tilt, no physics (the flourish renders a static arrangement), the squiggle is a still line, the marquee is a static wrapped row, the ping dot is a still dot with a 2 px ring. Dialogs and toasts appear at once. Test: `test/motion.test.ts` asserts the stylesheet contains the block above and that every `@keyframes` name is used only inside rules that the block covers.

### 7.6 Pointer tilt (link cards only)

- Where: `home` link cards and docs landing cards. **Never** on tables, forms, dialogs, widgets, lists, or anything containing an input.
- When: only if `matchMedia('(hover: hover) and (pointer: fine)')` and not `(prefers-reduced-motion: reduce)` and `createStrata({ tilt })` is not `false`.
- How: `usePointerTilt(ref)` listens to `pointermove` on the card, throttled with `requestAnimationFrame`, and sets `--strata-rx` / `--strata-ry` with `style.setProperty` (CSSOM changes are not blocked by a strict CSP). Max **±6°** on each axis *(the portfolio's own maximum is unverified; 6° keeps text readable)*. The transform is `perspective(900px) rotateX(var(--strata-rx,0deg)) rotateY(var(--strata-ry,0deg)) translate(-3px,-3px)`. On `pointerleave` reset to 0 with a 200 ms ease-out. `will-change: transform` only while hovered. Remove listeners on unmount.
- The portfolio's glare highlight (`radial-gradient(… #ffffff8c …)`) is **not** used: it needs a white literal and adds noise.

### 7.7 The "blocks" flourish (optional)

The portfolio hero has pastel 3D blocks you can push, grab and throw, with a "Tidy up" button. Strata ships it as an **opt-in** decoration:

- Entry: `@strutvane/design-strata/flourish` → `Blocks`. Enabled in the admin only with `createStrata({ flourish: 'blocks' })`, and then only on `AuthLayout` at ≥ 1024 px, in the column beside the sign-in card. **Never** on data screens. The docs landing uses it by default (§12).
- Loaded lazily (`React.lazy` + dynamic import) after the sign-in form is interactive; budget **≤ 8 KB gzipped**, no physics library (a tiny verlet/AABB step is enough).
- Decorative: `aria-hidden="true"`, not focusable, no keyboard trap. In docs the "Tidy up" button is a real `<button>` with a label; in the admin there is no button (a double-click tidies).
- Stops its animation loop when off screen (`IntersectionObserver`) or when the tab is hidden (`visibilitychange`). Under reduced motion it renders the blocks stacked and still.
- 6 blocks, one per pastel, 2 px outline, `slab-5`, Bricolage letters on them (S, T, R, A, T, A).

---

## 8. Components

All selectors live under `[data-sv-design="strata"]`. Class names use the `strata-` prefix. Every value below is exact unless it says "about".

### 8.1 Shell

**`Shell`** — the frame. CSS grid: `grid-template-columns: var(--sv-sidebar-width) minmax(0, 1fr)` at ≥ 1024 px, one column below. The skip link comes first. Page background is the ground (§5.7). Main column: padding 24 px (32 px ≥ 1280 px), `min-width: 0`, max width 1440 px centred at ≥ 1536 px. Below 1024 px, when `navOpen`, render the sidebar as a drawer (z 40) with a scrim (`--sv-overlay`, z 39) whose click calls `onCloseNav`; drawer: paper, `border-right: 2px solid var(--strata-outline)`, `slab-6`, `width: min(85vw, var(--sv-sidebar-width))`, slide-in 320 ms ease-out.

**`Sidebar`** — `<nav aria-label={label}>` on `--sv-surface` (paper) with a 2 px outline on its right edge, full height, sticky, scrolls on its own. Top: `brand` (BrandMark + app name in Bricolage 800, 1.125rem, -0.03em). Groups: label as `eyebrow` (mono 11 px, 0.14em, uppercase, `--sv-fg-muted`), 20 px above, 8 px below. Links (`Link` slot): height 36 px, padding 0 12 px, radius `--strata-pill`, Inter 600 0.875rem, icon 20 px with 10 px gap, `--sv-fg`.
- hover: `--strata-hover-fill` (butter) background, ink text (`--strata-on-pastel`), `translateX(2px)`, 150 ms;
- current (`aria-current="page"`): `--sv-fg` background with `--sv-surface` text (ink pill with paper text, 18.25:1; cream pill with ink text in dark), 2 px outline, `slab-1`;
- focus-visible: the ring (§9.2);
- badge: a mono 11 px pill on the right, `--sv-surface-muted` fill, `--sv-fg` text; inside `accessibleName` as the contract requires.

**`TopBar`** — at ≥ 1024 px a **floating pill**: `position: sticky; top: 12px; margin: 12px 24px 0`, `border: 2px solid var(--strata-outline)`, radius `--strata-pill`, background `--sv-surface` (opaque; the portfolio uses 88% paper with blur, but blur costs paint on every scroll in a data app and translucency lowers text contrast, so Strata keeps it opaque), `slab-3`, height 56 px, padding 0 8 px 0 16 px. Below 1024 px: full width, 8 px margin, same pill, `menuButton` shown on the left. `search`: a pill field 36 px high, max width `min(480px, 50vw)`, with a `kbd` hint "Ctrl K" (mono). `actions` on the right with 8 px gaps. Add `scroll-padding-top: 88px` on the scroller so a focused element never hides behind the sticky bar (WCAG 2.4.11).

**`PageHeader`** — breadcrumbs above as an `eyebrow` row (mono, uppercase, `--sv-fg-muted`, separators "/"), then the title row: `back` (an icon button), `<h1 id={titleId}>` in the `h1` step, `meta` under it in `small`, `actions` right-aligned (wrap below on narrow screens). Margin below 24 px. A word can be highlighted in a title only on the sign-in hero and docs (§10).

**`AuthLayout`** — the account screens (sign-in, verify email, forgot and reset password, confirm password, 2FA). Cream ground with the dot grid. A centred paper card: `width: min(100%, 26rem)`, padding 32 px (24 px < 480 px), `border: 2.5px solid var(--strata-outline)`, radius `--sv-radius-lg`, `slab-6`, entrance `strata-pop-in` 250 ms spring. Above the card: BrandMark (48 px) and `appName` in Bricolage 800 1.75rem. At ≥ 1024 px with `flourish: 'blocks'`: a two-column grid, blocks on the left.

### 8.2 Buttons (`Button`)

Common: `display: inline-flex; align-items: center; gap: 8px`, height `--sv-control-height` (md) / `calc(var(--sv-control-height) * 0.8889)` (sm, 32 px), padding `0 18px` (md) / `0 12px` (sm), radius `--strata-pill`, Bricolage 700 (button step), `white-space: nowrap`, `type="button"` by default, icon 16 px (sm) / 20 px (md). Border `2px solid var(--strata-outline)`, `slab-2` at rest. Hover/active/transition as in §7.4.

| Variant | Rest | Hover | Text |
|---|---|---|---|
| `primary` | `--sv-accent` fill | `--sv-accent-hover` fill (the exact portfolio orange), lift | `--sv-accent-fg` (ink) |
| `secondary` | `--sv-surface` fill | `--strata-hover-fill` (butter) fill, lift | `--sv-fg` at rest; `--strata-on-pastel` (ink) on hover |
| `ghost` | transparent, **no border, no slab** | butter fill, `translateY(-1px)` | `--sv-fg` at rest; `--strata-on-pastel` (ink) on hover |
| `danger` | `--sv-danger` fill | `--sv-danger-hover`, lift | `--sv-danger-fg` (paper) |

States:
- **focus-visible:** the ring (§9.2), no lift;
- **disabled** (`disabled` or `aria-disabled="true"`): `opacity: .55`, `cursor: not-allowed`, no hover change, slab stays `slab-2` so it still reads as a button. (`.55` on paper still leaves ink text above 4.5:1 *(check in the browser task; WCAG exempts disabled controls anyway)*);
- **loading** (`aria-busy="true"`): keep the label (no width jump), add a 14 px spinner (2 px ring in `currentColor`, transparent quarter, `strata-spin` 1 s linear) before it, ignore hover;
- **icon-only** (no children text, `aria-label` given): a 36 px circle (32 px sm), padding 0.

### 8.3 Inputs (`Input`, `Textarea`, `Select`)

- Height `--sv-control-height` (Textarea: min 96 px, `resize: vertical`), padding `0 14px` (Textarea `10px 14px`), radius `--sv-radius-md` (11 px), `border: 2px solid var(--sv-input)`, background `--sv-bg` in light (cream field inside a paper card, as on the portfolio's contact form) and `--sv-surface-subtle` in dark, Inter 500 `--sv-font-size`, `--sv-fg`.
- Placeholder: `--sv-fg-muted`.
- Hover: border `--strata-outline`.
- **Focus-visible:** the ring (§9.2) **plus** `box-shadow: 3px 3px 0 var(--sv-accent-hover)` and `transform: translate(-1px, -1px)` (the portfolio's focus lift), 150 ms.
- **Invalid** (`aria-invalid="true"`): border `--sv-danger`, `box-shadow: 3px 3px 0 var(--sv-danger)`; the message below in `--sv-danger-text` with an alert icon (never colour alone).
- **Disabled / read-only:** `--sv-surface-muted` background, `--sv-fg-muted` text, dashed 2 px border for read-only.
- **Select:** native `<select>` with `appearance: none`; Strata's slot wraps it in a `span.strata-select` with a Tabler `chevron-down` icon positioned right (pointer-events none), padding-right 40 px. No data-URL arrow (it would hide a colour literal).
- **Number and money cells/inputs:** Geist Mono, `tabular-nums`, right-aligned.
- **One-time codes** (`[autocomplete="one-time-code"]`): Geist Mono 1.5rem, `letter-spacing: 0.4em`, centred, width `min(100%, 16rem)`.
- **Date and time:** the native control, styled as an input; the calendar icon via `::-webkit-calendar-picker-indicator { opacity: .7 }` (no colour). A custom date picker is not part of ui 0.5 *(unverified: ui renders native date inputs; check)*.

### 8.4 Checkbox, radio, switch

- **Checkbox:** 20 px box, `2px solid var(--sv-input)`, radius `--sv-radius-sm`, background `--sv-surface`, `slab-1`. Checked: `--sv-fg` fill with a `--sv-surface` tick (Tabler `check`, 14 px, stroke 3), tick pops in (§7.4). Indeterminate: a 10 × 2.5 px bar. Hover: border `--strata-outline`. Focus: ring. The 20 px box sits in a 24 px hit area (WCAG 2.5.8).
- **Radio** (if ui renders one): same, round, checked dot 8 px `--sv-fg`.
- **Switch** (`[role="switch"]`, if ui renders one *(unverified)*): track 40 × 24 px pill, 2 px outline, off `--sv-surface-muted`, on `--sv-accent`; thumb 16 px paper disc with 2 px outline, slides 16 px in 150 ms spring. The on state also shows the text "On" for screen readers through ui's label (not colour alone).

### 8.5 Field

Label above (`label` step, `--sv-fg`), required mark " *" in `--sv-danger-text` with `aria-hidden` (ui conveys "required" itself), control, then help (`small`, `--sv-fg-muted`, `id={helpId}`) and error (`small` 600, `--sv-danger-text`, Tabler `alert-circle` 16 px, `id={errorId}`). Gap 6 px; fields 16 px apart.

### 8.6 Tables (`Table`) — calm, dense, never playful

- Scroll box (`regionProps`): `overflow-x: auto; position: relative`, paper, `2px` outline, radius `--sv-radius-md`, `slab-5`. No tilt, no lift, no rotate, ever.
- Header row: `--sv-surface-subtle`, `eyebrow` text (mono 11 px uppercase 0.14em, `--sv-fg-muted`), sticky (`top: 0`, z 10), bottom rule `2px solid var(--strata-outline)`.
- Rows: height `--sv-row-height`, cell padding `0 14px`, 1 px `--sv-border` rule between rows, Inter `--sv-font-size`.
- Hover: `--sv-surface-subtle` (not butter: a butter flash on every row would be noise in a dense list). Selected (`aria-selected="true"`): `--sv-accent-subtle` + a 3 px `--sv-accent` inset bar on the left (`box-shadow: inset 3px 0 0 var(--sv-accent)`).
- ids, amounts, dates: Geist Mono, `tabular-nums`; numbers right-aligned.
- `[data-sv-density="compact"]`: sizes recompute (contract); also cell padding `0 10px`.
- Row links: the primary column is a link in `--sv-fg` 600, underline on hover (2 px, offset 3 px, `--sv-accent-text`).
- Sort buttons in headers: ghost, chevron icon, `aria-sort` set by ui.

### 8.7 List page parts

- `toolbar`: search field, filter button, column and density controls in a row (wrap), 12 px gap, sticky under the top bar is ui's choice *(unverified)*.
- `filters`: a row of **filter pills**: secondary-button style at sm size; an applied filter shows its pastel (cycling order, §3.7) with ink text.
- `chips` / `Chip` (active filter): pill, 2 px outline, `slab-1`, padding `4px 6px 4px 12px`, Inter 600 0.8125rem; `remove` is a 24 px round ghost button with an `x` icon that rotates 90° on hover. Hover motion §7.4.
- `pagination`: pill buttons 36 px (32 px compact) square-ish circles with Bricolage 700 numbers; the current page (`[aria-current="page"]`) is an ink pill with paper text and `slab-1`; previous/next are secondary buttons; "Page 3 of 12" in mono `small`.
- `empty`: centred, max width 28rem, `EmptyArt` 160 px, title in `h2`, text `body-l` `--sv-fg-muted`, the primary action below.

### 8.8 Badges and status pills (`Badge`)

Pill, `1.5px solid var(--strata-outline)`, padding `2px 10px`, Geist Mono 700 0.6875rem, uppercase, 0.05em tracking, `slab-0` (badges don't cast slabs; they sit inside things).

| Tone | Fill | Text | Dot |
|---|---|---|---|
| `neutral` | `--sv-surface-muted` | `--sv-fg` | — |
| `accent` | `--sv-accent-subtle` | `--sv-accent-text` | — |
| `success` | `--sv-success-subtle` | `--sv-success-text` | 8 px `--sv-success` (pings only for live states) |
| `warning` | `--sv-warning-subtle` | `--sv-warning-text` | 8 px `--sv-warning` |
| `danger` | `--sv-danger-subtle` | `--sv-danger-text` | 8 px `--sv-danger` |

The text always says the status ("Healthy", "Failed"). Tags (free labels, not status): outlined mono chips with no fill, `--sv-fg`, 1.5 px outline.

### 8.9 Cards (`Card`) and stat tiles

- Card: paper, `2px solid var(--strata-outline)`, radius `--sv-radius-lg`, `slab-5`, padding 20 px (24 px ≥ 1024 px), `overflow: hidden`. `heading` in `h3`, with a 1 px rule below it when the card has a body.
- **Pastel band:** a card may carry a band. In light, the heading area gets the pastel fill (`--strata-lilac` …) with a `2px` outline rule under it, like the portfolio's card headers; in dark, only a 6 px band at the top. Which pastel: ui passes no tone to `Card`, so Strata colours bands only where it can tell cards apart by position: dashboard widgets (`widget-grid > widget:nth-child(6n+k)`) and home link cards. Other cards have no band. Keep it that way: bands on every card would be noisy.
- **Link cards** (home tiles): the whole card is the link; hover per §7.4 (lift, `slab-7`, arrow nudge, optional tilt).
- **Stat tiles** (`widget[data-sv-widget="stat"]`): `widget-value` in the `stat` step; `widget-change` as a badge (`data-sv-trend="up"` success, `down` danger, `flat` neutral) with an arrow icon **and** the signed number ("+12%"), never colour alone; the period in mono `small`.
- **Widget grid:** 12 columns at ≥ 1280 px, 6 at ≥ 768 px, 1 below; gap 20 px; `data-sv-span` respected up to the column count.

### 8.10 Dialogs (`Dialog`) and drawers

- Scrim: `--sv-overlay`, fades in 200 ms. Panel: paper, `2.5px solid var(--strata-outline)`, radius `calc(var(--sv-radius-lg) + 4px)` (26 px, the portfolio's modal radius), `slab-8`, width `min(100% - 32px, 28rem / 36rem / 52rem)` for `sm/md/lg`, `max-height: calc(100dvh - 36px)`, overflow auto, padding `0 24px 24px` (header 24 px top). Entrance `strata-modal-in` 400 ms.
- Title in `h2`; description in `body` `--sv-fg-muted`; footer right-aligned, primary last, a 1 px rule above.
- The close (×) button: 36 px round ghost, top right, rotates 90° on hover.
- Delete confirmation: the danger button is the only coloured button; the type-to-confirm input uses the mono step.
- **Drawers** (quick view, the narrow sidebar): from the right (quick view) or left (nav), paper, 2 px outline on the inner edge, `slab-6`, `width: min(100%, 32rem)`, 320 ms ease-out.

### 8.11 Popover, menu, command palette, tooltip

- **Popover/menu:** paper, 2 px outline, radius `--sv-radius-md`, `slab-3`, padding 6 px, `strata-pop-in` 200 ms spring. Items: 32 px, radius `calc(var(--sv-radius-md) - 4px)`, hover and keyboard-active: butter fill with ink text.
- **Command palette** (`palette-*`): a `lg` dialog aligned to the top (`margin-top: 12vh`). Search input 48 px, Inter 500 1rem, no outline inside the dialog (the dialog is the outline), a 2 px rule below. Groups with `eyebrow` labels. Options 40 px; the highlighted option (`[role="option"][aria-selected="true"]`) is butter fill + ink text + `1.5px` outline. `palette-hint` and `shortcuts` show `kbd`.
- **kbd:** mono 11 px, padding `2px 6px`, radius `--sv-radius-sm`, `1.5px` outline, `slab-1`, paper.
- **Tooltip** (where ui renders one *(unverified: ui 0.5 has no tooltip slot; titles are native)*): ink fill, paper text, Inter 600 0.8125rem, radius 12 px, padding `8px 12px`, appears with 6 px rise + fade, 200 ms.

### 8.12 Toasts (`Toast`) and alerts (`Alert`)

- **Toast:** paper (`info`), `--sv-success-subtle` (`success`), `--sv-danger-subtle` (`danger`), ink text, `2px` outline, radius 14 px (`calc(var(--sv-radius-md) + 3px)`), `slab-3`, padding `10px 14px`, Inter 600 0.84375rem/1.4, max width `min(380px, 100vw - 36px)`, an icon per tone, `action` as a sm secondary button, `dismiss` as a round ghost ×. Stack bottom-right with 8 px gaps (`toasts` hook), `strata-toast-in` 400 ms spring.
- **Alert:** a block with the same tone fills as badges, `2px` outline, radius `--sv-radius-md`, padding 12 px 14 px, a 20 px tone icon, title in Inter 600. `impersonation` banner: warning alert, full width, with its button.

### 8.13 Skeletons (`Skeleton`)

`lines` bars, 12 px high, radius `--strata-pill`, `--sv-surface-muted`, widths 100%, 92%, 76%, 84% repeating, 10 px gaps, `strata-pulse` 1.4 s. Decorative (`aria-hidden`); ui owns the live "Loading" text.

### 8.14 Record pages, forms

- `detail`/`details` (`<dl>`): a card; terms as `eyebrow`, values as `body` (ids and amounts in mono); two columns at ≥ 768 px.
- `related`: a card per relation with a table inside (the table's own outline is dropped inside a card: `border: 0; box-shadow: none`).
- `form`: one card, fields in a single column (two at ≥ 768 px when ui marks them); `form-actions` sticky at the bottom of the card on narrow screens, primary last; `form-error` is a danger Alert that shakes once.
- Unsaved-changes guard, autosave notices: warning alerts.

### 8.15 Problem and error pages (RFC 9457)

Rendered in the main column (or `AuthLayout` when signed out):

- the illustration (`NotFoundArt`, `ForbiddenArt`, `ErrorArt`) at 200 px;
- the HTTP status in a mono pill (`404`), `eyebrow` size, butter fill;
- `title` in the `display-l` step;
- `detail` in `body-l`;
- the problem `code` as a mono chip with a copy button ("Copy code"); `instance` in mono `small` when present; the docs link `/docs/errors/<code>` as a secondary button;
- in development only, ui's "Copy as Markdown for AI" button is a secondary button.

### 8.16 Sign-in, sign-up, 2FA, password screens

In `AuthLayout` (§8.1). Title in `h2` ("Sign in to {appName}"), fields 16 px apart, primary button full width, secondary links (`forgot-password-link`) as underlined `--sv-accent-text` links, 600. Passkey and social buttons: secondary buttons, full width, with their icon. 2FA: the one-time-code input (§8.3). Error: danger Alert at the top that shakes once. Optional headline highlight on the hero side (≥ 1024 px with the flourish): one word in `--strata-display-accent` with the squiggle underline:

```css
.strata-squiggle { position: relative; color: var(--strata-display-accent); }
.strata-squiggle::after {
  content: ""; position: absolute; left: 0; right: 0; bottom: -0.02em; height: 0.11em;
  background: var(--strata-outline);                        /* the colour comes from a token */
  mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 40 10'%3E%3Cpath d='M0 6 Q5 0 10 5 T20 5 T30 5 T40 5' fill='none' stroke='currentColor' stroke-width='3'/%3E%3C/svg%3E") 0 0 / auto 100% repeat-x;
  animation: strata-squig 1.2s linear infinite;
}
```

The portfolio paints the squiggle with a coloured SVG; Strata uses the SVG as a **mask**, so the visible colour comes from a token. Inside an SVG used as an image, `currentColor` is opaque black, which is all a mask needs, and the kit allows the word `currentColor` (it would flag `'black'` or a hex value). *(unverified in a browser: check the mask renders in Chrome, Edge, Firefox and Safari; `mask` is unprefixed in all four since 2023.)*

### 8.17 Dashboard and add-on screens (RFC-0016 hooks)

- `screen`, `screen-body`: cards on the ground; `screen-tabs` are pill tabs (current = ink pill); `screen-filters` use the field skins in a row.
- `table-timeline`: the table plus `screen-detail` (`<aside>`) side by side at ≥ 1024 px (60/40), stacked below; the detail is a card with `screen-fields` as a `<dl>`; `screen-code` is a `<pre>` in mono on `--sv-surface-subtle` with a 2 px outline and a Copy button; `screen-json` nested `<details>` with mono keys.
- `widget-grid` per §8.9; `screen-status` as a badge; `screen-refresh` a ghost button with a `refresh` icon that spins once on click.

### 8.18 Other hooks

`skip-link` (paper pill, 2 px outline, `slab-2`, top-left, shown on focus, z 80), `breadcrumbs`, `back`, `mark` (butter, ink, radius 4 px, padding `0 .15em`), `kbd` (§8.11), `visually-hidden` (the standard clip pattern), `loading` (centred spinner + text), `home` (link cards grid), `impersonation` (§8.12).

---

## 9. Accessibility (WCAG 2.2 AA)

### 9.1 Contrast

Every text pair ≥ 4.5:1, every UI boundary and focus ring ≥ 3:1, in both themes, at every brand hue (§3.5). Large display text is held to 4.5:1 as well in light (it uses `accentText`), not only 3:1.

### 9.2 Focus

One focus style everywhere: `outline: 2.5px solid var(--sv-ring); outline-offset: 2px;` on `:focus-visible`, following the element's radius. Ring = ink in light (18.25:1 on paper), butter in dark (13.1:1 on the card). Never remove it; never rely on the slab alone. With a sticky top bar, `scroll-padding-top` keeps the focused element visible (2.4.11).

### 9.3 Targets

Every pointer target ≥ 24 × 24 px (2.5.8), including compact mode (28.8 px controls), chip remove buttons (24 px), checkboxes (24 px hit area).

### 9.4 Not colour alone

Status: words + icons (+ dots). Trends: arrows + signed numbers. Errors: icon + text. Current nav item: fill **and** `aria-current` (ui) **and** weight. Pastels are never the only difference between two things.

### 9.5 Motion

§7.5. Nothing flashes more than 3 times a second. Infinite animations in the admin: only the live dot, the spinner and the skeleton pulse, and they stop under reduced motion.

### 9.6 Text

Body text never below 12 px; zoom to 200% and 400% (reflow at 320 CSS px) works because every size is rem and every width uses `min()`/`clamp()`; text spacing overrides (1.4.12) don't clip, because no text container has a fixed height except buttons, which use `min-height` behaviour through padding *(check: buttons use height; switch to `min-height` if the text-spacing test clips)*.

---

## 10. Clean rules: what Strata never does in a business admin

1. **No physics, tilt, rotation or bouncing on data screens** (lists, tables, forms, records, dialogs). Tilt only on link cards; physics only on the opt-in sign-in flourish and the docs landing.
2. **Rotation is small and rare:** chips (-3°) and close buttons (90°) on hover, the logo spin. No other rotations in the admin. The portfolio's `rotate(-0.6deg)` row hover is **not** used on table rows.
3. **One squiggle per screen at most**, and only on the sign-in hero and docs landing. Never in a page title in the admin.
4. **One primary (orange) button per action area.**
5. **No pastel fills on large areas in dark mode.**
6. **No more than three pinging dots** on any screen.
7. **No marquee, wave, bob or emoji in the admin.**
8. **Data first:** tables keep hairline rules and calm hover; outlines frame the table, not every cell.
9. **No blur, no gradients, no glare.** Shapes are flat; depth comes only from slabs.
10. **Motion ≤ 200 ms** for anything the user triggers in the admin, except dialogs and toasts (400 ms, interruptible: a second click acts at once).

---

## 11. Light and dark at a glance

| Thing | Light | Dark |
|---|---|---|
| Ground | cream `#f4efe6` + dot grid | ink `#15130f` + dot grid |
| Cards | paper `#fffdf8`, ink outline, ink slab | `#1f1c17`, chalk outline, graphite slab |
| Primary button | orange, ink text, ink slab → bright orange on hover | same orange, ink text, graphite slab → orange slab on hover |
| Current nav item | ink pill, paper text | cream pill, ink text |
| Focus ring | ink | butter |
| Pastels | chips, bands, header fills | chips, 6 px bands, dots only |

Appearance follows `config/ui.ts` `appearance` (`system` by default) and the user's switch; ui's `THEME_SCRIPT` prevents a flash.

---

## 12. The docs site (strutvane-docs, Starlight)

**Today** (checked 2026-12-21, strutvane-docs `main` 36c7453): `src/styles/docs.css` (680 lines) already carries the portfolio look: `--pf-*` swatches, Bricolage + Inter + JetBrains Mono, 1.6 px outlines, hard shadows, a dot grid, dark as the default theme, light accent `#ac3a0a`.

**Goal:** the docs and the admin look like one product, from **one token source**.

1. **One source.** Strata's build writes `dist/tokens.css` (`@strutvane/design-strata/tokens.css`): every Strata colour, shadow, radius, font stack and motion token as plain `--strata-*` custom properties, for `:root` (light) and `:root[data-theme='dark']` (dark), generated from `src/tokens.ts` and `src/motion.ts` by `scripts/build-tokens-css.mjs`. (This file contains literals; it is a build output, not `design.stylesheet`, so the kit's scan doesn't apply. Test that it equals the tokens.)
2. **Docs maps Starlight onto it.** strutvane-docs adds `@strutvane/design-strata` as a dev dependency, imports `tokens.css`, and rewrites the top of `docs.css` so `--sl-color-*`, `--docs-*` and `--pf-*` point at `--strata-*`. The layout stays as it is.
3. **Align the differences:** outlines 1.6 px → 2 px; radius 18 px → 22 px (cards) and 11 px (small); mono JetBrains Mono → Geist Mono; dark slab `#000` → graphite; dark outline `#d9d1c2` → chalk `#ada596` *(or keep docs' brighter outline if the lead prefers it on long-reading pages: open question 4)*; focus ring as §9.2; motion tokens and the reduced-motion block from §7.5.
4. **Landing page:** a custom Starlight hero component: `display-xl` headline with one squiggled word ("Laravel's flow, **typed**." or the lead's wording), `strata-rise` reveal, the "blocks" flourish (`@strutvane/design-strata/flourish`, with a real "Tidy up" button), a butter marquee of packages (`strata-mq`, pauses on hover/focus), and link cards with tilt. All of it off under reduced motion.
5. **Components:** Starlight overrides that exist today (`Header`, `Sidebar`, `PageTitle`, …) restyle to Strata's buttons, pills, cards and badges; callouts use the badge tones; code blocks keep Expressive Code with a 2 px outline and `slab-5`.

Docs default theme stays **dark** (as today) unless the lead says otherwise (open question 5).

---

## 13. Default and installer (after ADR-0024 is accepted)

- `npm create strutvane` lists Strata first and marks it recommended; `--yes` picks Strata; `--design strata|crisp|vivid`.
  ```text
  ? Which design should your app use?
  ❯ Strata  Bold, clear and clean: ink outlines and paper layers (recommended)
    Crisp   Clean, minimal and dense, for heavy data work
    Vivid   Colourful, modern dashboards
  ```
- `node strut design:use strata` works (the framework's `DESIGNS` list gains `strata`).
- Existing apps keep their design: `config/ui.ts` and `strutvane.json` record it.
- Details and files: RFC-0028 §4 and the plan.

---

## 14. Testing (what "done" means for the package)

1. `designConformance(strata, { sources: ['src'], tokenFiles: ['src/tokens.ts'] })` passes (all six rules).
2. `test/tokens.test.ts`: every row of §3.5, both themes, every hue; frozen objects; `STRATA_DEFAULTS`.
3. `test/stylesheet.test.ts`: scoped to `[data-sv-design="strata"]`; uses every public token; declares every `--strata-*` variable of §3.6, §5 and §7.2; the reduced-motion block; no `@import`; no `!important` outside the reduced-motion block; no width above 375 px.
4. `test/skins.test.tsx` and `test/shell.test.tsx`: each slot spreads its prop bags, places ids, renders variants/sizes/states (as Crisp's tests do).
5. `test/screens.test.tsx`: axe 0 violations on the reference screens in both themes.
6. `test/csp.test.tsx`: works with a nonce and with `injectStyles={false}` + `strata.css`.
7. `test/motion.test.ts`: §7.5 rules; tilt hook does nothing under reduced motion, coarse pointers, or `tilt: false`; removes listeners on unmount.
8. `test/flourish.test.tsx`: lazy entry, `aria-hidden`, static under reduced motion, loop stops when hidden; bundle size budget checked in `test/package.test.ts`.
9. `test/package.test.ts`: exports, files, `strutvane` block, `tokens.css` equals the tokens.
10. **Visual regression** (plan task B10): screenshots of the reference screens at 375 × 812 and 1440 × 900, light and dark, in Chromium.
11. **Browser checklist** (contract §9, plan task B12): no sideways scroll, Lighthouse contrast, keyboard pass, reduced motion on.

Coverage thresholds: 90/90/85/90 (ecosystem standard).

---

## 15. Open questions for the lead

1. **Resting orange.** The primary button rests at `#d8582e` and lights to the exact `#ff5b1f` on hover, because the contract needs 3:1 against the card at every brand hue. Accept, or ask ui to relax the accent-on-surface rule for designs whose buttons always carry an outline (RFC-0028 §6.3)?
2. **First version number.** `0.5.0` to match the core train line (ui 0.5.0), or start at `0.1.0` like an add-on? (Recommendation: `0.5.0`, because designs release with the core train.)
3. **Crisp after the switch.** Keep Crisp as "dense data" in the installer list (recommended), or move it below Vivid?
4. **Docs dark outlines:** chalk `#ada596` (same as the admin) or the docs' brighter `#d9d1c2`?
5. **Docs default theme:** keep dark first, or light first like the portfolio?
6. **The blocks flourish in new apps:** off by default (this spec), or on for the sign-in screen of new apps?
7. **Visual regression tooling:** add Playwright (a new dev dependency, browser downloads in CI) or use the Edge already on the machine through a small script?

### 15.1 Answers (the lead and the coordinator, 2026-12-21; decision #150)

1. **Resting orange:** accepted by the lead ("it's ok"). Rest `#d8582e`, hover `#ff5b1f`.
2. **First version:** `0.5.0`, with the core train (coordinator, under the lead's standing instruction to decide routine points).
3. **Crisp after the switch:** stays in the installer list as the "dense data" choice (the lead: "yes").
4. **Docs dark outlines:** chalk `#ada596`, the same as the admin, so the docs and the package share one token source (the lead left it to the coordinator).
5. **Docs default theme:** both (the lead: "I want both"). The docs site follows the reader's system setting (`prefers-color-scheme`) and keeps the light/dark switch; light and dark are equally finished.
6. **Blocks flourish:** opt-in, off by default (coordinator).
7. **Visual regression:** no new heavy tooling now; use what Crisp and ui already use (coordinator).
