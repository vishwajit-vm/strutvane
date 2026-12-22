# @strutvane/design-strata: High-Level Design

> - **npm:** `@strutvane/design-strata`
> - **Version read:** 0.4.0 in `package.json`, going to 0.5.0 by a pending `minor` changeset
> - **Code read from:** repo `strutvane-design-strata`, branch `feat/strata-0.1` (PR open)
> - **Laravel equivalent:** an admin theme
> - **Status:** not released (never published to npm)
> - **Other file:** [LLD](LLD.md). Index: [architecture README](../README.md)

## 1. At a glance

Strata is the new, bold look of the Strutvane admin: a warm cream ground with a faint dot grid, paper cards with 2px ink outlines, hard offset "slab" shadows, pill controls, Bricolage Grotesque headings, one orange accent that follows `--brand-hue`, and six pastel category colours. The name means layers: stacked paper and ink.

It is planned as the official default design. Today **Crisp is still the installer's default** *(planned change: ADR-0024, hub RFC-0028)*. The full numbered spec lives on a hub branch (`docs/designs/strata.md`, not in the hub `main` read here), so this document uses the package's `DESIGN.md`, `README.md` and `NEXT.md`.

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

## 2. Where it sits

```mermaid
%% Strata between the app and ui. The grey node is planned.
flowchart LR
  dev(["Developer"]):::actor
  entry["resources/ui/main.tsx"]:::app
  theme["resources/ui/theme.css"]:::app
  strata["@strutvane/design-strata"]:::pkg
  flour["design-strata/flourish<br/>physics blocks (opt-in)"]:::pkg
  uid["@strutvane/ui/design"]:::pkg
  uir["@strutvane/ui/react"]:::pkg
  fonts[("@fontsource<br/>Bricolage, Inter, Geist Mono")]:::ext
  inst["installer and design:use<br/>support"]:::planned
  docsite["docs site (tokens.css)"]:::planned

  dev -- "npm install" --> strata
  entry -- "import strata" --> strata
  entry -- "renders" --> uir
  strata -- "defineDesign (contracts)" --> uid
  uir -- "draws through slots" --> strata
  strata -- "lazy import" --> flour
  strata -- "dependency" --> fonts
  theme -. "override tokens" .-> uir
  inst -.-> strata
  docsite -.-> strata
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. Today you add Strata by hand and pass it to the UI.
2. It imports only the design contract from ui (peers `@strutvane/ui ^0.5.0`, `react ^19.2.0`).
3. The flourish is a second entry, loaded only if asked.
4. Installer support and the docs site mapping are not built yet.

**Connections:** contracts (types) and an import of `@strutvane/ui/design`. Its `package.json` `strutvane` block declares `kind: design`, `id: strata`, `compat: ^0.5.0`.

## 3. Responsibilities and non-goals

| Strata does | Strata does not |
|---|---|
| Tokens, sizes, fonts, fallback faces | Fetch data or read the manifest |
| Shell, 16 skins, 4 illustrations, brand mark | Change behaviour or ARIA wiring |
| Motion system with reduced-motion rules | Move tables, forms or widgets on hover |
| Opt-in sign-in flourish, pointer tilt | Put physics on data screens |
| `tokens.css` for pages outside the admin | Use pastel fills on large areas in dark |

## 4. Building blocks

```mermaid
%% Strata's parts.
flowchart TB
  tokens["tokens.ts"]:::pkg
  motion["motion.ts"]:::pkg
  fonts["fonts.ts, fonts.css"]:::pkg
  shell["shell/"]:::pkg
  skins["skins/"]:::pkg
  art["illustrations.tsx, icons.ts"]:::pkg
  styles["styles/<br/>base, motion, shell, controls,<br/>surfaces, parts, screens"]:::pkg
  tilt["tilt.ts"]:::pkg
  flour["flourish/<br/>physics, blocks, styles"]:::pkg
  design["design.ts<br/>createStrata, strata"]:::pkg
  tcss["tokens-css.ts"]:::pkg
  out["dist: strata.css, fonts.css, tokens.css"]:::ext

  tokens --> design
  motion --> styles
  fonts --> design
  shell --> design
  skins --> design
  art --> design
  styles --> design
  tilt --> shell
  flour --> shell
  flour --> styles
  tokens --> tcss
  motion --> tcss
  design -- "build-css.mjs" --> out
  tcss --> out
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. `design.ts` builds the design from the parts.
2. `styles/base.ts` defines the derived `--strata-*` variables that point at contract roles.
3. `tokens-css.ts` writes the same values for pages without the design root.

## 5. Key flows

### 5.1 Using it

```mermaid
%% Load and draw.
sequenceDiagram
  autonumber
  participant A as App
  participant S as createStrata
  participant D as defineDesign
  participant P as DesignProvider
  A->>S: options or the ready strata export
  S->>S: check options
  S->>D: tokens, shell, skins, stylesheet
  D-->>A: frozen design
  A->>P: design strata
  P->>P: inject stylesheet
```

1. Options are read once and copied.
2. Bad options throw `StrataOptionsError`.
3. The provider writes the stylesheet with the app's nonce.

### 5.2 Sign-in with the flourish

```mermaid
%% Lazy decoration that can never break sign-in.
sequenceDiagram
  autonumber
  participant L as AuthLayout
  participant Q as matchMedia
  participant B as loadBlocks
  participant C as Blocks
  L->>Q: screen at least 64rem
  alt wide and flourish is blocks
    L->>B: dynamic import
    alt chunk loads
      B-->>L: Blocks
      L->>C: render, drop six letters
    else chunk fails
      B-->>L: empty decoration
    end
  else narrow or flourish none
    L-->>L: no blocks
  end
```

1. The form renders first and does not wait.
2. The blocks are decorative (`aria-hidden`).
3. A load error gives an empty decoration; a render error is contained by `DecorationBoundary`.

### 5.3 Pointer tilt on home cards

```mermaid
%% Delegated tilt.
sequenceDiagram
  autonumber
  participant Sh as Shell
  participant T as usePointerTilt
  participant C as Card link
  Sh->>T: attach to shell root
  T->>T: allowed only with fine pointer and no reduced motion
  C->>T: pointermove over a card
  T->>C: set --strata-rx and --strata-ry
  C->>T: pointerleave
  T->>C: remove the variables
```

1. Only mouse and pen.
2. Never inside forms, tables or dialogs, or on cards that hold controls.
3. At most 6 degrees.

## 6. Data it owns

None: no tables and no storage keys. The flourish keeps block positions in memory only.

```mermaid
%% Flourish animation states.
stateDiagram-v2
  [*] --> Dropping
  Dropping --> Resting : nothing moves
  Resting --> Dragging : pointer grabs a block
  Dragging --> Dropping : released
  Resting --> Tidy : double click or tidy button
  Tidy --> Resting
  Dropping --> Paused : hidden tab or off screen
  Paused --> Dropping : visible again
```

1. The loop stops when nothing moves.
2. Under reduced motion the blocks start tidy and do not animate.

## 7. Configuration

| Setting | Default | How to change |
|---|---|---|
| `--brand-hue` | 38 | `theme.css` or `overrides.brandHue` |
| `--font-sans` | Inter stack (body only; headings stay Bricolage) | override |
| `--radius` | 22px | override |
| `--density` | 1 | override |
| `icons` | built-in set | `createStrata({ icons })` |
| `flourish` | `'none'` | `'blocks'` |
| `tilt` | `true` | `false` |

No env keys.

## 8. Security

| Protection | Detail |
|---|---|
| CSP | No inline `style` attributes; nonced `<style>` or `strata.css`; tilt and blocks write variables through CSSOM |
| No remote assets | Fonts bundled; the stylesheet has no `url(` |
| Options | Unknown keys and non-components are refused; the icon map is copied once |
| Failure containment | A broken decoration never blanks sign-in |
| Tilt selector | An invalid selector attaches nothing |

A security review of the branch is recorded in `NEXT.md` (no critical or high findings). Open hardening item, tracked privately.

## 9. Failure handling

| Case | Result |
|---|---|
| Bad options | `StrataOptionsError` lists all |
| Flourish chunk fails | empty decoration |
| No fonts | size-matched Arial and Courier New fallbacks |
| Reduced motion | all animation off, nothing travels |
| Narrow screen | no blocks, drawer sidebar |

## 10. Install and enable

- `npm install @strutvane/design-strata` *(once it is published; today the package is not on npm)*.
- Pass `design={strata}` to `StrutvaneApp`, and import `fonts.css`.
- `node strut design:use` and the installer do not know Strata yet *(planned)*.
- Release steps listed as open in `NEXT.md`: npm trusted publisher, version PR, then release switch, and a tooling sync target.

## 11. Decisions and references

| Reference | Topic |
|---|---|
| Package `DESIGN.md` | short design spec |
| Package `NEXT.md` | what is done, what differs from the spec, what is left |
| Hub RFC-0028 and ADR-0024 *(planned; not in the hub `main` read here)* | Strata as default |
| [ui LLD](../ui/LLD.md) §3.7 | the design contract |
