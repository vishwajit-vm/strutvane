# @strutvane/design-crisp: Low-Level Design

> - **npm:** `@strutvane/design-crisp`
> - **Version read:** 0.5.0
> - **Code read from:** repo `strutvane-design-crisp`, `main` (read-only snapshot)
> - **Laravel equivalent:** an admin theme
> - **Status:** released (0.5.0 core train); installer default
> - **Other file:** [HLD](HLD.md). Index: [architecture README](../README.md)

## 1. Source layout

```text
src/
  index.ts                # public exports
  design.ts               # createCrisp(), crisp, CrispOptions, CrispOptionsError
  tokens.ts               # every colour, shadow, size; the ONLY colour literals
  fonts.ts                # font stacks
  fonts.css               # @import of the fontsource files
  cx.ts                   # join class names
  icons.ts                # curated Tabler set by name
  illustrations.tsx       # EmptyArt, NotFoundArt, ForbiddenArt, ErrorArt, BrandMark
  shell/shell.tsx         # Shell, TopBar, PageHeader
  shell/sidebar.tsx       # Sidebar
  shell/auth-layout.tsx   # AuthLayout
  skins/button.tsx        # createButton(Icon), glyph-only labels
  skins/fields.tsx        # Input, Textarea, Select, Checkbox, Field
  skins/surfaces.tsx      # Card, Badge, Alert, Table, Chip, Skeleton
  skins/overlays.tsx      # Dialog, Popover, Toast
  skins/icon.tsx          # createIcon(icons)
  styles/index.ts         # CRISP_STYLESHEET in cascade order
  styles/base.ts          # root type, focus, keyframes, reduced motion
  styles/shell.ts         # frame, sidebar, top bar, page header, auth, breakpoints
  styles/controls.ts      # buttons, inputs, fields
  styles/surfaces.ts      # cards, tables, dialogs, popovers, toasts, skeletons
  styles/parts.ts         # the data-sv-part hooks of ui
  styles/screens.ts       # add-on admin screens and many-to-many links
scripts/build-css.mjs     # writes dist/crisp.css, dist/fonts.css, dist/css.d.mts
tsdown.config.ts          # one ESM entry
test/                     # conformance, csp, design, package, screens, shell, skins, stylesheet, tokens, types
```

## 2. Public API

| Subpath | Exports |
|---|---|
| `.` | `crisp`, `createCrisp`, `CrispOptions`, `CrispOptionsError`, `CRISP_FONTS`, `CRISP_ICONS`, `CRISP_ICON_NAMES`, `CrispIconComponent`, `CrispIconProps`, `BrandMark`, `EmptyArt`, `ErrorArt`, `ForbiddenArt`, `NotFoundArt`, `CRISP_STYLESHEET`, `CRISP_DEFAULTS`, `crispChartPalette`, `crispDark`, `crispLight`, `crispScale` |
| `./crisp.css` | full generated stylesheet |
| `./fonts.css` | Inter Variable and Geist Mono (400, 500) imports |

```ts
createCrisp(options?: { icons?: Record<string, CrispIconComponent> }): Design
export const crisp: Design = createCrisp()
```

`sideEffects` is `["*.css"]`, so bundlers keep CSS imports and drop unused JavaScript.

## 3. Module by module

### 3.1 design.ts

```mermaid
%% createCrisp and its error.
classDiagram
  class CrispOptions {
    +icons Record
  }
  class CrispOptionsError {
    +problems List~string~
  }
  class Design {
    +name string
    +tokens light and dark
    +skins SkinSlots
    +shell ShellSlots
  }
  CrispOptions ..> Design : createCrisp builds
  CrispOptions ..> CrispOptionsError : invalid options throw
```

1. `iconProblems` checks each name against `^[a-z0-9]+(?:-[a-z0-9]+)*$` and that each value is a function or object.
2. The icons are merged over `CRISP_ICONS` and frozen.
3. `defineDesign` validates everything again.

### 3.2 Tokens: colours, light and dark

| Role | CSS variable | Light | Dark |
|---|---|---|---|
| `bg` | `--sv-bg` | `#f7f7f8` | `#09090b` |
| `surface` | `--sv-surface` | `#ffffff` | `#111113` |
| `surfaceSubtle` | `--sv-surface-subtle` | `#f4f4f5` | `#18181b` |
| `surfaceMuted` | `--sv-surface-muted` | `#ebebed` | `#222226` |
| `fg` | `--sv-fg` | `#0b0b0f` | `#ededef` |
| `fgMuted` | `--sv-fg-muted` | `#52525b` | `#a1a1aa` |
| `border` | `--sv-border` | `#e6e6e9` | `#232327` |
| `input` | `--sv-input` | `#8a8a93` | `#65656d` |
| `accent` | `--sv-accent` | `oklch(0.51 0.195 var(--brand-hue))` | `oklch(0.52 0.165 var(--brand-hue))` |
| `accentHover` | `--sv-accent-hover` | `oklch(0.46 0.19 var(--brand-hue))` | `oklch(0.48 0.16 var(--brand-hue))` |
| `accentFg` | `--sv-accent-fg` | `#ffffff` | `#ffffff` |
| `accentSubtle` | `--sv-accent-subtle` | `oklch(0.957 0.018 var(--brand-hue))` | `oklch(0.248 0.053 var(--brand-hue))` |
| `accentText` | `--sv-accent-text` | `oklch(0.48 0.19 var(--brand-hue))` | `oklch(0.75 0.13 var(--brand-hue))` |
| `ring` | `--sv-ring` | `oklch(0.51 0.195 var(--brand-hue))` | `oklch(0.68 0.17 var(--brand-hue))` |
| `danger` | `--sv-danger` | `#c9372c` | `#d4392e` |
| `dangerHover` | `--sv-danger-hover` | `#b22d23` | `#bd3128` |
| `dangerFg` | `--sv-danger-fg` | `#ffffff` | `#ffffff` |
| `dangerSubtle` | `--sv-danger-subtle` | `#fdeceb` | `#2c1313` |
| `dangerText` | `--sv-danger-text` | `#b42318` | `#ff8a80` |
| `success` | `--sv-success` | `#1f9d55` | `#30a46c` |
| `successSubtle` | `--sv-success-subtle` | `#e9f6ef` | `#0f2419` |
| `successText` | `--sv-success-text` | `#157046` | `#4cc38a` |
| `warning` | `--sv-warning` | `#d98b00` | `#e5a000` |
| `warningSubtle` | `--sv-warning-subtle` | `#fdf4e3` | `#2a1f0b` |
| `warningText` | `--sv-warning-text` | `#8a5300` | `#f2b84b` |
| `overlay` | `--sv-overlay` | `rgb(9 9 11 / 0.32)` | `rgb(0 0 0 / 0.6)` |
| `mark` | `--sv-mark` | `#fdf0c4` | `#4a3b00` |
| `markFg` | `--sv-mark-fg` | `#0b0b0f` | `#fff6cc` |

Shadows:

| Shadow | Light | Dark |
|---|---|---|
| `shadow.sm` | `0 1px 2px rgb(16 16 24 / 0.06), 0 1px 1px rgb(16 16 24 / 0.03)` | `0 1px 2px rgb(0 0 0 / 0.5)` |
| `shadow.pop` | `0 0 0 1px rgb(16 16 24 / 0.04), 0 4px 8px -2px rgb(16 16 24 / 0.08), 0 16px 32px -8px rgb(16 16 24 / 0.14)` | `0 0 0 1px rgb(255 255 255 / 0.06), 0 8px 16px -4px rgb(0 0 0 / 0.5), 0 24px 48px -12px rgb(0 0 0 / 0.6)` |

### 3.3 Sizes

| Size role | Value |
|---|---|
| `radiusSm` | `calc(var(--radius) * 0.5)` |
| `radiusMd` | `var(--radius)` |
| `radiusLg` | `calc(var(--radius) * 1.5)` |
| `controlHeight` | `calc(32px * var(--density))` |
| `rowHeight` | `calc(40px * var(--density))` |
| `space` | `calc(4px * var(--density))` |
| `sidebarWidth` | `240px` |
| `fontSizeSm` | `0.75rem` |
| `fontSize` | `0.8125rem` |
| `fontSizeLg` | `1.25rem` |

At the default radius 6px: 3px, 6px, 9px. At density 1: 32px controls, 40px rows, 4px spacing unit. The list's compact toggle multiplies control and row height by 0.8.

### 3.4 Chart palette

| Series | CSS variable | Light | Dark |
|---|---|---|---|
| 1 | `--sv-chart-1` | `oklch(0.51 0.195 var(--brand-hue))` | `oklch(0.68 0.17 var(--brand-hue))` |
| 2 | `--sv-chart-2` | `oklch(0.78 0.09 var(--brand-hue))` | `oklch(0.43 0.12 var(--brand-hue))` |
| 3 | `--sv-chart-3` | `#a1a1aa` | `#71717a` |
| 4 | `--sv-chart-4` | `#d4d4d8` | `#3a3a41` |

Series 1 is the accent and keeps 3:1 on the card. Series 2 is a pale accent, then two neutrals, so one series always leads. ui charts draw with `--sv-chart-1`.

### 3.5 Defaults and public tokens

`CRISP_DEFAULTS = { brandHue: 272, radius: '6px', density: 1 }`. Light and dark accent roles are `oklch(L C var(--brand-hue))`, so changing the hue changes the whole family.

### 3.6 Fonts

| Token | Stack |
|---|---|
| `sans` | `'Inter Variable', 'Inter', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif` |
| `mono` | `'Geist Mono', ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace` |

`fonts.css` imports `@fontsource-variable/inter/wght.css` and `@fontsource/geist-mono/400.css` and `500.css`. Both are OFL 1.1.

### 3.7 Shell slots

```mermaid
%% The shell slots and the pieces they receive.
classDiagram
  class Shell {
    +skipLink node
    +sidebar node
    +topBar node
    +main node
    +navOpen boolean
    +onCloseNav() void
  }
  class Sidebar {
    +label string
    +brand node
    +groups list
  }
  class TopBar {
    +menuButton node
    +search node
    +actions node
  }
  class PageHeader {
    +title node
    +titleId string
  }
  class AuthLayout {
    +appName string
  }
  Shell o-- Sidebar : places
  Shell o-- TopBar : places
```

1. **Shell:** skip link first, a scrim when the drawer is open, the sidebar column, then an inset panel with the top bar and `main`.
2. **Sidebar:** brand tile and app name, one list per group; the current page is a raised chip; badges are mono and `aria-hidden` (the accessible name already holds them).
3. **TopBar:** menu button (narrow only), search trigger as a quiet field, actions on the right.
4. **PageHeader:** breadcrumbs above a row of back, title, meta and actions; the title keeps a 16rem basis so actions wrap on phones.
5. **AuthLayout:** app name over one 400px card on a faint dot grid. It adds no `main` (ui already does).

### 3.8 Skins

| Skin | Notes |
|---|---|
| `Button` | `svc-button-<variant>`, default `secondary`, `type="button"`; a glyph label such as a menu symbol next to an `icon` is replaced by the icon (`isGlyphLabel`) |
| `Input`, `Textarea` | native control with `svc-control` |
| `Select` | native select wrapped with a chevron |
| `Checkbox` | native checkbox, `accent-color` |
| `Field` | label, required `*` (`aria-hidden`), control, help with `helpId`, error with icon and `errorId` |
| `Card` | `section` |
| `Badge` | 6px dot plus text |
| `Alert` | tone class, passes `role`, `tabIndex`, `ref` |
| `Table` | positioned scroll box around `table`, `data-sv-density` |
| `Chip` | label and remove button |
| `Skeleton` | 1 to 20 pulsing lines, `aria-hidden` |
| `Dialog` | scrim and panel, `h2` with `titleId`, footer; sizes `sm`, `md`, `lg` |
| `Popover` | floating panel |
| `Toast` | tone dot, message, action, dismiss |
| `Icon` | draws a curated icon, `aria-hidden`, or nothing |

### 3.9 Icons and illustrations

`icons.ts` imports about 100 Tabler icons one by one (deep imports), so only those end up in the bundle. `CRISP_ICON_NAMES` lists them. A resource's `ui.icon` outside the set draws nothing until added with `createCrisp({ icons })`.

Illustrations are small original SVGs (viewBox 120 by 96) painted only with `svc-art-*` classes, so they follow the theme. `BrandMark` is a 24px tile.

## 4. Flows in detail

### 4.1 Building the design (`design.ts` -> `createCrisp()`)

```mermaid
%% From options to a frozen design.
sequenceDiagram
  autonumber
  participant A as App code
  participant C as createCrisp
  participant I as createIcon
  participant D as defineDesign
  A->>C: options
  C->>C: iconProblems
  alt bad options
    C-->>A: CrispOptionsError
  else ok
    C->>I: merged frozen icon map
    C->>D: tokens, scale, fonts, shell, skins, palette, art, stylesheet
    D-->>A: frozen Design
  end
```

1. Options are validated.
2. The `Icon` skin is made once per design, so its identity is stable.
3. `Button` is made with the same icon component.
4. `defineDesign` freezes the result.

### 4.2 Injecting styles (`@strutvane/ui` → `src/design/stylesheet.ts`)

1. `DesignProvider` calls `designStylesheet(crisp, { overrides })`.
2. It writes defaults, tokens, the compact step, light and dark blocks, then `CRISP_STYLESHEET`, then the app's overrides.
3. All Crisp rules start with `[data-sv-design="crisp"]` (`R` in `styles/base.ts`).

### 4.3 Building the CSS file (`scripts/build-css.mjs`)

```mermaid
%% Build output.
sequenceDiagram
  autonumber
  participant T as tsdown
  participant B as build-css.mjs
  participant F as dist
  T->>F: index.mjs and types
  B->>F: import built crisp
  B->>F: write crisp.css with designStylesheet
  B->>F: copy fonts.css and write css.d.mts
```

1. The CSS comes from the built code, so it cannot drift from the injected style.
2. `css.d.mts` makes `import '...crisp.css'` type-check.

### 4.4 The drawer (narrow screens)

1. ui sets `navOpen` when the menu button is pressed.
2. `Shell` sets `data-nav-open`; below 64rem the column becomes a fixed drawer that slides in.
3. A click on the scrim calls `onCloseNav`. ui also closes it on a path change.

## 5. Types and schemas

| Type | Fields |
|---|---|
| `CrispOptions` | `icons?: Record<string, CrispIconComponent>` |
| `CrispIconProps` | props accepted by the icon component (at least `className`, `aria-hidden`) |
| `ThemeTokens` (from ui) | `color` (28 roles), `shadow {sm, pop}` |
| `ScaleTokens` | 10 size roles |

No database schema.

## 6. State machines

None of its own: Crisp is stateless. The only state around it is the theme preference and the drawer, both owned by ui.

```mermaid
%% The drawer, owned by ui, drawn by Crisp.
stateDiagram-v2
  [*] --> Closed
  Closed --> Open : menu button
  Open --> Closed : scrim, link or Escape
```

1. Crisp renders the scrim only while open.

## 7. Errors

| Error | When |
|---|---|
| `CrispOptionsError` | unusable icon names or values; lists every problem in `problems` |
| `DesignError` (from ui) | the definition fails validation |

No HTTP error codes.

## 8. Configuration resolution

1. Design defaults on `:where(:root)` (zero specificity).
2. The app's `theme.css` `:root` values win over them.
3. `overrides` (or the `brand` prop) are written on the design root and win over both.
4. Invalid override values are dropped.

```css
/* resources/ui/theme.css */
:root { --brand-hue: 150; --radius: 4px; --density: 0.9; }
```

### 8.1 Stylesheet highlights

| Area | Rules |
|---|---|
| Type | 13px body, line height 1.54, `h1` `--sv-font-size-lg` 600 |
| Focus | 2px `--sv-ring` outline, 2px offset on `:focus-visible` |
| Frame | grid: sidebar width plus `minmax(0,1fr)`; inset panel with 8px margin |
| Top bar | 48px minimum, hairline below |
| Buttons | 1px hairline; primary accent; ghost muted; danger solid |
| Inputs | `--sv-input` outline (3:1), accent border and ring on focus, danger on `aria-invalid` |
| Widgets | `widget-grid` is 12 columns with 12px gap; one column on phones |

### 8.2 Motion and reduced motion

| Keyframe | Used for | Time |
|---|---|---|
| `svc-pop-in` | dialogs, popovers | 140 ms |
| `svc-fade-in` | scrim, overlay | 160 ms |
| `svc-rise-in` | toasts | 220 ms |
| `svc-slide-in` | drawer | 220 ms |
| `svc-pulse` | skeletons | 1.6 s loop |

Transitions on buttons, inputs, rows and links are 100 to 140 ms. Under `prefers-reduced-motion: reduce` every animation and transition under the root becomes 1 ms and runs once.

### 8.3 Breakpoints

| Width | Change |
|---|---|
| up to 64rem | drawer sidebar, full-bleed panel, menu button shown |
| up to 40rem | search on its own row, smaller auth card padding |
| up to 48rem | screen layouts stack (`styles/screens.ts`) |

No horizontal scroll at 375 px: content columns have `min-width: 0`, tables scroll inside their own box.

## 9. Extension points

| Need | How |
|---|---|
| Brand colour, font, radius, density | public tokens |
| More icons | `createCrisp({ icons })` |
| Reuse tokens in your own screens | `crispLight`, `crispDark`, `crispScale`, `crispChartPalette` |
| Your own design | copy the structure and call `defineDesign`; test with `designConformance` |
| Eject the whole design *(planned)* | `design:eject` is mentioned by Vivid's docs; no such command exists in the framework snapshot's design commands |

## 10. Tests

| File | What it checks |
|---|---|
| `conformance.test.ts` | `designConformance(crisp, { sources: ['src'], tokenFiles: ['src/tokens.ts'] })` |
| `tokens.test.ts` | contrast and token behaviour |
| `stylesheet.test.ts` | stylesheet rules |
| `csp.test.tsx` | no inline styles or HTML injection; one nonced style tag; `injectStyles={false}` |
| `shell.test.tsx`, `skins.test.tsx` | slots spread props and place ids |
| `screens.test.tsx` | reference screens |
| `design.test.tsx`, `types.test-d.ts`, `package.test.ts` | options, types, package manifest |

Run with `npm run ci` (biome, tsc, vitest with coverage, tsdown, CSS build).

The conformance rules are: all slots present; contrast for every `CONTRAST_PAIRS` entry plus chart 1 at hues in 15° steps; no colour literal outside `tokens.ts`; each override token changes the result and is injected; no fixed width over 375 px; zero axe violations and no overflow on every reference screen.

## 11. Limits and open items

- The contract has no icon-only flag for `Button`, so Crisp detects glyph labels by their characters (README, "Contract notes").
- No private colour roles: Crisp maps its extra mockup colours onto existing roles.
- ui has no dedicated palette slot.
- Charts show one series, so series 2 to 4 are only for apps' own screens.
- Browser-only checks (screenshots at 375 px and 1440 px) are manual.
