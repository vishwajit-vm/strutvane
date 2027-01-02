# ADR-0025: LTS and release lines for the polyrepo: tiered support, `N.x` maintenance branches per repo, backports from `main`, branch-derived dist-tags

- **Status:** Proposed (awaiting the project lead's decision)
- **Date:** 2027-01-01
- **Deciders:** project lead (decision pending); drafted by a coordinator agent from the 31 Dec re-estimate
- **Related:**
  - [ADR-0020](0020-versioning-branches-and-support-policy.md) (Proposed since 2026-11-14, written for a monorepo; this ADR revises it)
  - [ADR-0002](0002-one-repository-per-package.md) (one repo per package), [ADR-0016](0016-release-flow-version-on-main.md) (version on `main`), [ADR-0018](0018-staged-npm-publishing.md) (staged publishing, 2FA approval)
  - [18 v2 blueprint §8](../18-v2-blueprint.md#8-releases-and-versioning-proposed-adr-0020-like-laravel), [19 Production readiness](../19-production-readiness.md) (R7, R8), [21 Delivery plan §0.5](../21-delivery-plan.md#05-what-the-lead-must-do-and-by-when-for-the-40-planning-dates-to-hold)
  - [Versioning and support research, 2026-11-14](../research/2026-11-14-versioning-and-support-design.md) (Laravel's model, npm dist-tag rules, staged publishing facts)
  - Decisions #131, #137, #140 (plain 0.x on `latest`; R1–R9 are the 1.0 bar) and #175 (GitHub CI is the merge evidence) in `spikes/CONSISTENCY-2026-11-15.md`
  - [SECURITY.md](../../SECURITY.md), [GOVERNANCE.md §5](../../GOVERNANCE.md)
- **Supersedes (if accepted):** the draft ADR-0020. Its numbering rules, upgrade-guide format and deprecation mechanics are kept below; its monorepo parts (one `fixed` Changesets group, one train tag, version branches in the hub, merge-up, one trusted publisher for one repo, per-branch docs builds) are replaced.
- **Refines (if accepted):** ADR-0016 ("version on `main`" becomes "version on `main`, or on a line's `N.x` branch for that line's patches"). ADR-0018 is unchanged: CI stages, a maintainer approves with 2FA.

## Context

"Complete" (the lead's definition, 31 Dec) includes **every package at 1.0 with an LTS support policy in force**. The plan (doc 21 §0.5) asks the lead to accept a support policy by 10 Jan, because the machinery must exist before core 1.0 (~Mar 2027).

ADR-0020 can't be accepted as written. It assumes one npm-workspaces monorepo; the ecosystem stayed a polyrepo:

| ADR-0020 assumes | What is real on 2027-01-01 (checked) |
|---|---|
| One repo, one `release.yml`, one trusted publisher | ~50 repos, each publishing **one** npm package from its root, each with its own trusted publisher bound to its own `release.yml` |
| One Changesets `fixed` group: every package shares the version | Changesets **per repo**. Versions differ: framework 0.6.0, auth 0.5.8, ui 0.5.2, create-strutvane 0.5.8, designs 0.5.0, add-ons 0.1.x–0.3.x |
| Version branches in `vishwajit-vm/strutvane` | The hub publishes nothing. **No package repo has any line branch** (`git ls-remote --heads origin '*.x'` is empty in framework, auth, ui, create-strutvane and skeleton) |
| Fixes land on the oldest line and are **merged up** | All work lands on `main` through PRs ("Protect main" ruleset, every repo) |
| Docs built per branch | strutvane-docs keeps one folder per line (`versions/0.1.x/` … `versions/0.5.x/`) in one site build, driven by its own `versions.json` |
| The release script picks the dist-tag from `versions.json` on `main` | The synced `release.yml` runs **only on pushes to `main`** (plus manual runs). `publish-if-new.mjs` derives the tag from the version alone, and refuses any version below the current `latest` ("never move `latest` backwards") |

Two facts on the ground also disagree with each other today:
- strutvane-docs `versions.json` lists 0.3 and 0.4 as `"status": "security"` until June 2027 (ADR-0020's 6-month rule);
- SECURITY.md says that before 1.0 security fixes go only to the newest version, with no backports, and no line branch exists to backport to.

The docs promise more than the project does. This ADR settles which is true.

The forces:
- **Users** (enterprise B2B) need a support table they can plan around, installable old lines, and security fixes without forced major upgrades.
- **Maintainers:** one lead with 2FA, plus agents. Every maintained line costs CI minutes (macOS runners are already the bottleneck), backport work and one 2FA approval per package per release. Fifty packages times several lines doesn't fit.
- **Tooling:** CI and release come from strutvane-tooling by sync, so a change is made once and reaches every repo.
- **npm:** a bare install takes `latest`. A dist-tag that parses as a semver range is rejected, so `1.x` can't be a tag, but `latest-1` can (research §2.1, checked with npm 11.19.0's `semver` on 2026-11-14). Staging sets one dist-tag per version. CI has no dist-tag permission (ADR-0018), so any extra tag is a manual 2FA command.

## Decision

### 1. Who gets LTS: two tiers

| Tier | Packages | Support |
|---|---|---|
| **Tier 1: the core train** | `@strutvane/framework`, `@strutvane/auth`, `@strutvane/ui`, `create-strutvane`, `strutvane` (the npx launcher), `@strutvane/design-strata`, `@strutvane/design-crisp`, `@strutvane/design-vivid`, plus the `strutvane-skeleton` repo (no npm package; it follows create-strutvane's lines) | Full LTS windows (§2), with an `N.x` maintenance branch per line |
| **Tier 2: add-ons** | Every other `@strutvane/*` package (files, search, charts, log-viewer, tags, …) | **The latest major only** (Laravel's rule for its additional libraries), plus a **wide peer range**: an add-on's latest major supports every framework major that is still in its bug-fix window. Only if an add-on can't span both framework majors does it get an `N.x` branch, and then for **security fixes only**, until the framework major it targets reaches end of life |

**Recommendation: tiered, as above.** The plan's draft proposal ("everything on the 1.x train gets LTS") would mean ~50 repos × 2 lines, with a backport, a CI run and a 2FA approval for each. That roughly doubles the release load for packages most apps don't install. With the wide peer range, an app on framework 1.x still gets add-on fixes, through the add-on's latest major.

An add-on moves to Tier 1 only by a new ADR, for example if the installer starts installing it by default.

### 2. Support windows (from 1.0)

- **Cadence.** At most **one major a year** for the core train (target ~Q1). Minors and patches ship as often as needed and never break.
- **Phases of a Tier 1 major `N`:**

  | Phase | From → to | What lands |
  |---|---|---|
  | **Active** | `N.0.0` → the release of `N+1.0.0` | Features (minors), bug fixes, security fixes. Releases come from `main` and take npm `latest` |
  | **Maintenance** | `N+1.0.0` → bug-fix end | Bug fixes and security fixes, as patches only, from the `N.x` branch, tagged `latest-N` |
  | **Security** | bug-fix end → security end | Security fixes only (patches, from `N.x`) |
  | **End of life** | after security end | Nothing. The branch is locked, never deleted. Docs stay online with a banner |

- **Lengths (the plan's figures, which are Laravel's):**
  - bug-fix end = **the later of** `N.0.0` + **18 months** and `N+1.0.0` + 6 months;
  - security end = **the later of** `N.0.0` + **24 months** and `N+1.0.0` + 12 months.

  The "later of" clause means a late `N+1` never shortens anyone's overlap.
- **What "LTS" means for 1.x.** Every core major gets the same published windows. There is no special "LTS every second major" (rejected below, possible later by a new ADR). On 1.x the word means: a dated entry in the support table, fixes on the `1.x` branch for the whole window, `npm install @strutvane/framework@latest-1` working throughout, and an end-of-life notice ahead of time (§8).
- **Example.** If core 1.0 ships ~Mar 2027 and 2.0 ~Mar 2028: 1.x gets bug fixes until ~Sep 2028 and security fixes until ~Mar 2029. At most **two maintained lines plus `main`** exist at once.
- **Node and upstream dependencies.**
  - The `engines.node` floor never rises inside a major. CI follows the Node lines that are supported upstream: an EOL Node line leaves the matrix and new LTS lines join it. Node 24 reaches EOL in April 2028 *(unverified; check the Node release schedule)*, inside 1.x's window.
  - A maintenance or security line may take an upstream major (for example a database driver) only to stay secure, and only if Strutvane's public API doesn't change. The release notes say so.
- **Before 1.0** (corrects the docs' table):
  - only the **newest 0.N line** is supported, as SECURITY.md says and as the project actually works. strutvane-docs `versions.json` is changed to mark 0.3 and 0.4 unsupported (follow-up F2);
  - **one exception:** the last 0.x line before 1.0 gets **security fixes for 3 months after 1.0.0 ships**, from a `0.N.x` branch. That gives early adopters time to upgrade and rehearses the maintenance machinery (§4–§5) before any 1.x user depends on it. The lead may drop this.

### 3. Compatibility rules across the core train

1. **Lockstep `major.minor`, independent patches.**
   - Tier 1 packages share the `major.minor` line: when framework ships `X.Y.0`, auth, ui, the designs, create-strutvane and the launcher each release `X.Y.0` in the same release window (framework first), even if the only change is the peer range.
   - Patches stay **per repo** (`auth@1.2.4` beside `framework@1.2.7`). Unchanged packages are not republished.
   - "Strutvane 1.2" therefore means one coherent set, without one `fixed` group across repos, which Changesets can't do anyway.
2. **Peer ranges.**
   - Tier 1 packages peer on `@strutvane/framework` `^X.Y.0`, the first version of their own line.
   - Tier 2 add-ons peer on every supported framework major (`^1.0.0 || ^2.0.0`) and keep it as a peer plus dev dependency, so an app has exactly one copy (R5).
3. **`strutvane.compat` equals the framework peer range.** A tooling check fails if they differ. The framework refuses an incompatible package at boot (exit 7, docs/09 §11).
4. **The installer pins its own line.**
   - `create-strutvane@X.Y.Z` writes `^X.Y.0` for the train packages and installs from its matching skeleton branch: `main` for the active line, `N.x` for a maintenance line.
   - `npm create strutvane@latest` builds the active line; `npm create strutvane@latest-1` builds a 1.x app *(whether `npm create pkg@1` resolves a range is unverified; follow-up F9 tests it)*.
   - A line past end of life needs `--allow-eol`.
5. **Proof.** The hub nightly ecosystem job (R6, still to be built) installs each maintained line's train together, `latest` and every `latest-N`, and runs the acceptance app on each.

### 4. Release lines in a polyrepo

1. **Branches per Tier 1 repo:**
   - `main` holds the **active** line.
   - When `N+1.0.0` is about to ship, a maintainer cuts **`N.x` from the last `N.y.z` release commit**. The `cut-line` script (F6) does this, sets `.changeset/config.json` `baseBranch` to `N.x` on that branch, and prints the commands for the lead.
   - After the cut, `main` carries `N+1` (pre-releases `N+1.0.0-rc.K` on the `next` tag until `.0`).
   - **Breaking changes** wait, labelled `breaking` and milestoned for the next major, until the yearly major window opens on `main`. They never go to `N.x`.
   - Feature branches stay short-lived and merge back (the CLAUDE.md rule holds).
2. **Where a change lands.**
   - **Bug and security fixes land on `main` first**, then go down by cherry-pick.
   - A fix needed only on an older line (the code is gone from `main`) is a PR straight into `N.x`, labelled `line-only`.
3. **Backports.**
   - Labelling a merged `main` PR **`backport-N.x`** makes a workflow cherry-pick it (`git cherry-pick -x`) onto a branch from `N.x` and open a PR into `N.x`, titled `[N.x] <original title>` and linking the original.
   - On a conflict, the workflow comments on the original PR with manual steps instead.
   - The backport PR needs its own patch changeset and CI, like any PR.
   - Only fixes are backported: the bump guard on `N.x` refuses `minor` and `major` changesets.
   - Why cherry-pick down rather than ADR-0020's merge-up: in this model `main` always has the fix first, so no newer line can be forgotten. It is also the flow Changesets documents, and Node, Angular and Next.js use it.
4. **Versioning and changelogs per line.**
   - On `N.x`, `npx changeset version` runs in a version PR into `N.x`.
   - Each line's `CHANGELOG.md` records its own releases.
   - The GitHub Release for a maintenance version is created with `--latest=false` and tagged `vN.y.z`, as now.
5. **npm dist-tags, derived from the branch, not from a lookup:**

   | Branch | Version shape | dist-tag |
   |---|---|---|
   | `main` | stable `X.Y.Z` | `latest` (never moves backwards, as today) |
   | `main` | `X.Y.Z-rc.K` / `-next.K` **from 1.0 on** | `next` |
   | `N.x` (and `0.N.x` before 1.0) | stable, major (or `0.N`) equal to the branch's line | `latest-N` (`latest-0.N`); never moves backwards within that tag |
   | `N.x` | anything else | **refused** (fail closed) |

   - **`lts` and `1.x` are not used as tags.** `1.x` parses as a semver range, so npm rejects it. `lts` names only one line and suggests that some majors get less support than others, which isn't the policy.
   - Decision #131 sent `-next` versions to `latest` before 1.0. Under plain 0.x (#137) no `-next` versions are made any more, so from 1.0 a `-next`/`-rc` goes to `next`, and an experiment can never become the default.
6. **Staged publishing is unchanged.**
   - The release run on `N.x` stages the patch with `--tag latest-N`; the lead approves it on npmjs.com with 2FA, like every other release.
   - When a line is cut, the lead runs `npm dist-tag add <pkg>@<last N.y.z> latest-N` once per Tier 1 package (9 commands, printed by `cut-line`), so `@latest-N` works before the line's first patch.
   - Whether the approval applies the staged tag exactly as given is *unverified*; the rehearsal (F12) proves it before 1.0.
7. **End of life is enforced by GitHub, not by a table lookup.** At end of life a ruleset makes `N.x` read-only, so no push and therefore no release run is possible. The release workflow stays self-contained (no network read of a support table at stage time).

### 5. What the synced tooling must change (described here, built in strutvane-tooling after acceptance)

1. **`release.yml`:**
   - trigger on pushes to `main` **and** `'[0-9]*.x'`;
   - a first-step **ref guard** that accepts only `main` and `N.x`, for every event including `workflow_dispatch`;
   - concurrency grouped per branch;
   - bind the release job to a GitHub **environment `npm-release`** whose deployment branches are `main` and `*.x`. The lead then re-creates each Tier 1 trusted publisher with that environment (2FA; add-ons may follow later).
2. **`publish-if-new.mjs`:**
   - `distTagFor(version, branch)` implements the table in §4.5;
   - the "never move backwards" check applies to the chosen tag;
   - a maintenance version must belong to its branch's line;
   - unit tests cover every row, including the refusals.
3. **`ci.yml`:**
   - push trigger on `main` and `*.x`; `pull_request` already covers PRs into any branch;
   - scheduled runs only fire on the default branch, so a **nightly (or weekly) `maintained-lines` job** checks out each unlocked `*.x` branch and runs the gate plus `npm audit --omit=dev`, opening an issue on failure;
   - the changeset check compares against the PR's **base branch**, not `main`;
   - on `N.x`, the bump guard allows `patch` only.
4. **Backport workflow** (`backport.yml` plus a small script, no third-party action):
   - label-triggered;
   - `cherry-pick -x`, a PR into `N.x`, and a comment on conflict;
   - tests for the script.
5. **Line scripts:**
   - `cut-line`: create `N.x`, set `baseBranch`, apply the ruleset, print the `npm dist-tag add` commands for the lead;
   - `eol-line`: lock ruleset, final release note, update the support table.
6. **Rulesets:**
   - extend "Protect main" to `refs/heads/*.x` (PR only, required `passed` check, no force-push or deletion);
   - add a "Lock end-of-life line" ruleset template.
7. **Dependabot:** version updates stay on `main`. Dependabot's security updates appear to target only the default branch *(unverified)*, so the `maintained-lines` audit job (item 3) covers advisories on `N.x`.
8. **Metadata checks:** `strutvane.compat` equals the framework peer range; a Tier 1 package's `major.minor` matches the framework line it peers on.

### 6. Deprecation policy and timelines

- **APIs.**
  - Deprecate in any minor of major `N`; remove in `N+1.0.0` at the earliest. Before 1.0: deprecate in `0.N`, remove in `0.N+1` at the earliest.
  - Only a security fix may break sooner, and its advisory says so.
- **Every deprecation has:**
  - a TSDoc `@deprecated` naming the replacement and the removal line;
  - a once-per-process runtime warning through the framework logger, with a stable code (`STRUTVANE_DEPRECATIONS=off|throw` for apps and CI);
  - an entry in the deprecation registry and on the docs deprecation page (R7);
  - an upgrade-guide entry in Laravel's format (likelihood of impact, before/after, how to keep the old behaviour).
- **Renames** keep a working alias for the whole major.
- **Packages.** A package that is retired or absorbed:
  - is announced in one minor;
  - gets `npm deprecate` with a pointer to its replacement once the replacement is published (the lead's 2FA);
  - has its repo archived (never deleted).

  A retired Tier 1 package keeps security fixes until the line it shipped with reaches end of life.

### 7. Security fixes

1. Reports arrive through GitHub private vulnerability reporting (SECURITY.md). A draft GitHub security advisory opens in the affected repo, listing affected ranges **per line**.
2. Until the fix is public, details live only in the git-excluded private findings file (`docs/research/2026-11-15-audit-findings.md`, backed up by `backup-private.mjs`): never in commits, PR text, STATE, NEXT or HANDOFF (HANDOFF §2 rule 7).
3. The fix is built in the advisory's temporary private fork, against `main` and then each supported `N.x`. Each fix carries a regression test for its whole class (R3).
   - GitHub Actions don't run in those private forks *(unverified)*, so CI evidence (#175) can't exist before disclosure. **The coordinator runs the full gate 3× locally on every affected branch** as the merge evidence. This is the one exception to #175.
   - Whether the advisory "merge" honours the required `passed` check is *(unverified)*; F12 checks it.
4. All affected maintained lines are merged and staged **the same day**, and the lead approves them in one 2FA batch. Then the advisory is published with patched versions per line, a CVE is requested through GitHub's CNA, and SECURITY.md's table is updated.
5. Targets stay as in SECURITY.md: acknowledgement within 48 h, assessment within 5 business days, a fix for high or critical issues within 14 days where feasible.
6. End-of-life lines get no fix. The advisory lists them as affected with "upgrade". Only for a critical issue does the lead run `npm deprecate` on the affected end-of-life versions.

### 8. End-of-life notices

- **3 months before** a line's bug-fix end and before its security end:
  - a docs banner on that line's pages;
  - a line in the next release notes of every Tier 1 package;
  - a warning in `node strut about` and `doctor`. They read the support table's public copy, cached, and **never block or fail offline**.
- **At end of life:**
  - a final release note;
  - the branch is locked (§4.7);
  - the line's docs stay online with an "unsupported" banner;
  - `create-strutvane` asks for `--allow-eol`.
- Versions are **not** `npm deprecate`d just for reaching end of life. That would warn on every install of every pinned app; Node and Laravel don't do it either. The critical-issue exception is in §7.6.
- **The support table is strutvane-docs `versions.json`.** It exists, has a schema test and drives the version switcher. It gains `tier`, per-line `bugFixesUntil` / `securityUntil` for each major, and the branch and dist-tag. It is updated in the same PR that releases a `.0` or cuts or locks a line (R7, R8). ADR-0020 put this table on hub `main`; it moves to the repo that already serves it.
- **Docs per line** keep strutvane-docs' one-folder-per-line build (`versions/1.x/`, `versions/2.x/`). ADR-0020's one-build-per-branch is dropped: the folder model is built, tested and live.

## Alternatives considered

| Option | Pros | Cons | Why not |
|---|---|---|---|
| **ADR-0020 as written** (monorepo, one `fixed` group, merge-up, one train tag) | Already drafted; one number for everything | Describes a repo layout that doesn't exist; Changesets can't run a `fixed` group across repos; merge-up across ~50 repos means ~50 merge-up PRs per fix | The ecosystem stayed a polyrepo (ADR-0002) |
| **Laravel-style branches**: `main` = next major, `N.x` = current line releasing `latest` | Exactly Laravel; the default branch shows the stable line | The dist-tag then depends on whether the line is current, which needs a support-table lookup at stage time. Most daily work would move off `main`. Every repo's default branch changes at each major | Trunk plus maintenance branches keeps `latest` on `main` and the dist-tag a pure function of the branch name |
| **Every package gets full LTS** (the plan's draft proposal) | One rule; maximum promise | ~50 repos × 2 lines: backports, CI minutes (macOS is already the bottleneck) and a 2FA approval each; most add-ons have few users | Tier 2's wide peer range gives framework-1.x users add-on fixes at a fraction of the cost. Promote add-ons by ADR when warranted |
| **Add-ons: latest major only, with no peer-range rule** (strict Laravel) | Cheapest | An add-on that drops framework 1.x strands 1.x apps without fixes | The wide-peer-range duty closes that gap |
| **LTS every second major, 36 months** (`docs/10` §6.8) | Attractive to enterprises | Three lines at once; too much for one maintainer plus agents | Possible later by a new ADR once there are more maintainers |
| **Keep ADR-0020's 6 months of security fixes for every older 0.x line** | Matches what the docs site shows today | 0.x lines changed weekly (0.3 → 0.5 in 8 days); no line branch exists; nobody has backported anything | Over-promises. Replaced by "newest 0.N only, plus 3 months for the last 0.x line" |
| **Dist-tag from `versions.json` at stage time** (ADR-0020) | One source of truth | A network read in every release run, and a release depends on another repo's file | The branch name decides the tag; a locked ruleset enforces end of life |
| **`lts` / `1.x` / `v1-lts` tags** | Familiar from some projects | `1.x` and `v1.4` are rejected by npm as semver ranges; `lts` covers one line only | `latest-N` is the npm CLI's own convention and scales to any number of lines |
| **A third-party backport action** | No script to write | Another supply-chain dependency with write access to every repo | A ~100-line own script, tested, synced from tooling |

## Consequences

- **Positive:**
  - Users get a dated, honest support table: 18 months of bug fixes and 24 months of security fixes for every core major, installable with `@latest-N`, and documented per line.
  - The release flow stays the one everybody knows: `main` releases `latest`, and a maintenance line differs only by its branch and tag. Staged publishing with 2FA is untouched.
  - The docs stop promising support for 0.3 and 0.4 that nobody delivers.
  - The workload is bounded: at most two maintained lines plus `main`, only in the 9 Tier 1 repos.
- **Negative / costs we accept:**
  - Each backport is a second PR with its own CI run (macOS included in release runs), and each maintenance release is one more 2FA approval per package.
  - At each major cut: 9 manual `npm dist-tag add` commands, and the line rulesets.
  - Re-creating the 9 Tier 1 trusted publishers with the `npm-release` environment (the lead, 2FA, once).
  - Security fixes are gated locally rather than by CI before disclosure.
  - Lockstep minors make auth, ui, the designs and the installer release `X.Y.0` even when only their peer range changed.
- **Risks:**
  - The staged-tag and advisory-merge behaviours are unverified until the rehearsal (F12).
  - If the rehearsal shows a staged version can't carry `latest-N`, the fallback is to stage with `latest-N` and have the lead add or move the tag by hand after approval. That is one more 2FA step per maintenance release.
- **Follow-ups (once accepted)**, rough agent-hours (±30%):

  | # | Work | Where | Agent-h |
  |---|---|---|---|
  | F1 | Mark ADR-0020 superseded; blueprint-sync docs 00 (D18, D20), 10 §6/§11, 18 §8, 19 R8, GOVERNANCE §5, SECURITY.md (supported-versions table), CLAUDE.md; ECOSYSTEM.md §6 through tooling | hub, tooling | 3 |
  | F2 | Correct `versions.json` now (0.3, 0.4 unsupported); add `tier`, branch, dist-tag fields and a support-policy page | strutvane-docs | 2 |
  | F3 | `release.yml` ref guard, `*.x` trigger, per-branch concurrency, `npm-release` environment; branch-aware `distTagFor` and checks, with tests | tooling | 5 |
  | F4 | `ci.yml` on `*.x`; `maintained-lines` nightly gate and audit job; changeset check against the base branch; patch-only bump guard on `N.x` | tooling | 4 |
  | F5 | Backport workflow and script (`backport-N.x` label, cherry-pick, PR, conflict comment), with tests | tooling | 5 |
  | F6 | `cut-line` and `eol-line` scripts (branch, `baseBranch`, rulesets, printed `npm dist-tag add` commands, release note) | tooling | 4 |
  | F7 | Extend "Protect main" to `*.x` in every repo (a `gh api` script); "Lock end-of-life line" ruleset template | hub scripts | 2 |
  | F8 | Guide for the lead to re-create the 9 Tier 1 trusted publishers with the environment, then verify one release run | tooling docs | 1 (+ the lead's 2FA) |
  | F9 | `about` / `doctor` support status and EOL warnings (offline-safe); installer `--allow-eol`, `@latest-N` and range tests | framework, create-strutvane | 5 |
  | F10 | Deprecation helper (once-per-process warning, stable codes, `STRUTVANE_DEPRECATIONS`), registry, CI consistency check, if the framework lacks one (check first) | framework, tooling | 4 |
  | F11 | Metadata checks: `strutvane.compat` = peer range; Tier 1 lockstep `major.minor` (tooling check plus the hub nightly job) | tooling, hub | 2 |
  | F12 | **Rehearsal** on the last 0.x line before 1.0: cut `0.N.x`, backport a real fix, stage with `latest-0.N`, the lead approves, then check the dist-tag, the GitHub Release (`--latest=false`) and an advisory-fork merge on a test advisory | one Tier 1 repo | 3 (+ the lead's 2FA) |
  | F13 | Docs: support policy, security process and backport contributor guide pages | strutvane-docs | 3 |
  | | **Total** | | **~43 h** (doc 21 §0.4 budgets 35 h) |

- **Unverified (check before relying on them):**
  - that an approved staged version keeps the staged dist-tag (`latest-N`);
  - whether `npm create strutvane@1` resolves a range;
  - that GitHub Actions don't run in advisory private forks, and how advisory merges interact with required checks;
  - that Dependabot security updates target only the default branch;
  - Node 24's EOL date.
