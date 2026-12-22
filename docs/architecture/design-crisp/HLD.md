# @strutvane/design-crisp: High-Level Design

> - **npm:** `@strutvane/design-crisp`
> - **Version read:** 0.5.0
> - **Code read from:** repo `strutvane-design-crisp`, `main` (read-only snapshot)
> - **Laravel equivalent:** an admin theme such as Filament's default theme
> - **Status:** released (0.5.0 core train); the installer's default design
> - **Other file:** [LLD](LLD.md). Index: [architecture README](../README.md)

## 1. At a glance

Crisp is the **default look** of the Strutvane admin. [`@strutvane/ui`](../ui/HLD.md) does everything the admin does. Crisp decides how it looks: quiet zinc neutrals, one accent that follows `--brand-hue`, hairlines instead of shadows, and dense readable tables.

It is a plain design object made with `defineDesign()`. There is no Crisp server code, no route and no table.

### The three designs compared

| Topic | [Crisp](../design-crisp/HLD.md) | [Vivid](../design-vivid/HLD.md) | [Strata](../design-strata/HLD.md) |
|---|---|---|---|
| Mood | calm, dense, business-first | colourful dashboards | bold paper and ink |
| Version read | 0.5.0 | 0.5.0 | 0.4.0, going to 0.5.0 (not on npm) |
| Installer choice today | yes, the default | yes | no *(planned default)* |
| `node strut design:use` | yes | yes | no *(planned)* |
| Default brand hue | 272 (cobalt) | 274 (indigo-violet) | 38 (orange) |
| Default radius | 6px | 8px | 22px, pill controls |
| Control / row height | 32px / 40px | 38px / 52px | 36px / 44px |
| Sidebar width | 240px | 260px, collapses to 76px rail | 264px |
| Body text size | 13px | 14px | 14px |
| Fonts | Inter, Geist Mono | Plus Jakarta Sans | Bricolage Grotesque, Inter, Geist Mono |
| Depth | hairlines, few soft shadows | soft shadows, gradients, glow | 2px outlines, hard offset slabs |
| Chart series | 4 | 5 | 7 |
| Sign-in | one card on a dot grid | split brand panel and form | card, optional physics blocks |
| Options factory | `createCrisp({ icons })` | `withIcons(extra)` | `createStrata({ icons, flourish, tilt })` |

**When to choose Crisp:** back office, ERP, finance and B2B admin where people read many rows for many hours.

## 2. Where it sits

```mermaid
%% Crisp between the app and ui. Solid arrows are imports.
flowchart LR
  dev(["Developer"]):::actor
  entry["resources/ui/main.tsx"]:::app
  theme["resources/ui/theme.css<br/>overrides"]:::app
  crisp["@strutvane/design-crisp"]:::pkg
  uid["@strutvane/ui/design<br/>defineDesign, slot types"]:::pkg
  uir["@strutvane/ui/react<br/>StrutvaneApp"]:::pkg
  fonts[("@fontsource<br/>Inter, Geist Mono")]:::ext
  icons[("@tabler/icons-react")]:::ext

  dev -- "picks in config/ui.ts" --> entry
  entry -- "import crisp" --> crisp
  entry -- "renders" --> uir
  crisp -- "defineDesign (contracts)" --> uid
  uir -- "draws through slots" --> crisp
  crisp -- "dependencies" --> fonts
  crisp -- "dependencies" --> icons
  theme -. "CSS variables override tokens" .-> uir
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. The app imports the design and passes it to `StrutvaneApp` (or a `DesignProvider`).
2. Crisp imports only the design contract (types and `defineDesign`) from ui.
3. Fonts and icons are Crisp's own dependencies.
4. The app's CSS can override the four public tokens.

Peer dependencies: `@strutvane/ui ^0.5.0` and `react ^19.2.0`. Crisp never imports the framework or other packages.

**Connections** (of the six in the [integration map](../../17-integration-map.md)): only **contracts (types)** and an ordinary import of `@strutvane/ui/design`. Its `package.json` `strutvane` block declares `kind: design`, `id: crisp`, `compat: ^0.5.0`. It has no container tokens, hooks, events or routes.

## 3. Responsibilities and non-goals

| Crisp does | Crisp does not |
|---|---|
| Provide light and dark tokens, sizes, fonts | Fetch data, keep app state, read the manifest |
| Provide the 5 shell slots, 16 skins, 4 illustrations | Change behaviour, keyboard or ARIA wiring |
| Ship a stylesheet and a CSS file | Write inline `style` attributes |
| Provide a chart palette | Draw its own charts (ui draws the SVG) |

## 4. Building blocks

```mermaid
%% Parts of Crisp and how they become one design object.
flowchart TB
  tokens["tokens.ts<br/>only file with colours"]:::pkg
  fonts["fonts.ts, fonts.css"]:::pkg
  shell["shell/<br/>Shell, TopBar, PageHeader,<br/>Sidebar, AuthLayout"]:::pkg
  skins["skins/<br/>button, fields, surfaces,<br/>overlays, icon"]:::pkg
  icons["icons.ts<br/>curated Tabler set"]:::pkg
  art["illustrations.tsx<br/>4 pictures and BrandMark"]:::pkg
  styles["styles/<br/>base, shell, controls,<br/>surfaces, parts, screens"]:::pkg
  design["design.ts<br/>createCrisp, crisp"]:::pkg
  css["dist/crisp.css<br/>built file"]:::ext

  tokens --> design
  fonts --> design
  shell --> design
  skins --> design
  icons --> skins
  art --> design
  art --> shell
  styles --> design
  design -- "build-css.mjs" --> css
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. `design.ts` collects every part and calls `defineDesign`.
2. Colour literals live only in `tokens.ts`; the stylesheet names roles.
3. The build writes `dist/crisp.css` from the built design, so the file equals what the provider injects.

## 5. Key flows

### 5.1 The app picks the design

```mermaid
%% From config to pixels.
sequenceDiagram
  autonumber
  participant I as Installer
  participant M as main.tsx
  participant D as design-crisp
  participant P as DesignProvider
  participant B as Browser
  I->>M: fill DESIGN and DESIGN_PACKAGE placeholders
  M->>D: import designs from the package
  M->>P: StrutvaneApp with design crisp
  D->>D: createCrisp runs defineDesign
  P->>P: designStylesheet(crisp, overrides)
  P->>B: one style tag with nonce and a root div
  B-->>B: CSS variables apply
```

1. The skeleton template is filled for Crisp (the default).
2. The entry file imports the design package and takes the export named `crisp`.
3. `StrutvaneApp` wraps itself in `DesignProvider` when none surrounds it.
4. `defineDesign` checks the design when the module loads.
5. The provider builds the stylesheet.
6. The root element carries `data-sv-design="crisp"`, which every rule is scoped under.

### 5.2 Light and dark

```mermaid
%% Theme selection.
sequenceDiagram
  autonumber
  participant U as User
  participant T as TopBar
  participant P as DesignProvider
  participant CSS as Stylesheet
  U->>T: choose Light, Dark or System
  T->>P: setTheme
  P->>P: store strutvane:theme
  P->>CSS: data-sv-theme light or dark
  CSS-->>U: dark tokens apply
```

1. The top bar offers three choices.
2. The choice is stored per browser.
3. `system` follows `prefers-color-scheme` live.
4. Only the data attribute changes; both palettes are already in the stylesheet.

### 5.3 Switch to another design

```mermaid
%% node strut design:use.
sequenceDiagram
  autonumber
  participant U as Developer
  participant S as design use command
  participant F as App files
  participant N as npm
  U->>S: node strut design:use vivid
  S->>N: add @strutvane/design-vivid
  S->>F: edit config/ui.ts and main.tsx
  S->>N: remove the old design package
  S-->>U: restart dev or rebuild
```

1. The command (in the framework) knows `crisp` and `vivid`.
2. It installs first, so a failed install changes no file.
3. It edits `config/ui.ts`, `resources/ui/main.tsx` and, when present, `strutvane.json`.
4. `theme.css` is never touched.

## 6. Data it owns

None: Crisp has no tables and stores nothing. The theme preference is stored by ui.

## 7. Configuration

| Setting | Default | How to change |
|---|---|---|
| `--brand-hue` | 272 | `theme.css` or `overrides.brandHue` |
| `--font-sans` | Inter stack | `theme.css` or `overrides.fontSans` |
| `--radius` | 6px | `theme.css` or `overrides.radius` |
| `--density` | 1 | `theme.css` or `overrides.density` |
| extra icons | none | `createCrisp({ icons })` |

No env keys and no `config/*.ts` of its own. The app's `config/ui.ts` names it with `design: 'crisp'`.

## 8. Security

| Protection | Detail |
|---|---|
| CSP | No inline styles. One `<style nonce>`, or serve `crisp.css` with `injectStyles={false}` |
| No third-party hosts | Fonts are bundled from `@fontsource`, served from the app's origin |
| Safe options | `createCrisp` rejects bad icon names and non-components with `CrispOptionsError` |
| Safe icon lookup | Only own properties are read, so a name like `constructor` draws nothing |
| Validated tokens | `defineDesign` refuses values that could break out of CSS |

A design cannot weaken authorization: it has no data access.

## 9. Failure handling

| Case | Result |
|---|---|
| Incomplete or unsafe design | `DesignError` lists every problem at load |
| Bad `createCrisp` options | `CrispOptionsError` |
| Unknown icon name | draws nothing; labels still carry meaning |
| Font CSS not imported | system UI fonts |
| No `fonts` network | files are local, nothing to fail |

```mermaid
%% Theme preference states, as ui keeps them for any design.
stateDiagram-v2
  [*] --> System
  System --> Light : user picks light
  System --> Dark : user picks dark
  Light --> Dark : user picks dark
  Dark --> Light : user picks light
  Light --> System : user picks system
  Dark --> System : user picks system
```

1. The states are ui's `ThemePreference`; Crisp only supplies the two palettes.

## 10. Install and enable

- A new app: `npm create strutvane@latest` (Crisp is the default).
- Existing app: `npm install @strutvane/design-crisp` then pass `design={crisp}`, or `node strut design:use crisp`.
- There is no `node strut install:` step; the design adds no routes, config or migrations.
- Import `@strutvane/design-crisp/fonts.css` once in the app entry for the fonts.

```mermaid
%% What gets added.
flowchart LR
  pkg["@strutvane/design-crisp"]:::pkg
  js["dist/index.mjs"]:::app
  css["dist/crisp.css"]:::app
  fc["dist/fonts.css"]:::app
  app["app bundle"]:::app
  pkg --> js
  pkg --> css
  pkg --> fc
  js --> app
  fc --> app
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. The package publishes JavaScript, the CSS file and the font imports.

## 11. Decisions and references

| Reference | Topic |
|---|---|
| [v2 blueprint](../../18-v2-blueprint.md) §5.1 | behaviour and looks are separate packages |
| [ADR-0014](../../adr/0014-ui-from-manifest-with-registries.md) | UI from the manifest |
| Package `DESIGN.md` | the full visual spec (mood, palette, components, do and don't) |
| [ui LLD](../ui/LLD.md) §3.7 | the design contract |
| Hub spike 19 | where the direction came from |
