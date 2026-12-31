# R1–R9 evidence for the core packages (recorded 2027-01-01)

> What each core package can prove today against the production readiness gates
> ([docs/19](../19-production-readiness.md)), and what is missing before 1.0. Every status comes
> from evidence anyone can open: GitHub Actions runs (`gh run list` / `gh run view`), npm
> provenance attestations (`https://registry.npmjs.org/-/npm/v1/attestations/<pkg>@<version>`),
> GitHub Releases, and files at named commits. No local runs and no agent-reported numbers were
> used. Recorded by an agent: per docs/19 the coordinator re-checks each row before any gate is
> accepted. The details, with every link, are in each repo's `RELEASE-READINESS.md` (PRs below).

## 1. Summary (package × gate)

Status values: **pass** = every part of the gate has a checkable link; **partial** = the linked
parts hold and the rest is listed as a to-do in the repo's file; **not yet** = no evidence;
**n/a** = does not apply (reason in the repo's file). Pre-1.0, none of this blocks a 0.x release
(decisions #131, #140); it is the bar for 1.0.

| Package | Version assessed | R1 Code | R2 Tests | R3 Security | R4 Resilience | R5 Packaging | R6 Integration | R7 Docs | R8 Release | R9 Operations | Pass |
|---|---|---|---|---|---|---|---|---|---|---|---|
| framework | 0.5.9 (0.6.0 staged, waiting for approval) | partial | partial | partial | partial | pass | not yet | partial | pass | pass | 3/9 |
| auth | 0.5.8 | partial | partial | partial | partial | pass | not yet | partial | pass | pass | 3/9 |
| ui | 0.5.2 | partial | partial | partial | partial | pass | not yet | partial | partial | pass | 2/9 |
| create-strutvane | 0.5.7 (0.5.8 merged, not staged) | partial | partial | partial | pass | pass | partial | partial | pass | pass | 4/9 |
| skeleton (not published) | `main` 246ae75 | partial | partial | partial | n/a | n/a | partial | partial | n/a | pass | 1/6 applicable |
| design-crisp | 0.5.0 | partial | partial | partial | partial | pass | partial | partial | partial | pass | 2/9 |
| design-vivid | 0.5.0 | partial | partial | partial | partial | pass | partial | partial | partial | pass | 2/9 |
| design-strata, as its PRs record it | 0.5.0 | pass | pass | ready¹ | ready¹ | pass | open | open | pass | ready¹ | 4/9 (+3 ready) |
| design-strata, under the rule used above | 0.5.0 | partial² | partial² | partial¹ | partial¹ | pass | partial | partial | pass | pass | 3/9 |

¹ Strata's own status "evidence ready for the lead": every part that applies is tested and linked,
and the lead still has to agree the scope fits a design package (and, for R3, the coordinator has
to sign off the private review record).
² See §3.

No package passes R6, and no package has a recorded security review of its live version or a
recorded soak run, so **no core package can reach 1.0 today**.

## 2. Pull requests (one per repo; none merged)

| Repo | PR | Commit the file links point at |
|---|---|---|
| strutvane-framework | [#174](https://github.com/vishwajit-vm/strutvane-framework/pull/174) | `f4aee15` |
| strutvane-auth | [#61](https://github.com/vishwajit-vm/strutvane-auth/pull/61) | `7fd3c84` |
| strutvane-ui | [#37](https://github.com/vishwajit-vm/strutvane-ui/pull/37) | `417e677` |
| create-strutvane | [#55](https://github.com/vishwajit-vm/create-strutvane/pull/55) | `ad07da9` |
| strutvane-skeleton | [#35](https://github.com/vishwajit-vm/strutvane-skeleton/pull/35) (new file; the repo had none) | `246ae75` |
| strutvane-design-crisp | [#33](https://github.com/vishwajit-vm/strutvane-design-crisp/pull/33) | `0ef13c6` |
| strutvane-design-vivid | [#34](https://github.com/vishwajit-vm/strutvane-design-vivid/pull/34) | `1d3cdb1` |
| strutvane-design-strata | no new PR: the existing stack [#11](https://github.com/vishwajit-vm/strutvane-design-strata/pull/11) → [#14](https://github.com/vishwajit-vm/strutvane-design-strata/pull/14) → [#15](https://github.com/vishwajit-vm/strutvane-design-strata/pull/15) already records it | — |

## 3. Reconciling design-strata (PRs #11, #14, #15)

- **They are a stack, and must merge in order.** #14 contains #11's commit; #15's base is #14's
  branch. Merge #11, then #14, then #15 (GitHub retargets #15 to `main`). On 2027-01-01 #11 and
  #14 each merged cleanly into `main` (`git merge-tree`), and #15 was mergeable onto #14.
- **Their evidence checks out where it overlaps with this pass:** the npm provenance attestation
  of 0.5.0 names release run 52329377522 (attempt 3), `refs/heads/main` and `161dc0e`, the same
  run and commit #11 records; the GitHub Release v0.5.0 exists; the docs page answers 200.
- **Two places use a looser rule than the other repos' files:**
  - R1 is marked pass on a manual TSDoc scan. The other files mark R1 partial until a TSDoc
    check runs in CI. A rough scan on 2027-01-01 found a doc block above every export in ui,
    crisp, vivid, strata and the skeleton, 67 missing in the framework, 12 in auth and 2 in the
    installer. **Decision needed (coordinator):** accept a recorded scan, or require the CI check.
  - R2 is marked pass without an open-handle check; no repo has one (no hanging-process reporter
    in the shared Vitest config).
- Nothing in the Strata PRs was duplicated or changed by this pass.

## 4. Gaps that affect every package (fix once, in tooling or the hub)

| Gap | Gates | Where it gets fixed |
|---|---|---|
| No hub nightly ecosystem job (install alone / all together in any order / re-install is a no-op) and no Northwind Ops acceptance run | R6, all packages | Hub CI (plan §0.2: ~20 h) |
| TSDoc on every export is not machine-checked | R1, all | tooling: a check in `check-code-rules.mjs` or API Extractor |
| No open-handle check (docs/19 names a hanging-process reporter) | R2, all | tooling: `vitest.shared.ts` |
| Since the 29 Dec sync, CI runs macOS on Node 24 only, but docs/19 asks for Node 24 and 26 on all three systems. The live versions were checked on all six (their release runs predate the change), except auth 0.5.8 | R2, all | Add macOS × Node 26 to the nightly run, or amend docs/19 |
| The nightly schedule exists, but no nightly run had happened yet at the time of writing | R2, all | Check the first runs (00:23 UTC) |
| Threat models live only in hub docs/12 (STRIDE per component, November); only Strata has a package threat model, and Vivid a summary in SECURITY.md | R3, all | Each repo, per release |
| No dated security review of any live version is recorded with its count of open critical/high and the coordinator's sign-off (the records are private; counts only in public text) | R3, all | Coordinator, per release |
| Docs examples are not compiled or run against the packages: strutvane-docs tests check structure and data only | R7, all | strutvane-docs |
| No rollback plan was written down anywhere except Strata's file; every PR above now adds one | R8 | Done in these PRs |

## 5. Top missing items blocking 1.0 (most urgent first)

1. **R6 everywhere:** the hub nightly ecosystem job and a Northwind Ops acceptance run do not
   exist, so no package can pass R6.
2. **The 0.6.0 train has two traps that are not tracked anywhere as gates:**
   - auth 0.5.8 has peer `@strutvane/framework ^0.5.6`, and ui 0.5.2 has `^0.5.0`. In 0.x a caret
     range stops at the next minor, so neither accepts framework 0.6.0. The train must move
     together (auth [#50](https://github.com/vishwajit-vm/strutvane-auth/issues/50), ui, the
     installer's `CORE_RANGES`);
   - design-vivid 0.5.0 on npm has **no `strutvane` catalogue block** (`npm view
     @strutvane/design-vivid@0.5.0 strutvane` is empty). Its pending changeset says framework 0.6
     refuses such a package in `design:use` (`design_not_declared`). Release vivid's pending
     changeset before, or with, framework 0.6.0. Crisp 0.5.0 and Strata 0.5.0 carry the block.
3. **R3 everywhere:** a package threat model, a parser inventory with its fuzz tests, and a dated
   security review of the version being released.
4. **R4 soak:** the framework has a soak harness and a Postgres chaos run (`npm run test:soak`)
   but no recorded run for any released version, and no soak for the queue worker or the
   scheduler; auth has no soak at all.
5. **Open acceptance-high issues:** framework #124, #125, #126, #127, #129, #130, #151; auth #51.
6. **R2 specifics:** a flaky auth test (`test/token-commands.test.ts`, `--team is refused …`, timed
   out on Windows × Node 26 in push CI run 52995082842 while the release run passed); the
   skeleton measures no coverage and skips its integration suite in CI (21 of 21 tests, no
   `STRUT_FRAMEWORK_TARBALL`); create-strutvane exports typed API with no type-level tests, and
   skips `test/auth-features.e2e.test.ts` in CI.
7. **R7:** the docs site has no 0.6.x line ("Upgrading to 0.6", "What's new in 0.6", a 0.6 row in
   `versions.json`); its release notes miss framework 0.5.9 and auth 0.5.8; `packages.json` has
   `"repo": null` and a stale "proven as a mockup" note for Crisp and Vivid.
8. **R8:** the `next` dist-tag still points at `0.2.0-next.1`, below `latest`, on `@strutvane/ui`,
   `@strutvane/design-crisp` and `@strutvane/design-vivid` (the lead removes them with 2FA:
   `npm dist-tag rm <pkg> next`). ADR-0020 is still Proposed.
9. **Releases waiting:** framework 0.6.0 (release run 53034322997 green and staged; the lead approves), create-strutvane 0.5.8 (both
   release runs cancelled; needs a re-run), ui and vivid have pending changesets on `main`.

## 6. How to repeat this check

- CI evidence: `gh run list --repo vishwajit-vm/<repo> --branch main --workflow Release`, then
  `gh run view <id> --json jobs`.
- Provenance → run: the attestation's `runDetails.metadata.invocationId` is the release run URL;
  `resolvedDependencies[0].digest.gitCommit` is the commit.
- npm: `npm view <pkg> dist-tags gitHead dist.attestations.url`.
- Every link in the seven files (229 distinct URLs) was fetched on 2027-01-01 and answered 200,
  except the six npmjs.com package pages, which refuse scripted requests (403); the registry's
  attestation URLs for the same versions answered 200.
