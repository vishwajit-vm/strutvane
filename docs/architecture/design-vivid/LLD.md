# @strutvane/design-vivid: Low-Level Design

> - **npm:** `@strutvane/design-vivid`
> - **Version read:** 0.5.0
> - **Code read from:** repo `strutvane-design-vivid`, `main` (read-only snapshot)
> - **Laravel equivalent:** a colourful admin theme
> - **Status:** released (0.5.0 core train)
> - **Other file:** [HLD](HLD.md). Index: [architecture README](../README.md)

## 1. Source layout

```text
src/
  index.ts             # public exports
  vivid.ts             # the vivid Design object (defineDesign)
  with-icons.ts        # withIcons(extra): Vivid with more Tabler icons
  tokens.ts            # colours, shadows, sizes, fonts, chart palette, defaults
  shell.tsx            # Shell, Sidebar, TopBar, AuthLayout, PageHeader
  rail.ts              # icon-rail preference in localStorage
  skins.tsx            # all component skins
  icons.tsx            # VIVID_ICONS, createIconSkin, lookupIcon, Icon
  illustrations.tsx    # AuthArt, Empty, NotFound, Forbidden, ErrorPicture, LogoMark
  styles.ts            # VIVID_STYLESHEET
  stylesheet-file.ts   # vividStylesheet(overrides), FONTS_CSS
scripts/build-css.mjs  # writes dist/vivid.css and dist/fonts.css
tsdown.config.ts       # one ESM entry
test/                  # conformance, icons, illustrations, package, rail, screens, shell, skins, stylesheet, tokens, types
```

## 2. Public API

| Group | Exports of `.` |
|---|---|
| Design | `vivid`, `withIcons`, `vividStylesheet`, `FONTS_CSS`, `VIVID_STYLESHEET` |
| Tokens | `light`, `dark`, `scale`, `chartPalette`, `defaults`, `fonts` |
| Shell | `Shell`, `Sidebar`, `TopBar`, `AuthLayout`, `PageHeader`, `RAIL_STORAGE_KEY`, `readRail`, `writeRail` |
| Skins | `Alert`, `Badge`, `Button`, `Card`, `Checkbox`, `Chip`, `Dialog`, `Field`, `Input`, `MAX_SKELETON_LINES`, `Popover`, `Select`, `Skeleton`, `Table`, `Textarea`, `Toast` |
| Icons | `Icon`, `createIconSkin`, `lookupIcon`, `VIVID_ICONS`, `VividIconComponent`, `VividIconSet` |
| Art | `AuthArt`, `Empty`, `ErrorPicture`, `Forbidden`, `NotFound`, `LogoMark` |

CSS subpaths: `./vivid.css`, `./fonts.css`. Unlike Crisp, these entries declare no `types`.

```ts
vivid: Design
withIcons(extra: VividIconSet): Design
vividStylesheet(overrides?: PublicOverrides): string
```

## 3. Module by module

### 3.1 vivid.ts and with-icons.ts

```mermaid
%% How the design object is built and extended.
classDiagram
  class Design {
    +name string
    +description string
    +skins SkinSlots
    +shell ShellSlots
  }
  class VividIconSet {
    +name component
  }
  VividIconSet ..> Design : withIcons makes a copy
```

1. `vivid` is `defineDesign({ name: 'vivid', ... })`.
2. `withIcons` spreads `vivid`, replaces the `Icon` skin with `createIconSkin({ ...VIVID_ICONS, ...extra })` and validates again with `defineDesign`.
3. Names in `extra` win over Vivid's own.

### 3.2 Tokens: colours, light and dark

| Role | CSS variable | Light | Dark |
|---|---|---|---|
| `bg` | `--sv-bg` | `oklch(0.972 0.006 274)` | `oklch(0.19 0.02 274)` |
| `surface` | `--sv-surface` | `oklch(1 0 0)` | `oklch(0.225 0.024 274)` |
| `surfaceSubtle` | `--sv-surface-subtle` | `oklch(0.958 0.008 274)` | `oklch(0.265 0.026 274)` |
| `surfaceMuted` | `--sv-surface-muted` | `oklch(0.94 0.012 274)` | `oklch(0.29 0.03 274)` |
| `fg` | `--sv-fg` | `oklch(0.29 0.03 274)` | `oklch(0.93 0.012 274)` |
| `fgMuted` | `--sv-fg-muted` | `oklch(0.5 0.025 274)` | `oklch(0.75 0.02 274)` |
| `border` | `--sv-border` | `oklch(0.915 0.01 274)` | `oklch(0.33 0.026 274)` |
| `input` | `--sv-input` | `oklch(0.62 0.02 274)` | `oklch(0.58 0.03 274)` |
| `accent` | `--sv-accent` | `oklch(0.5 0.2 var(--brand-hue))` | `oklch(0.66 0.18 var(--brand-hue))` |
| `accentHover` | `--sv-accent-hover` | `oklch(0.46 0.19 calc(var(--brand-hue) + 18))` | `oklch(0.63 0.18 calc(var(--brand-hue) + 18))` |
| `accentFg` | `--sv-accent-fg` | `oklch(1 0 0)` | `oklch(0.16 0.02 274)` |
| `accentSubtle` | `--sv-accent-subtle` | `oklch(0.948 0.03 var(--brand-hue))` | `oklch(0.32 0.075 var(--brand-hue))` |
| `accentText` | `--sv-accent-text` | `oklch(0.47 0.19 var(--brand-hue))` | `oklch(0.83 0.1 var(--brand-hue))` |
| `ring` | `--sv-ring` | `oklch(0.55 0.2 var(--brand-hue))` | `oklch(0.72 0.15 var(--brand-hue))` |
| `danger` | `--sv-danger` | `oklch(0.54 0.2 25)` | `oklch(0.55 0.19 25)` |
| `dangerHover` | `--sv-danger-hover` | `oklch(0.49 0.19 25)` | `oklch(0.5 0.18 25)` |
| `dangerFg` | `--sv-danger-fg` | `oklch(1 0 0)` | `oklch(1 0 0)` |
| `dangerSubtle` | `--sv-danger-subtle` | `oklch(0.955 0.03 20)` | `oklch(0.32 0.06 20)` |
| `dangerText` | `--sv-danger-text` | `oklch(0.5 0.19 25)` | `oklch(0.8 0.11 22)` |
| `success` | `--sv-success` | `oklch(0.55 0.14 155)` | `oklch(0.7 0.14 155)` |
| `successSubtle` | `--sv-success-subtle` | `oklch(0.95 0.045 155)` | `oklch(0.31 0.05 155)` |
| `successText` | `--sv-success-text` | `oklch(0.47 0.12 155)` | `oklch(0.82 0.12 155)` |
| `warning` | `--sv-warning` | `oklch(0.66 0.15 65)` | `oklch(0.76 0.14 75)` |
| `warningSubtle` | `--sv-warning-subtle` | `oklch(0.955 0.055 80)` | `oklch(0.32 0.05 70)` |
| `warningText` | `--sv-warning-text` | `oklch(0.5 0.12 60)` | `oklch(0.85 0.11 80)` |
| `overlay` | `--sv-overlay` | `oklch(0.22 0.03 274 / 0.5)` | `oklch(0.1 0.02 274 / 0.65)` |
| `mark` | `--sv-mark` | `oklch(0.93 0.1 95)` | `oklch(0.45 0.09 95)` |
| `markFg` | `--sv-mark-fg` | `oklch(0.29 0.03 274)` | `oklch(0.97 0.02 95)` |

Shadows:

| Shadow | Light | Dark |
|---|---|---|
| `shadow.sm` | `0 1px 3px oklch(0.3 0.04 274 / 0.07), 0 2px 6px oklch(0.3 0.04 274 / 0.05)` | `0 1px 3px oklch(0.05 0.02 274 / 0.32), 0 2px 6px oklch(0.05 0.02 274 / 0.2)` |
| `shadow.pop` | `0 20px 50px oklch(0.3 0.04 274 / 0.18)` | `0 20px 50px oklch(0.05 0.02 274 / 0.55)` |

`accentHover` is turned 18° past `accent`; this is what gives the two-tone gradient. Neutrals are fixed at hue 274, so they do not change when an app rebrands.

**Why dark mode puts deep ink on the gradient.** The contract needs the accent at 3:1 on a dark card as well as readable text on the accent. Per `DESIGN.md`, white text on the accent cannot satisfy both at every hue, so `accentFg` is `oklch(0.16 0.02 274)` in dark.

### 3.3 Sizes

| Size role | Value |
|---|---|
| `radiusSm` | `calc(var(--radius) * 0.75)` |
| `radiusMd` | `var(--radius)` |
| `radiusLg` | `calc(var(--radius) * 1.75)` |
| `controlHeight` | `calc(38px * var(--density))` |
| `rowHeight` | `calc(52px * var(--density))` |
| `space` | `calc(4px * var(--density))` |
| `sidebarWidth` | `260px` |
| `fontSizeSm` | `0.8125rem` |
| `fontSize` | `0.875rem` |
| `fontSizeLg` | `1.5rem` |

At radius 8px: 6px badges, 8px controls, 14px cards. At density 1: 38px controls, 52px rows.

### 3.4 Chart palette

| Series | CSS variable | Light | Dark |
|---|---|---|---|
| 1 | `--sv-chart-1` | `oklch(0.55 0.2 var(--brand-hue))` | `oklch(0.7 0.16 var(--brand-hue))` |
| 2 | `--sv-chart-2` | `oklch(0.7 0.13 195)` | `oklch(0.74 0.12 195)` |
| 3 | `--sv-chart-3` | `oklch(0.78 0.15 75)` | `oklch(0.8 0.14 75)` |
| 4 | `--sv-chart-4` | `oklch(0.64 0.2 350)` | `oklch(0.7 0.18 350)` |
| 5 | `--sv-chart-5` | `oklch(0.66 0.15 155)` | `oklch(0.72 0.14 155)` |

Series 1 follows the brand; 2 to 5 are fixed cyan, amber, pink and green, spaced for colour-blind separation. ui's own charts use series 1.

### 3.5 Fonts

| Token | Stack |
|---|---|
| `sans` | `'Plus Jakarta Sans Variable', 'Plus Jakarta Sans', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif` |
| `mono` | `ui-monospace, 'SFMono-Regular', 'Cascadia Code', Menlo, Consolas, monospace` |

`FONTS_CSS` is `@import "@fontsource-variable/plus-jakarta-sans";` (OFL 1.1).

### 3.6 Shell

```mermaid
%% Shell and its rail context.
classDiagram
  class Shell {
    +rail boolean
    +toggle() void
    +columnId string
  }
  class RailContext {
    +rail boolean
    +toggle() void
    +columnId string
  }
  class Sidebar {
    +label string
    +groups list
  }
  Shell ..> RailContext : provides
  Sidebar ..> RailContext : reads
```

1. The `Shell` keeps the rail state and persists it in an effect (never inside the state updater).
2. The `Sidebar` shows the toggle only when a rail context exists.
3. Each link has a glyph (icon plus a monogram fallback), label and badge.
4. `TopBar` places the menu button, the search field and the actions.
5. `AuthLayout` is a two-column frame: a decorative (`aria-hidden`) brand panel with `AuthArt`, then the form column with a small brand line.
6. `PageHeader` is breadcrumbs, then back, `h1`, meta and actions in one row.

### 3.7 Skins

| Skin | Notes |
|---|---|
| `Button` | `svv-button-<variant>`; optional icon; `type="button"` |
| `Input`, `Textarea`, `Select`, `Checkbox` | native controls with `svv-input` |
| `Field` | label with ` *` for required, help and error with ids |
| `Card`, `Badge`, `Alert` | tone classes `svv-tone-<tone>` |
| `Table`, `Dialog`, `Popover` | merge class names with the prop bags they receive |
| `Toast` | tone icon chip: `info-circle`, `circle-check`, `alert-triangle` |
| `Chip` | label and remove |
| `Skeleton` | 1 to 20 lines with a shimmer |

### 3.8 Icons and art

`icons.tsx` holds `VIVID_ICONS` (Tabler), with 16px (`sm`) and 20px (`md`) sizes. `lookupIcon` reads the set; an unknown name draws nothing. Illustrations are token-coloured SVGs whose gradient ids come from `useId`, so two pictures never share a gradient.

## 4. Flows in detail

### 4.1 Rail preference (`shell.tsx` -> `Shell()`, `rail.ts`)

```mermaid
%% Restore then persist.
sequenceDiagram
  autonumber
  participant S as Shell
  participant R as rail.ts
  participant L as localStorage
  S->>S: render expanded
  S->>R: readRail in first effect
  R->>L: getItem
  L-->>R: value
  S->>S: setRail
  S->>R: writeRail on later changes
  R->>L: setItem rail or full
```

1. The first effect run only restores; writing first would erase the stored choice.
2. `storage()` returns `undefined` when `localStorage` is missing or throws.

### 4.2 Stylesheet file (`stylesheet-file.ts`, `build-css.mjs`)

1. `vividStylesheet(overrides)` calls `designStylesheet(vivid, { overrides })`.
2. `build-css.mjs` imports the built package and writes `dist/vivid.css` and `dist/fonts.css`; it exits 1 if the build is missing.

```mermaid
%% Two ways to deliver the same CSS.
flowchart LR
  v["vivid object"]:::pkg
  inj["DesignProvider style tag"]:::app
  file["dist/vivid.css"]:::app
  v -- "designStylesheet" --> inj
  v -- "vividStylesheet" --> file
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. Both paths produce the same text, so they cannot drift.

### 4.3 Drawing an icon (`icons.tsx` -> `createIconSkin()`)

```mermaid
%% Name to glyph.
sequenceDiagram
  autonumber
  participant B as Behaviour
  participant I as Icon skin
  participant L as lookupIcon
  B->>I: name and size
  I->>L: look in the icon set
  alt found
    L-->>I: Tabler component
    I-->>B: svg, aria-hidden
  else unknown
    I-->>B: nothing
  end
```

1. Names come from the behaviour and from each resource's `ui.icon`.
2. An unknown name is never an error. The label beside it carries the meaning.
3. In the rail, the sidebar also renders a monogram, which the stylesheet shows when there is no icon.

## 5. Types and schemas

| Type | Meaning |
|---|---|
| `VividIconComponent` | a Tabler icon component |
| `VividIconSet` | read-only map from name to component |
| `ThemeTokens`, `ScaleTokens`, `ChartPalette`, `DesignFonts`, `PublicDefaults` | from `@strutvane/ui/design` |

No database schema.

## 6. State machines

```mermaid
%% Rail and drawer.
stateDiagram-v2
  [*] --> Expanded
  Expanded --> Rail : toggle
  Rail --> Expanded : toggle
  Expanded --> Drawer : narrow screen and menu button
  Drawer --> Expanded : scrim or link
```

1. The rail applies only from 64rem.
2. Below that the drawer shows the full sidebar.

## 7. Errors

| Error | When |
|---|---|
| `DesignError` (ui) | the definition or `withIcons` result fails validation |

No HTTP error codes. Nothing in the package throws on storage problems.

## 8. Configuration resolution

1. `defaults = { brandHue: 274, radius: '8px', density: 1 }` on `:where(:root)`.
2. App `theme.css` wins over defaults.
3. `overrides` on the design root win last; invalid ones are dropped.

### 8.1 Motion

| Keyframe | Where | Time |
|---|---|---|
| `svv-fade-in` | scrim, overlay | 150 ms |
| `svv-pop-in` | dialog, popover, toast | 160 ms |
| `svv-shimmer` | skeleton | 1.4 s loop |
| `svv-slide-in` | drawer | 220 ms |

Hover and focus transitions are about 150 ms; the grid column change is 200 ms. Under `prefers-reduced-motion: reduce`: `animation:none; transition:none` for everything under the root.

### 8.2 Breakpoints

| Width | Change |
|---|---|
| 64rem and up | rail grid (76px) is available |
| below 64rem | drawer sidebar over a blurred scrim |
| 48rem and below | screen layouts stack |
| 40rem and below | phone layout for toolbars and top bar |

### 8.3 Look in words

| Part | Detail |
|---|---|
| Sidebar | current page: accent gradient pill with a glow; group headings uppercase 11px |
| Top bar | 64px, sticky, search styled as a field |
| Tables | sticky header on `surfaceSubtle`, hover row, own scroll box |
| Dialogs | rounder corners, blurred scrim |
| Toasts | top right below the top bar |
| Dashboard | `widget-grid` 12 columns, 16px gap, one column on phones |

## 9. Extension points

| Need | How |
|---|---|
| Brand | public tokens |
| Icons | `withIcons` |
| Strict CSP file | `vividStylesheet` or `vivid.css` |
| Reuse tokens | `light`, `dark`, `scale`, `chartPalette` |
| Build on Vivid | use exported slots with your own `defineDesign` |

`index.ts` mentions `node strut design:eject` for eject. No such command exists in the framework's design commands *(planned)*.

## 10. Tests

| File | Checks |
|---|---|
| `conformance.test.ts` | `designConformance(vivid, { sources: ['src'], tokenFiles: ['src/tokens.ts'] })` |
| `tokens.test.ts` | AA at every hue 0 to 359 in 1° steps; neutrals stay put; sizes follow radius and density |
| `stylesheet.test.ts` | rules |
| `shell.test.tsx`, `rail.test.ts` | rail, drawer, sidebar |
| `skins.test.tsx`, `icons.test.tsx`, `illustrations.test.tsx` | slots |
| `screens.test.tsx` | reference screens |
| `types.test-d.ts`, `package.test.ts` | types, package manifest |

There is no separate CSP test file; conformance checks the nonced injection.

## 11. Limits and open items

- No `strutvane` metadata block in `package.json` (Crisp and Strata have one).
- CSS export entries have no type declarations.
- The rail is Vivid-only; the contract has no collapsed state.
- ui's charts draw one series, so series 2 to 5 appear only in an app's own code.
- A visual check in a real browser is a manual step.
