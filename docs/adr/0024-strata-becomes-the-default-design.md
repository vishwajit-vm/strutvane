# ADR-0024: Strata becomes the default design; Crisp stays as an option

- **Status:** Proposed
- **Date:** 2026-12-21
- **Deciders:** project lead (to accept)
- **Related:** [RFC-0028](../rfcs/0028-design-strata-and-default-switch.md) (Draft); the spec [docs/designs/strata.md](../designs/strata.md); blueprint [18 §5.1](../18-v2-blueprint.md) ("Crisp (default)", decided 2026-11-15); `spikes/CONSISTENCY-2026-11-15.md` #129 ("`@strutvane/design-crisp` (the default)"); spike 19 (Crisp).

## Context

- The admin's look comes from a design package (blueprint §5.1). Two exist: Crisp (the default, chosen 2026-11-15 from spike 19) and Vivid.
- The docs site has used the project lead's portfolio look since 2026-11-30. New apps get Crisp, so the docs and the apps they describe look unrelated.
- On 2026-12-21 the lead asked for a third design modelled on the portfolio, named it **Strata**, and asked for it to be the official, default design for new projects and the docs.
- The default is part of every new app's first run, so it must be a first-party package that passes the same contract, conformance kit, security review and release gates as Crisp.

## Decision

When `@strutvane/design-strata` passes its acceptance criteria (plan §"Acceptance criteria") and is published:

1. **Strata is the default design** of `npm create strutvane` (first in the list, picked by `--yes`) and of the skeleton.
2. **Crisp and Vivid stay first-party and supported.** Crisp is described as the choice for dense data work.
3. **The docs site uses Strata's tokens** (`@strutvane/design-strata/tokens.css`) as its single colour and shape source.
4. Existing apps are never switched; `node strut design:use strata` switches one on request.

This supersedes the "Crisp is the default" part of blueprint §5.1 and decision #129. The rest of both (design packages, the contract, conformance, `design:use`, `design:eject`) is unchanged.

## Alternatives considered

| Option | Pros | Cons | Why not |
|--------|------|------|---------|
| Keep Crisp as the default; offer Strata | no change for new apps | the official look and the default differ | the lead wants Strata to be the official look |
| Restyle Crisp into Strata | one package fewer | breaks apps that chose Crisp's quiet look | breaks users |
| Strata as a docs-only theme | no package work | apps don't get the look | doesn't meet the request |

## Consequences

- **Positive:** one recognisable look across docs, installer and apps; a bolder, clearer default with ink-on-orange buttons that pass WCAG AA.
- **Negative / costs we accept:** a third design to maintain on every ui contract change; installer tests and docs that assume Crisp must change; new apps look different from apps made before the switch.
- **Follow-ups:**
  - the executive summary has no design D-row (checked 2026-12-21), so none is edited; when this ADR is accepted, `blueprint-sync` updates blueprint 18 §5.1, 08-package-ui, the decisions file (new entry superseding #129's "default" wording), the ECOSYSTEM repo map (via strutvane-tooling), 21-delivery-plan and STATE;
  - the installer, skeleton and framework changes of RFC-0028 §4;
  - the docs-site change of the spec §12.
