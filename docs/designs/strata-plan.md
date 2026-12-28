# Strata: build and rollout plan

- **Date:** 2026-12-21. **Spec:** [strata.md](strata.md). **RFC:** [RFC-0028](../rfcs/0028-design-strata-and-default-switch.md) (Draft). **ADR:** [ADR-0024](../adr/0024-strata-becomes-the-default-design.md) (Proposed).
- **Hours** are agent-hours, ±30%. They include tests and docs, and exclude waiting for the lead, CI queues and the coordinator's 3× gate runs.
- **Owner of each "lead" step:** the project lead. Agents never do these.

## 0. Summary

| Phase | What | Agent hours |
|---|---|---|
| A | Decisions and setup (repo, npm) | 1.5 |
| B | Build `@strutvane/design-strata` | 50.5 |
| C | Make it the default (framework, skeleton, installer) | 8.5 |
| D | Docs site in Strata | 13 |
| E | Hub docs, releases, acceptance from npm | 10 |
| **Total** | | **83.5 h (about 58–109 h)** |

B can start today. The package doesn't need any `@strutvane/ui` change (spec §2.6). C and D can only merge after Strata is **published**, because committed code depends only on published versions.

## A. Decisions and setup

| # | Task | Who | Hours | Needs |
|---|---|---|---|---|
| A1 | Accept RFC-0028 and ADR-0024 (or ask for changes); answer the open questions in spec §15 | **lead** | — | this PR |
| A2 | OK to create the repo `vishwajit-vm/strutvane-design-strata` | **lead** | — | — |
| A3 | Create the repo with the `new-package-repo` skill: settings, "Protect main" ruleset, standard CI, tooling sync target | agent | 1.5 | A2 |
| A4 | npm: trusted publisher for `@strutvane/design-strata`; then set `RELEASE_ENABLED=true` **after** the version PR is ready (never before: a never-versioned merge would stage `0.0.0`, HANDOFF lesson of 2026-12-09) | **lead** (2FA) | — | A3 |

Until A2, the builder works in a local git repo at `packages/design-strata` (its own `git init`, `main` + a work branch) and pushes once the GitHub repo exists. Nothing is lost if it waits: commit in small steps.

## B. Build the package

| # | Task | Hours | Spec |
|---|---|---|---|
| B1 | Scaffold from Crisp: package.json (§2.8), synced files from tooling, CLAUDE.md, empty README/DESIGN.md, test layout | 2 | §2.7–2.8 |
| B2 | `src/tokens.ts` (all values of §3.4) and `test/tokens.test.ts` (every row of §3.5, 24 hues, both themes) | 3 | §3 |
| B3 | Fonts: `fonts.css`, `STRATA_FONTS`, fallback metrics script and the three fallback faces | 2.5 | §4 |
| B4 | Stylesheet base: derived variables, slabs, layers, ground, type steps, motion tokens and keyframes, the reduced-motion block; `test/stylesheet.test.ts`, `test/motion.test.ts` | 3 | §3.6, §5, §7 |
| B5 | Shell: Shell, Sidebar, TopBar, AuthLayout, PageHeader with tests | 6 | §8.1 |
| B6 | The 16 skins with tests (variants, sizes, states) | 8 | §8.2–8.13 |
| B7 | Behaviour hooks: list parts, forms, record, palette, problem pages, RFC-0016 screens and widgets, charts | 6 | §8.7, §8.14–8.18 |
| B8 | `usePointerTilt` and the lazy `Blocks` flourish (`./flourish` entry, size budget) with tests | 5 | §7.6–7.7 |
| B9 | Icons (Crisp's set), BrandMark, four illustrations | 3 | §6 |
| B10 | Visual regression: 9 reference screens × light/dark × 375/1440 px screenshots, committed baselines, a compare script | 5 | §14.10 |
| B11 | Security review (security-reviewer agent): options validation, CSP (nonce, file mode), the flourish, no injection through tokens; fix every finding with a regression test | 2 | — |
| B12 | Browser checklist (ui contract §9) in Chrome/Edge, both themes, reduced motion on, keyboard only, Lighthouse contrast; record results in RELEASE-READINESS.md | 2.5 | §14.11 |
| B13 | README, DESIGN.md (the human guide, short), CHANGELOG, RELEASE-READINESS (R1–R9) | 2.5 | — |
| | **Subtotal** | **50.5** | |

Order: B1 → B2 → B3/B4 → B5 → B6 → B7 → B8/B9 → B10 → B11 → B12 → B13. The gate (`npm run ci` through the slot runner) runs at the end of each step that adds code.

## C. Make Strata the default

Starts after ADR-0024 is accepted and Strata 0.x is on npm.

| # | Repo | Task | Hours |
|---|---|---|---|
| C1 | framework | `design:use`: add `strata` to `DESIGNS` (`src/console/commands/design.ts`), examples, tests, changeset (patch) | 1.5 |
| C2 | skeleton | `skeleton.json`: design values `strata, crisp, vivid`, default `strata`, the `DESIGN_PACKAGE` map, the package entry with its `when`; `template/package.json` default dependency; `config/ui.ts` comment; tests | 2.5 |
| C3 | create-strutvane | `src/options.ts` `DESIGNS` (Strata first = default, the three labels of spec §13), `Design` type, `src/version.ts` (ranges, core-train list, pinned versions), `src/data/catalogue.json` (Strata entry; Crisp loses "default"), re-vendor the skeleton, update the tests that expect `crisp` as the default (`test/design.test.ts`, `catalogue.test.ts`, `acceptance-*.test.ts`), e2e | 4 |
| C4 | hub / catalogue source | wherever the catalogue is built from (open hub PR #59 touches it *(unverified: the exact source file)*), add Strata | 0.5 |
| | | **Subtotal** | **8.5** |

Release order: framework patch → skeleton → create-strutvane (re-vendored), each through its PR and the lead's approval.

## D. The docs site

Starts after Strata 0.x is on npm (strutvane-docs depends only on published versions).

| # | Task | Hours | Spec |
|---|---|---|---|
| D1 | Add `@strutvane/design-strata` (dev dependency); import `tokens.css`; point `--sl-*`, `--docs-*` and `--pf-*` at `--strata-*` | 3 | §12.1–2 |
| D2 | Align outlines (2 px), radii, focus ring, slabs, motion tokens, reduced motion | 2 | §12.3 |
| D3 | JetBrains Mono → Geist Mono | 0.5 | §12.3 |
| D4 | Landing hero: display headline + squiggle, rise reveal, blocks flourish with "Tidy up", butter marquee, tilted link cards | 4 | §12.4 |
| D5 | Restyle the existing component overrides (Header, Sidebar, PageTitle, cards, callouts, badges, code blocks) | 2 | §12.5 |
| D6 | A "Designs" page: Strata, Crisp, Vivid with screenshots from B10; `design:use` instructions | 1.5 | — |
| | **Subtotal** | **13** | |

## E. Hub docs, releases, acceptance

| # | Task | Hours |
|---|---|---|
| E1 | `blueprint-sync`: blueprint 18 §5.1 (three designs, Strata default), 08-package-ui, decisions file entry, 21-delivery-plan, STATE, the ECOSYSTEM repo map (through strutvane-tooling) | 3 |
| E2 | Strata release: changeset, `changeset version`, coordinator gate 3×, CI on three OSes, merge, stage, the lead approves, GitHub Release | 2 |
| E3 | Releases for C1–C3 (one at a time) | 2 |
| E4 | Acceptance from npm: `npm create strutvane@latest` with `--yes` gives Strata; sign-in, list, form errors, record, palette, dark mode, reduced motion; `node strut design:use crisp` and back | 3 |
| | **Subtotal** | **10** |

## Dependencies

```text
A2 ─► A3 ─► (push B) ─► E2 ─► C1 ─► C2 ─► C3 ─► E3 ─► E4
                         │
A1 (ADR accepted) ───────┼──────► C1..C3 may merge
                         └─► D1..D6 ─► docs deploy
B1..B13 can start now (local repo).
```

## Risks

| Risk | Effect | Mitigation |
|---|---|---|
| The accent window is tight (3.05:1 at teal, 4.66:1 ink-on-accent at 345°) | a small token change fails the kit at some hue | B2's test runs all 24 hues; change values only with the table in spec §3.5 |
| The lead wants the resting button at exactly `#ff5b1f` | conflicts with the contract's all-hue rule | open question 1; RFC-0028 §6.3 offers a ui-side option |
| The kit flags the squiggle mask string | the stylesheet fails rule 3 | the mask uses `currentColor` (spec §8.16); check in B4 |
| Fallback font metrics are guessed wrong | visible jump when fonts load | compute them with a script (B3), check in B12 |
| Visual-regression tooling (Playwright) brings browser downloads and install scripts under `strict-allow-scripts` | CI friction on three OSes | open question 7; run screenshots on Linux CI only, or use the local Edge headless as the PDF script already does |
| Dark mode taste (chalk outlines, graphite slabs) | the lead dislikes it | screenshots in B10 go to the lead before B13; tokens are one file |
| Motion feels heavy on slow machines | jank on big lists | no motion on data screens (spec §10); transform/opacity only; tilt and physics only where allowed |
| Many installer tests assume `crisp` is the default | C3 takes longer | estimate includes them; change them in one commit |
| Machine load (16 GB laptop, two heavy gates at once) | gates time out | the slot runner; re-run a timed-out file alone |
| ui 0.6 changes the contract | Strata needs follow-up work | Strata's peer range `^0.5.0` excludes ui 0.6, so Strata releases in the same train as ui 0.6 (RFC-0028 §3) |

## Acceptance criteria (Strata is "done" when all hold)

1. `designConformance(strata)` passes; the gate passes 3× (coordinator) and CI is green on Linux, Windows and macOS.
2. Every contrast row of spec §3.5 is tested and passes at all 24 hues.
3. axe: 0 violations on the 9 reference screens in both themes; no sideways scroll at 375 and 1440 px (in jsdom and in the browser checklist).
4. Reduced motion: no transform, animation or tilt runs (test + manual check).
5. The flourish is off by default, lazy, ≤ 8 KB gzipped, decorative.
6. Security review done; every finding fixed with a regression test.
7. R1–R9 recorded in RELEASE-READINESS.md with evidence.
8. After C: `npm create strutvane@latest app -- --yes` produces an app on Strata, and `design:use` switches both ways.
9. After D: the docs site reads its colours from `@strutvane/design-strata/tokens.css`; Lighthouse contrast passes in both themes.
10. Screenshots of both themes approved by the lead.
