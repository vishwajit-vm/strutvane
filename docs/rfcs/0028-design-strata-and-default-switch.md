# RFC-0028: `@strutvane/design-strata` and the switch of the default design

- **Status:** Accepted (2026-12-28, delegated by the project lead; decision #156)
- **Created:** 2026-12-21
- **Affects:** new package `@strutvane/design-strata`; `create-strutvane` (design question and `--yes` default); skeleton (`skeleton.json`, template); framework (`node strut design:use`); strutvane-docs (theme). Optional, separate proposals for `@strutvane/ui` in §5.
- **Related:** [ADR-0024](../adr/0024-strata-becomes-the-default-design.md) (Accepted), the spec [docs/designs/strata.md](../designs/strata.md), the plan [docs/designs/strata-plan.md](../designs/strata-plan.md), blueprint [18 §5.1](../18-v2-blueprint.md), decisions #31 and #129 (`spikes/CONSISTENCY-2026-11-15.md`), ui `docs/design-contract.md`.

Facts about current code were read on 2026-12-21 from: ui `origin/main` 1214046 (0.5.0), design-crisp `origin/main` 5a7891e (0.5.0), design-vivid `origin/main` 6038531, create-strutvane `origin/main` 60b08dc, skeleton `origin/main` 6ce501a, strutvane-docs `origin/main` 36c7453, framework `origin/main` (`src/console/commands/design.ts`).

## 1. Summary

Add a third first-party design, **Strata** (`@strutvane/design-strata`): the project lead's portfolio look (cream ground, 2 px ink outlines, hard offset "slab" shadows, Bricolage Grotesque headings, springy motion), built on the existing ui Design contract. Make it the **default** for new apps and the look of the docs site. Crisp and Vivid stay supported.

## 2. Motivation

- The lead wants one official look across the product: the docs site already uses an early version of it (`docs.css`, "the portfolio design", since 2026-11-30), while new apps get Crisp. That split confuses people: the docs and the app they generate don't look related.
- Strata is "bold, clear, clean": strong outlines and large type make screens easy to scan, which suits the broad audience a default must serve.
- Crisp stays the best choice for very dense data work; Vivid for analytics dashboards.

### Why not a plugin (or a community design)?

A community design (`strutvane-design-<name>`) can't be the installer's default, can't share a release train with ui, and wouldn't be covered by the project's security review, release gates (R1–R9) and support. The default design is part of the first-run experience of every app, so it must be first-party.

## 3. Design: the package's public surface

Full detail in the spec §2. In short:

```ts
import { strata, createStrata, StrataOptionsError, type StrataOptions } from '@strutvane/design-strata'
import '@strutvane/design-strata/fonts.css'        // optional: Bricolage Grotesque, Inter, Geist Mono (OFL, self-hosted)

createStrata({ icons?, flourish?: 'none' | 'blocks', tilt?: boolean })  // fails closed with every problem listed
```

| Entry | What |
|---|---|
| `.` | `strata`, `createStrata`, `StrataOptionsError`, tokens (`strataLight`, `strataDark`, `strataScale`, `strataChartPalette`, `STRATA_DEFAULTS`), `STRATA_FONTS`, `STRATA_MOTION`, `STRATA_STYLESHEET`, icons, illustrations |
| `./flourish` | `Blocks`, the optional physics decoration (lazy; never in the main bundle) |
| `./strata.css` | the stylesheet as a file, for a strict CSP without a nonce |
| `./fonts.css` | the font imports |
| `./tokens.css` | every Strata token as plain `--strata-*` custom properties, for non-React consumers (the docs site) |

package.json `strutvane` block: `{ kind: 'design', id: 'strata', displayName: 'Strata', description: 'Bold, clear and clean: ink outlines and paper layers (recommended).', category: 'design', tags, compat: '^0.5.0', docs }`. Peer dependencies `@strutvane/ui ^0.5.0`, `react ^19.2.0`.

**Connections.** None new. Strata attaches to ui exactly as Crisp and Vivid do: an app passes `strata` to `<DesignProvider design>`; Strata imports only types and `defineDesign` from `@strutvane/ui/design`. This is the one add-on-to-add-on dependency the ecosystem allows: a design depends on `@strutvane/ui` as a peer + dev dependency and imports only `@strutvane/ui/design`; ui never imports a design. It is recorded in [docs/17 §1](../17-integration-map.md) by this RFC (the ecosystem file's "not settled yet" note changes in strutvane-tooling).

**No ui change is needed.** Strata gets its pastels from the chart palette (`--sv-chart-2` … `-7`) and its outline, slab and display colours from per-theme `--strata-*` variables that point at roles (spec §2.6, §3.6). Every colour on screen still comes from a contrast-checked token.

**Contrast.** Every pair the kit checks passes at all 24 brand hues in both themes; Strata adds 18 pairs of its own, tested in its own suite (spec §3.5). Notably: button text on orange is **ink** (white on the portfolio's `#ff5b1f` is 3.1:1 and fails AA).

**Versioning.** First release `0.5.0`, in step with the core train's 0.5 line (spec §15.1 answer 2). Strata's peer range `@strutvane/ui ^0.5.0` excludes ui 0.6, so **Strata releases in the same train as ui 0.6** (a 0.6.0 of Strata with `^0.6.0`); the default design must never block or lag the ui train.

## 4. The default switch

After Strata is on npm (ADR-0024's precondition):

| Where | Change |
|---|---|
| create-strutvane `src/options.ts` | `DESIGNS = [strata, crisp, vivid]` and an explicit `DEFAULT_DESIGN = 'strata'` (the default is a named field, not "the first entry", so reordering the list can never change it silently); `--yes` picks Strata; labels in spec §13 |
| create-strutvane `src/version.ts`, `src/data/catalogue.json` | Strata in the core-train lists and the catalogue; Crisp's description loses "(default)" |
| skeleton `skeleton.json` | `design.values: ["strata", "crisp", "vivid"]`, `default: "strata"`, the `DESIGN_PACKAGE` map, the package entry |
| skeleton `template/` | default dependency `@strutvane/design-strata`; the `config/ui.ts` comment lists `<strata|crisp|vivid>` |
| framework `design:use` | `DESIGNS = ['strata', 'crisp', 'vivid']` |
| strutvane-docs | theme from `@strutvane/design-strata/tokens.css` (spec §12) |

**Release order (a gate, not only acceptance).** design-strata is published first; the skeleton's `@strutvane/design-strata` range must resolve on npm before the skeleton is re-vendored; and **create-strutvane may not release** the switch until the installer e2e from npm (`npm create strutvane@latest app -- --yes`, plan E4) passes against the published packages. Without this order, `--yes` would produce an app whose default dependency does not install.

**Known exception: hard-coded design lists.** The three lists above (installer `DESIGNS`, skeleton `DESIGN_PACKAGE`, framework `design:use`) name packages, which blueprint 18 §3.3 says nothing should do. They predate this RFC (Crisp and Vivid are already listed); Strata extends them rather than introducing the pattern. Today each list is also an **install allowlist**: `design:use` installs only a name it knows. The follow-up derives the lists from catalogue entries with `strutvane.kind: 'design'`, and the derived list is still checked against the catalogue and fails closed, so `design:use` can never install an arbitrary package name. Tracked in [strutvane-framework#83](https://github.com/vishwajit-vm/strutvane-framework/issues/83).

## 5. Compatibility and migration

- **Existing apps:** unchanged. `config/ui.ts` and `strutvane.json` record their design; upgrades never switch it.
- **New apps:** `npm create strutvane --yes` produces Strata instead of Crisp. Scripts that need Crisp pass `--design crisp`. This is a visible change, so it goes in the installer's CHANGELOG and release notes.
- **Docs site:** small visual changes (2 px outlines, 22 px radius, Geist Mono, graphite dark slabs).
- **`--font-sans`:** in Strata it changes body text only; headings keep Bricolage (there is no display font slot; see §6.2).

## 6. Optional ui proposals (separate decisions; Strata does not wait for them)

### 6.1 Named extra colours

`ThemeTokens.extra?: Record<string, CssColor>` → `--sv-x-<kebab-name>`, plus `DesignDefinition.extraPairs?: { fg, bg, min }[]` that the kit contrast-checks like `CONTRAST_PAIRS`. Lets a design name its pastels and outline colour honestly instead of borrowing chart slots and roles. Additive; a ui minor.

### 6.2 A display font

`DesignFonts.display?: string` → `--sv-font-display`, and an optional public `--font-display` override. Lets an app rebrand headings too.

### 6.3 Accent boundary rule for outlined designs

**Not pursued** (2026-12-28): the resting orange was accepted (spec §15.1 answer 1), and the contract's all-hue 3:1 rule stays, which is the safer accessibility default. Kept here as a record. Today `accent` must reach 3:1 on `surface` at every hue (WCAG 1.4.11 for a fill that is a control's only boundary). Strata's buttons always have a 2 px outline, so the fill is not the boundary. A design could declare `accentIsBoundary: false`, and the kit would then require the outline token instead. This would let Strata rest at the exact portfolio orange. Needs care: the kit must then prove the outline exists on every accent-filled control.

### 6.4 A motion check

The kit checks that a stylesheet with `animation`/`transition` also contains a `prefers-reduced-motion: reduce` block that turns them off.

## 7. Alternatives

| Option | Why not |
|---|---|
| Restyle Crisp into Strata | breaks every app that chose Crisp for its quiet look |
| Keep the look in the docs only | the lead wants it to be the official look of apps too |
| Make Strata a theme of Crisp (`--brand-hue` + overrides) | the four public tokens can't express outlines, slabs, fonts or motion |
| Wait for §6.1 before building | delays the work; Strata is complete without it |

## 8. Open questions (answered)

The spec's §15 listed seven questions; all are answered in spec §15.1 (decision #156) and confirmed at acceptance on 2026-12-28:

1. **Resting orange.** Decision: rest `#d8582e`, hover `#ff5b1f`; §6.3 is not pursued. Why: the contract's all-hue 3:1 rule is the secure-by-default accessibility choice, and the lead accepted the trade.
2. **First version.** Decision: `0.5.0`, with the core train, and the next line with ui 0.6. Why: designs release with ui.
3. **Crisp after the switch.** Decision: stays in the installer list as the "dense data" choice. Why: existing users chose it for that; the lead said yes.
4. **Docs dark outlines.** Decision: chalk `#ada596`. Why: one token source for the docs and the admin.
5. **Docs default theme.** Decision: follow the reader's `prefers-color-scheme`, keep the switch; light and dark equally finished. Why: the lead asked for both.
6. **Blocks flourish.** Decision: opt-in, off by default. Why: decoration never ships by default; it costs bundle and motion.
7. **Visual regression.** Decision: no new heavy tooling (no Playwright); use what Crisp and ui use, or the local Edge headless. Why: browser downloads and install scripts conflict with `strict-allow-scripts`.

## Changelog

- 2026-12-21: draft (with ADR-0024, the spec and the plan).
- 2026-12-28: accepted on the project lead's delegation after an architecture review. Changes: the design→ui dependency recorded in docs/17 §1; the release order made a gate; an explicit default field; the hard-coded design lists recorded as a known exception with a fail-closed follow-up; the ui 0.6 train rule; §6.3 marked not pursued; §8 answered.
