# ADR-0024: Strata becomes the default design; Crisp stays as an option

- **Status:** Accepted (2026-12-28, delegated by the project lead; decision #156)
- **Date:** 2026-12-21
- **Deciders:** project lead (decided 2026-12-21; acceptance delegated to the coordinator on 2026-12-28)
- **Related:** [RFC-0028](../rfcs/0028-design-strata-and-default-switch.md) (Accepted); the spec [docs/designs/strata.md](../designs/strata.md); blueprint [18 §5.1](../18-v2-blueprint.md) ("Crisp (default)", decided 2026-11-15); `spikes/CONSISTENCY-2026-11-15.md` #129 ("`@strutvane/design-crisp` (the default)"); spike 19 (Crisp).

## Context

- The admin's look comes from a design package (blueprint §5.1). Two exist: Crisp (the default, chosen 2026-11-15 from spike 19) and Vivid.
- The docs site has used the project lead's portfolio look since 2026-11-30. New apps get Crisp, so the docs and the apps they describe look unrelated.
- On 2026-12-21 the lead asked for a third design modelled on the portfolio, named it **Strata**, and asked for it to be the official, default design for new projects and the docs.
- The default is part of every new app's first run, so it must be a first-party package that passes the same contract, conformance kit, security review and release gates as Crisp.

## Decision

When `@strutvane/design-strata` passes acceptance criteria 1–7 and 10 of the plan (§"Acceptance criteria") and is published on npm (criteria 8 and 9, the installer and docs-site checks, are acceptance **after** the switch, plan E4; the installer does not release the switch until criterion 8 passes from npm, RFC-0028 §4):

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
  - the executive summary has no design D-row (checked 2026-12-21 and 2026-12-28), so none is edited;
  - blueprint 18: the ★ Design row (§2 table), the repo table, §5.1 (design table, installer flag and `--yes`, the `design: 'crisp'` example) and the "first candidate" line now say Crisp is the default **until Strata ships**, then Strata (done at acceptance, 2026-12-28); the history entries (§11 items 5 and the 0.2 summary) stay as they are;
  - docs/17 §1 records the design → `@strutvane/ui/design` dependency (done at acceptance); 08-package-ui, the ECOSYSTEM repo map (via strutvane-tooling), 21-delivery-plan and STATE follow when Strata ships;
  - the decisions file: #156 (no new entry; it supersedes #129's "default" wording);
  - the installer, skeleton and framework changes of RFC-0028 §4;
  - the docs-site change of the spec §12.
