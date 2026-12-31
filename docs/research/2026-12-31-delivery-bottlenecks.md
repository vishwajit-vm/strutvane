# Delivery bottlenecks (measured 2026-12-31)

> Why work piles up between "code done" and "released", what was fixed on 2026-12-31, and what is
> left. Numbers come from the GitHub API on 2026-12-31 (`gh run list`, the jobs API, `gh search
> prs`), checked by the coordinator.

## 1. The measurements

| What | Value |
|---|---|
| Open PRs in the org | 274: 150 ours, 124 Dependabot |
| framework CI, median time from push to a finished run (last 30 runs) | **517 min** (max 692) |
| mail-templates CI, same | 15 min (max 362) |
| framework run 52633863611: macOS jobs waiting for a runner | 259 min and 182 min; every other job started at once and ran 0–19 min |
| auth run 52633265601: macOS wait | 185 min and 115 min; every other job ran 2–6 min |
| auth 0.5.8 release run 52632893797 | macOS Node 26 job **cancelled** without a runner, so the release step was skipped and 0.5.8 never staged |

GitHub's plan runs at most five macOS jobs at a time across the whole org (~40 repos). Every PR
asked for two (Node 24 and 26 until 28 Dec, then one), every Dependabot PR asked for the same,
and "Protect main" required the macOS check. So **one macOS queue gated every merge in every
repo**, and a cancelled macOS job silently skipped releases. Earlier evidence: hub
`docs/research/2026-12-29-macos-ci-runners.md` (0 macOS-specific test failures in ~630 jobs a
week).

## 2. Fixed on 2026-12-31

1. **macOS no longer runs on pull requests** (strutvane-tooling#18, merged 3948447). The job keeps
   the required name `verify (macos-latest, node 24)` and runs in release runs, nightly and on
   demand; a job skipped by its `if` counts as passed, so **no ruleset change is needed**. A new
   `ci passed` job checks every gate (fails closed). A nightly macOS failure opens an issue
   "Nightly CI failed on main". Synced to every library and app repo by `chore/sync-ci-1231` PRs.
   Releases still require macOS: a release run that loses its macOS job is re-run
   (`gh run rerun <id> --failed`, then check that the attempt number went up), never skipped.
2. **Fewer Dependabot PRs** (strutvane-tooling#19): dev-dependency majors arrive as one grouped PR
   per repo, `@types/node` majors are ignored (packages target Node 24), and the npm open-PR limit
   is 3.

### Result the same day

- The tooling#18 sync merged in 36 repos within about 25 minutes of opening, each PR mergeable 3–10 minutes after its push (before: hours). framework took longer only because its sync PR also had to carry a lockfile fix: new public high advisories against `ws` (GHSA-rx28-c24h-x234 and three more, via @libsql/client) made the audit gate fail on every framework PR; framework#161 updates ws to 8.23.4.
- auth, form-builder and workflows sync PRs wait until their merged versions are live (a merge into a release-enabled main must not land between a version merge and its release).
- Dependabot: the 41 open @types/node major PRs were closed (38 by its own ignore command or a close note; 3 sit in archived repos), and tooling#19 is being synced. Open Dependabot PRs: 124 → 79 the same evening.
- Release runs still need macOS: auth 0.5.8's release run waited again for a macOS runner after the re-run. Releases are rarer than PRs, so this is acceptable for now; if it keeps blocking releases, the next step is a paid larger macOS runner or a self-hosted Mac (the lead's call).

- **Regression, found and fixed the same evening:** tooling#18 added a nightly-report job with `issues: write` to ci.yml, and release.yml calls ci.yml with `contents: read` only. A called workflow's jobs may not ask for more than the caller grants, even skipped jobs, so every release run on the new workflow ended in `startup_failure` and nothing staged (first seen on auth, run 52989006385). tooling#20 (merged 928427d) grants `issues: write` to the ci call and adds a test that release.yml grants every write scope a ci.yml job declares; synced to 36 repos (`chore/sync-release-1231`). The next release runs started normally.
- Decision #175 (the lead, 31 Dec): GitHub CI is the merge evidence in every repo. Applied the same evening: the 11 add-on 0.1.1 version PRs, charts#17, dashboards#22, ui#24, design-vivid#24 and skeleton#28 merged on green CI.

## 3. Still a bottleneck (next)

| Bottleneck | Effect | Proposed fix | Who decides |
|---|---|---|---|
| Coordinator re-runs every gate 3× on one laptop | Overheating, gates time out under load, two gates collided in one folder (create-strutvane#38 went red for nothing) | Accept CI as merge evidence for every repo, as decision #151 already does for the framework: CI runs Linux + Windows × Node 24/26 and a repeat-3× job on every PR. Keep a local gate only for real-server integration suites CI can't run | **Decided 2026-12-31: decision #175** |
| 150 of our own PRs open | Merge order and rebases cost more than the work; holds (framework 0.6.0 first) block chains | Finish or close in dependency order before starting new work; one release train at a time | coordinator |
| 124 Dependabot PRs already open | CI load, noise | After tooling#19 is synced: close the `@types/node` major PRs and the fast-check ones superseded by the `chore/fast-check-5` PRs | coordinator |
| npm staging needs the lead's 2FA per version | Releases wait for the lead | Approve in batches; the coordinator lists ready staging ids once a day | the lead |
| Unreleased add-ons wait for a trusted publisher (form-builder, workflows, translations) and npm support (files) | First releases blocked | The lead sets the trusted publishers on npmjs.com | the lead |
