# @strutvane/design-strata: Low-Level Design

> - **npm:** `@strutvane/design-strata`
> - **Version read:** 0.4.0, going to 0.5.0
> - **Code read from:** repo `strutvane-design-strata`, branch `feat/strata-0.1` (PR open)
> - **Laravel equivalent:** an admin theme
> - **Status:** not released
> - **Other file:** [HLD](HLD.md). Index: [architecture README](../README.md)

## 1. Source layout

```text
src/
  index.ts                  # public exports
  design.ts                 # createStrata(), strata, option checks
  tokens.ts                 # colours, shadows, sizes, chart palette, defaults
  tokens-css.ts             # builds tokens.css for pages outside the admin
  motion.ts                 # durations, easings, keyframes
  fonts.ts                  # font stacks and fallback @font-face rules
  fonts.css                 # fontsource imports
  tilt.ts                   # pointer tilt hook
  cx.ts                     # join class names
  icons.ts                  # curated Tabler set
  illustrations.tsx         # brand mark and layered pictures
  shell/shell.tsx           # createShell(), TopBar, PageHeader
  shell/sidebar.tsx         # Sidebar
  shell/auth-layout.tsx     # createAuthLayout(), lazy blocks, boundary
  skins/button.tsx          # createButton(Icon), spinner when busy
  skins/fields.tsx          # Input, Textarea, Select, Checkbox, Field
  skins/surfaces.tsx        # Card, Badge, Alert, Table, Chip, Skeleton
  skins/overlays.tsx        # Dialog, Popover, Toast
  skins/icon.tsx            # createIcon(icons)
  styles/index.ts           # STRATA_STYLESHEET in cascade order
  styles/base.ts            # derived --strata-* variables, slabs, layers, base type
  styles/motion.ts          # keyframes and reduced-motion block
  styles/shell.ts           # frame, sidebar, top bar, auth, breakpoints
  styles/controls.ts        # buttons, inputs, checkbox
  styles/surfaces.ts        # cards, tables, dialogs, toasts
  styles/parts.ts           # ui data-sv-part hooks
  styles/screens.ts         # add-on screens and links
  flourish/index.ts         # ./flourish entry
  flourish/blocks.tsx       # the blocks component
  flourish/physics.ts       # gravity, collision, layouts
  flourish/styles.ts        # block CSS
scripts/build-css.mjs       # strata.css, fonts.css, tokens.css, css.d.mts
scripts/font-metrics.mjs    # computes the fallback face numbers
tsdown.config.ts            # two entries: index and flourish
test/                       # conformance, csp, design, flourish, fonts, motion, package, screens, shell, skins, stylesheet, tilt, tokens, tokens-css, types
```

## 2. Public API

| Subpath | Exports |
|---|---|
| `.` | `strata`, `createStrata`, `StrataOptions`, `StrataOptionsError`, `strataOptionProblems`, `StrataFlourish`, `STRATA_FONTS`, `STRATA_DISPLAY_FONT`, `STRATA_ICONS`, `STRATA_ICON_NAMES`, `BrandMark`, `EmptyArt`, `ErrorArt`, `ForbiddenArt`, `NotFoundArt`, `STRATA_MOTION`, `STRATA_STYLESHEET`, `usePointerTilt`, `MAX_TILT_DEG`, `strataLight`, `strataDark`, `strataScale`, `strataChartPalette`, `STRATA_DEFAULTS` and their types |
| `./flourish` | `Blocks`, `BlocksProps`, `FLOURISH_CSS` |
| `./strata.css`, `./fonts.css`, `./tokens.css` | CSS files |

```ts
createStrata(options?: { icons?; flourish?: 'none' | 'blocks'; tilt?: boolean }): Design
strataOptionProblems(options: unknown): string[]
usePointerTilt(ref, options?: { enabled?: boolean; selector?: string }): void
```

## 3. Module by module

### 3.1 design.ts

```mermaid
%% Options and errors.
classDiagram
  class StrataOptions {
    +icons Record
    +flourish StrataFlourish
    +tilt boolean
  }
  class StrataOptionsError {
    +problems List~string~
  }
  class Design {
    +name string
  }
  StrataOptions ..> Design : createStrata
  StrataOptions ..> StrataOptionsError : invalid
```

1. `strataOptionProblems` refuses unknown keys, a non-boolean `tilt`, a `flourish` outside `'none'` and `'blocks'`, bad icon names and non-components (function, or object with `$$typeof`).
2. Options are copied before checking, so the checked values are the used values.
3. `createShell({ tilt })` and `createAuthLayout({ flourish })` bake the options into slots.

### 3.2 Tokens: colours, light and dark

| Role | CSS variable | Light | Dark |
|---|---|---|---|
| `bg` | `--sv-bg` | `#f4efe6` | `#15130f` |
| `surface` | `--sv-surface` | `#fffdf8` | `#1f1c17` |
| `surfaceSubtle` | `--sv-surface-subtle` | `#f9f5ee` | `#27231d` |
| `surfaceMuted` | `--sv-surface-muted` | `#ece5d8` | `#322d26` |
| `fg` | `--sv-fg` | `#15130f` | `#f4efe6` |
| `fgMuted` | `--sv-fg-muted` | `#625d55` | `#ada596` |
| `border` | `--sv-border` | `#ddd5c6` | `#4a453c` |
| `input` | `--sv-input` | `#3b3832` | `#8f887b` |
| `accent` | `--sv-accent` | `oklch(0.62 0.17 var(--brand-hue))` | `oklch(0.62 0.17 var(--brand-hue))` |
| `accentHover` | `--sv-accent-hover` | `oklch(0.6835 0.21 var(--brand-hue))` | `oklch(0.6835 0.21 var(--brand-hue))` |
| `accentFg` | `--sv-accent-fg` | `#15130f` | `#15130f` |
| `accentSubtle` | `--sv-accent-subtle` | `oklch(0.955 0.03 var(--brand-hue))` | `oklch(0.3 0.06 var(--brand-hue))` |
| `accentText` | `--sv-accent-text` | `oklch(0.49 0.145 var(--brand-hue))` | `oklch(0.8 0.12 var(--brand-hue))` |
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

Shadows (hard, offset, not blurred):

| Shadow | Light | Dark |
|---|---|---|
| `shadow.sm` | `3px 3px 0 #15130f` | `3px 3px 0 #4a453c` |
| `shadow.pop` | `6px 6px 0 #15130f` | `6px 6px 0 #4a453c` |

Named palette (`STRATA_PALETTE`, used by `tokens.css` and comments): cream, paper, ink, ink2, muted, orange `#ff5b1f`, lilac `#b9a6ff`, mint `#9fe8c8`, sky `#9fd0ff`, peach `#ffb59a`, rose `#ff8fb1`, butter `#ffe07a`, chalk `#ada596`, graphite `#4a453c`.

### 3.3 Three contrast decisions

| Decision | Reason (from the token file) |
|---|---|
| Ink text on orange, never white | white on `#ff5b1f` is 3.1:1; ink is 5.98:1 |
| Resting button is a deeper orange `oklch(0.62 0.17 h)` | the contract needs 3:1 on the card at every hue; the exact orange is `accentHover` |
| Orange words darker than orange fills in light | `accentText` is 5.85:1 on cream; bright orange for words only in dark |

### 3.4 Sizes

| Size role | Value |
|---|---|
| `radiusSm` | `calc(var(--radius) * 0.375)` |
| `radiusMd` | `calc(var(--radius) * 0.5)` |
| `radiusLg` | `var(--radius)` |
| `controlHeight` | `calc(36px * var(--density))` |
| `rowHeight` | `calc(44px * var(--density))` |
| `space` | `calc(4px * var(--density))` |
| `sidebarWidth` | `264px` |
| `fontSizeSm` | `0.75rem` |
| `fontSize` | `0.875rem` |
| `fontSizeLg` | `1.375rem` |

At radius 22px: 8.25 / 11 / 22px. Pills use `--strata-pill: calc(var(--radius) * 45)`, so `--radius: 0` makes square buttons.

### 3.5 Chart and category colours

| Series | CSS variable | Light | Dark |
|---|---|---|---|
| 1 | `--sv-chart-1` | `oklch(0.62 0.17 var(--brand-hue))` | `oklch(0.6835 0.21 var(--brand-hue))` |
| 2 | `--sv-chart-2` | `#b9a6ff` | `#b9a6ff` |
| 3 | `--sv-chart-3` | `#9fe8c8` | `#9fe8c8` |
| 4 | `--sv-chart-4` | `#9fd0ff` | `#9fd0ff` |
| 5 | `--sv-chart-5` | `#ffb59a` | `#ffb59a` |
| 6 | `--sv-chart-6` | `#ff8fb1` | `#ff8fb1` |
| 7 | `--sv-chart-7` | `#ffe07a` | `#ffe07a` |

Series 2 to 7 are the pastels in fixed order (lilac, mint, sky, peach, rose, butter). ui draws one series, so only series 1 appears on built-in charts.

### 3.6 Derived variables

The design may not hold colour literals in its stylesheet. It defines variables that point at roles.

| Variable | Light points at | Dark points at |
|---|---|---|
| `--strata-outline` | `fg` | `fgMuted` |
| `--strata-slab` | `fg` | `border` |
| `--strata-slab-hover` | `fg` | `accentHover` |
| `--strata-display-accent` | `accentText` | `accentHover` |
| `--strata-hover-fill` | `mark` | `mark` |
| `--strata-on-pastel` | `markFg` | `markFg` |
| `--strata-lilac` to `--strata-butter` | `chart-2` to `chart-7` | same |

**Slabs:** `--strata-slab-0` (pressed) to `-8` (dialogs), for example 2px chips, 3px buttons, 6px cards, 12px dialogs.

**Layers (z-index):** raised 1, sticky 10, top bar 20, scrim 39, drawer 40, dialog 50, popover 60, toast 70, skip link 80.

### 3.7 Fonts

| Use | Stack |
|---|---|
| Display (`--strata-font-display`) | `'Bricolage Grotesque Variable', 'Strata Display Fallback', 'Inter Variable', ...` |
| Body (`fonts.sans`) | `'Inter Variable', 'Strata Inter Fallback', ...` |
| Mono | `'Geist Mono', 'Strata Mono Fallback', ...` |

Fallback faces tune Arial and Courier New so text does not jump while fonts load: Display `size-adjust:112.05%`, Inter `107.35%`, Mono `99.98%` (with ascent and descent overrides). `scripts/font-metrics.mjs` computes them.

### 3.8 Shell

| Slot | Behaviour |
|---|---|
| `Shell` | skip link first, scrim while `navOpen`, sidebar column, body with top bar and `main`; installs tilt |
| `Sidebar` | paper with an ink rule, brand mark and app name, mono eyebrow groups, pill links |
| `TopBar` | floating outlined pill with menu, search and actions |
| `PageHeader` | mono breadcrumbs, display title, actions that wrap |
| `AuthLayout` | app name and thick card; with `flourish: 'blocks'` also a hero column with the headline "<app name>, in layers." |

### 3.9 Skins

| Skin | Notes |
|---|---|
| `Button` | pill; when `aria-busy` shows a spinner instead of the icon; glyph labels replaced by the icon |
| `Input`, `Textarea`, `Select` | cream fields, 2px `input` outline, orange slab on focus |
| `Checkbox` | ink fill with a tick that pops |
| `Field` | label, `*`, help and error with ids and icon |
| `Card`, `Badge`, `Alert`, `Table`, `Chip`, `Skeleton` | paper sheets, mono badges with a dot, sticky mono header |
| `Dialog`, `Popover`, `Toast` | thick sheets with slabs |
| `Icon` | curated Tabler set, own properties only |

## 4. Flows in detail

### 4.1 Lazy blocks (`shell/auth-layout.tsx`)

```mermaid
%% Load path with real names.
sequenceDiagram
  autonumber
  participant H as Hero
  participant W as useWideScreen
  participant Z as LazyBlocks
  participant L as loadBlocks
  participant X as DecorationBoundary
  H->>W: matchMedia min-width 64rem
  W-->>H: wide
  H->>X: wrap Suspense
  X->>Z: render
  Z->>L: import flourish/blocks
  alt rejected
    L-->>Z: Nothing component
  else ok
    L-->>Z: Blocks
  end
```

1. `lazy(() => loadBlocks())` never rejects.
2. `DecorationBoundary` catches errors thrown while drawing.

### 4.2 Physics loop (`flourish/blocks.tsx`, `physics.ts`)

1. Six letters ("STRATA", up to 12 custom) become bodies; `dropLayout` uses a small seeded random for repeatable positions.
2. `step` applies gravity (2200), floor bounce (0.35), friction and collisions, and clamps `dt` to 1/30 s.
3. Rest is detected by distance moved, not speed, so stacked blocks settle and the loop stops.
4. The loop pauses when the tab is hidden or the stage is off screen.
5. Under reduced motion the blocks are placed by `tidyLayout` and never animate.
6. A labelled button (or double click) tidies them.

```mermaid
%% One frame.
flowchart LR
  tick["requestAnimationFrame tick"]:::pkg
  step["step bodies"]:::pkg
  draw["set transform on each block"]:::pkg
  dec{"moving or dragging<br/>and visible"}:::pkg
  stop["stop loop"]:::pkg
  tick --> step --> draw --> dec
  dec -- "yes" --> tick
  dec -- "no" --> stop
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. A still scene costs no CPU.

### 4.3 Tilt (`tilt.ts`)

1. `tiltAllowed` needs `(hover: hover) and (pointer: fine)` and no reduced motion.
2. `cardOf` picks `[data-sv-part="home-sections"] a, .strata-card-link`, never inside `form, table, [role="dialog"], [role="grid"]`, never with a control inside.
3. `tiltFor` gives angles up to `MAX_TILT_DEG` (6).
4. Updates are batched with `requestAnimationFrame`; leave or unmount removes the variables.

### 4.4 Build (`scripts/build-css.mjs`)

1. `strata.css` comes from the built design through `designStylesheet`.
2. `tokens.css` comes from `buildTokensCss()` (source), re-pointing `--sv-*` to `--strata-*` and `--radius` to `--strata-radius`.
3. A test checks that the two agree.

## 5. Types and schemas

| Type | Fields |
|---|---|
| `StrataOptions` | `icons?`, `flourish?`, `tilt?` |
| `StrataMotion` | `duration` (instant 80, quick 150, base 200, chip 250, enter 320, modal 400, logo 600, reveal 900 ms), `easing` |
| `Body` / `Bounds` | `x, y, vx, vy` / `width, height, size` |
| `PointerTiltOptions` | `enabled?`, `selector?` |

No database schema.

## 6. State machines

```mermaid
%% Button states that Strata draws.
stateDiagram-v2
  [*] --> Rest
  Rest --> Lifted : hover
  Lifted --> Pressed : pointer down
  Pressed --> Lifted : release
  Lifted --> Rest : leave
  Rest --> Busy : aria-busy
  Busy --> Rest : done
```

1. Lifted moves 2px up-left and the slab grows; pressed sinks with no slab.
2. Under reduced motion nothing travels; only fills and slabs change.

## 7. Errors

| Error | When |
|---|---|
| `StrataOptionsError` | invalid options |
| `DesignError` (ui) | invalid design definition |

No HTTP error codes.

## 8. Configuration resolution

1. `STRATA_DEFAULTS = { brandHue: 38, radius: '22px', density: 1 }` on `:where(:root)`.
2. App `theme.css` wins over defaults.
3. `overrides` on the design root win.
4. `tokens.css` uses its own names: `--strata-brand-hue`, `--strata-radius`, `--strata-density`.

### 8.1 Motion

| Where | Motion |
|---|---|
| Buttons | hover lift 2px, press sink, 150 ms |
| Ghost buttons, nav, tabs | butter fill and 1 to 2px nudge |
| Link cards | lift 3px, bigger slab, arrow slides, optional tilt |
| Chips | hop and tilt -3°, 250 ms bounce |
| Brand mark | one spin, 600 ms |
| Popovers, dialogs, toasts | pop in 200 ms, spring 400 ms, slide 400 ms |
| Drawer | slide 320 ms |
| Form error | one shake 350 ms |
| Widgets | rise 320 ms, staggered, first six |
| Loading | spinner 1 s, skeleton pulse 1.4 s |

Tables, forms and widgets do not move on hover. Keyframes are named `strata-*` (`STRATA_KEYFRAMES`).

**Reduced motion** (`styles/motion.ts`): everything under the root gets `animation:none` and `transition-duration:0.01ms`, and every class in the `MOVING` list gets `transform:none`. A test fails if a new hover transform is not listed.

### 8.2 Breakpoints

| Width | Change |
|---|---|
| below 64rem | drawer sidebar, full-width top bar, flourish off |
| 64rem and up | floating pill top bar, larger padding |
| 80rem and up | extra gutter (`shell.ts`) |
| 48rem and up | 12-column widget grid; below, one column |
| 40rem and below | phone tweaks |

### 8.3 Rules on data screens

No physics, tilt or bouncing on data screens. One primary button per action area. No pastel fills on large areas in dark. No blur or glare; depth only from slabs.

## 9. Extension points

| Need | How |
|---|---|
| Brand | public tokens |
| Icons | `createStrata({ icons })` |
| Sign-in blocks | `createStrata({ flourish: 'blocks' })` |
| Own cards with tilt | `usePointerTilt` and class `strata-card-link` |
| Blocks on a landing page | `Blocks` and `FLOURISH_CSS` from `./flourish` |
| Non-admin pages | `tokens.css` |
| Animate your own pages | `STRATA_MOTION` |

## 10. Tests

| File | Checks |
|---|---|
| `conformance.test.ts` | `designConformance` (contrast at 24 hues, no literals, overrides, 375 px, axe) |
| `tokens.test.ts`, `tokens-css.test.ts` | contrast proof rows; CSS matches tokens |
| `motion.test.ts` | durations, keyframes, reduced motion covers every mover |
| `csp.test.tsx` | no inline styles |
| `design`, `shell`, `skins`, `screens` tests | options and slots |
| `flourish.test.tsx`, `tilt.test.tsx` | physics, lifecycle, lazy loading, size budget, tilt rules |
| `fonts`, `stylesheet`, `package`, `types` | manifest, fonts, types |

`NEXT.md` reports 220 tests passing three runs in a row on 2026-12-21 *(agent-reported; not re-run for this document)*.

## 11. Limits and open items

- Not published; needs npm setup, a version PR and a tooling sync target.
- The installer and `design:use` do not offer Strata yet.
- No visual check in a real browser was done on the branch; screenshots are planned.
- ui has no display-font slot, so `--font-sans` changes body text only.
- ui draws one chart series and no grid lines, so chart styling is limited.
- ui has no problem page with status and code chips; errors use the empty state.
- Toasts (z 70) sit above dialogs (z 50), as the spec's layer table says; on phones a full-width toast can cover dialog buttons briefly.
- Open hardening item, tracked privately.
