# @strutvane/design-vivid: High-Level Design

> - **npm:** `@strutvane/design-vivid`
> - **Version read:** 0.5.0
> - **Code read from:** repo `strutvane-design-vivid`, `main` (read-only snapshot)
> - **Laravel equivalent:** a colourful admin theme
> - **Status:** released (0.5.0 core train); an installer choice, not the default
> - **Other file:** [LLD](LLD.md). Index: [architecture README](../README.md)

## 1. At a glance

Vivid is the **colourful** design of the Strutvane admin: white cards on a faintly tinted page, a brand-gradient pill for the current page, a sidebar that folds into an icon rail, gradient primary buttons, a five-colour chart palette and a split sign-in with original art. [`@strutvane/ui`](../ui/HLD.md) does the behaviour; Vivid only draws.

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

**When to choose Vivid:** analytics, product consoles and customer-facing dashboards. For dense back-office work Crisp is the quieter choice. Both implement the same contract, so switching changes no screen.

## 2. Where it sits

```mermaid
%% Vivid between the app and ui. Solid arrows are imports.
flowchart LR
  dev(["Developer"]):::actor
  entry["resources/ui/main.tsx"]:::app
  theme["resources/ui/theme.css"]:::app
  vivid["@strutvane/design-vivid"]:::pkg
  uid["@strutvane/ui/design"]:::pkg
  uir["@strutvane/ui/react"]:::pkg
  font[("@fontsource<br/>Plus Jakarta Sans")]:::ext
  icons[("@tabler/icons-react")]:::ext

  dev -- "design:use vivid" --> entry
  entry -- "import vivid" --> vivid
  entry -- "renders" --> uir
  vivid -- "defineDesign (contracts)" --> uid
  uir -- "draws through slots" --> vivid
  vivid -- "dependency" --> font
  vivid -- "dependency" --> icons
  theme -. "override tokens" .-> uir
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. The developer chooses Vivid at install time (`--design vivid`) or later with `design:use`.
2. The entry passes the `vivid` object to the UI.
3. Vivid imports only `@strutvane/ui/design`.
4. Peers: `@strutvane/ui ^0.5.0`, `react ^19.2.0`. It never imports the framework or another design.

**Connections:** only contracts (types) and the import of `@strutvane/ui/design`. Unlike Crisp and Strata, its `package.json` has no `strutvane` block. No tokens, hooks, events or routes.

## 3. Responsibilities and non-goals

| Vivid does | Vivid does not |
|---|---|
| Light and dark tokens, sizes, font | Fetch data or read the manifest |
| Shell, skins, illustrations, stylesheet | Change behaviour or keyboard handling |
| Remember the sidebar rail choice | Write inline `style` attributes |
| Ship a CSS file for strict CSP | Use any colour outside `tokens.ts` |

## 4. Building blocks

```mermaid
%% Vivid's parts.
flowchart TB
  tokens["tokens.ts"]:::pkg
  shell["shell.tsx<br/>Shell, Sidebar, TopBar,<br/>AuthLayout, PageHeader"]:::pkg
  rail["rail.ts<br/>icon rail preference"]:::pkg
  skins["skins.tsx"]:::pkg
  icons["icons.tsx"]:::pkg
  art["illustrations.tsx<br/>art and LogoMark"]:::pkg
  styles["styles.ts"]:::pkg
  vivid["vivid.ts<br/>vivid object"]:::pkg
  withi["with-icons.ts<br/>withIcons"]:::pkg
  file["stylesheet-file.ts<br/>vividStylesheet, FONTS_CSS"]:::pkg
  out["dist/vivid.css and fonts.css"]:::ext

  tokens --> vivid
  shell --> vivid
  rail --> shell
  art --> shell
  skins --> vivid
  icons --> skins
  icons --> withi
  art --> vivid
  styles --> vivid
  vivid --> withi
  vivid --> file
  file -- "build-css.mjs" --> out
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. `vivid.ts` calls `defineDesign` once.
2. `withIcons` copies it with more icons.
3. `stylesheet-file.ts` returns exactly what the provider would inject.

## 5. Key flows

### 5.1 Pick and load

```mermaid
%% From config to screen.
sequenceDiagram
  autonumber
  participant M as main.tsx
  participant V as design-vivid
  participant P as DesignProvider
  participant B as Browser
  M->>V: import the package
  M->>P: StrutvaneApp with design vivid
  P->>P: designStylesheet(vivid, overrides)
  P->>B: nonced style tag and root div
  B-->>B: cards, pill and gradients appear
```

1. `defineDesign` already checked the object when the module loaded.
2. The entry takes the export named `vivid`.
3. The provider writes one stylesheet.
4. Rules are scoped under `[data-sv-design="vivid"]`.

### 5.2 Collapse the sidebar to a rail

```mermaid
%% Rail preference.
sequenceDiagram
  autonumber
  participant U as User
  participant S as Sidebar
  participant Sh as Shell
  participant L as localStorage
  Sh->>L: read strutvane:vivid:rail after mount
  U->>S: press the rail toggle
  S->>Sh: toggle
  Sh->>Sh: set data-rail
  Sh->>L: write rail or full
```

1. The shell starts expanded, then reads the stored choice (no hydration mismatch).
2. The toggle sits next to the logo and has `aria-expanded` and `aria-controls`.
3. On screens of 64rem or wider the grid narrows to 76px.
4. An item whose icon Vivid does not have shows its first letter in the rail.
5. Storage failures only mean the choice is not remembered.

### 5.3 Switch design

```mermaid
%% node strut design:use.
sequenceDiagram
  autonumber
  participant U as Developer
  participant S as design use command
  participant F as App files
  U->>S: node strut design:use crisp
  S->>S: install the new design first
  S->>F: edit config/ui.ts and main.tsx
  S->>S: remove @strutvane/design-vivid
  S-->>U: done, theme.css kept
```

1. The command is in the framework and knows `crisp` and `vivid`.
2. A failed install changes no file.
3. A file it cannot edit safely is reported with the line to change.

## 6. Data it owns

None in a database. One browser key.

| Key | Values | Meaning |
|---|---|---|
| `strutvane:vivid:rail` | `rail` or `full` | sidebar collapsed or not |

```mermaid
%% Sidebar states.
stateDiagram-v2
  [*] --> Expanded
  Expanded --> Rail : toggle
  Rail --> Expanded : toggle
```

1. The drawer on narrow screens is separate and owned by ui.

## 7. Configuration

| Setting | Default | How to change |
|---|---|---|
| `--brand-hue` | 274 | `theme.css` or `overrides.brandHue` |
| `--font-sans` | Plus Jakarta Sans stack | override |
| `--radius` | 8px | override |
| `--density` | 1 | override |
| more icons | curated set | `withIcons({...})` |

No env keys. `config/ui.ts` holds `design: 'vivid'`.

## 8. Security

| Protection | Detail |
|---|---|
| CSP | No inline styles; nonced `<style>`, or `vivid.css` with `injectStyles={false}` |
| Fonts | Self-hosted; no third-party font host |
| Tokens validated | `defineDesign` refuses unsafe values; `vividStylesheet` drops invalid overrides |
| Storage | Reading and writing `localStorage` never throws |

Vivid has no data access, so it cannot weaken authorization.

## 9. Failure handling

| Case | Result |
|---|---|
| Invalid design definition | `DesignError` at load |
| Unknown icon | monogram letter in the sidebar; nothing elsewhere |
| Storage blocked | rail not remembered |
| Skeleton given a huge count | capped at 20 lines (`MAX_SKELETON_LINES`) |

## 10. Install and enable

- New app: `npm create strutvane@latest` and choose Vivid.
- Existing app: `node strut design:use vivid`, or `npm install @strutvane/design-vivid`.
- Import `@strutvane/design-vivid/fonts.css` once for the font.
- No routes, config or migrations are added.

## 11. Decisions and references

| Reference | Topic |
|---|---|
| Package `DESIGN.md` | the visual spec (the code wins over it) |
| [ui LLD](../ui/LLD.md) §3.7 | the design contract |
| [v2 blueprint](../../18-v2-blueprint.md) §5.1 | design packages |
| Hub spike 17 | design direction A |
