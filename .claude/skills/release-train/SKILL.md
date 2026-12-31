---
name: release-train
description: Take verified Strutvane PRs to staged npm releases safely — local 3× gates on capped CPU lanes, merge order, first releases of new add-ons, macOS runner shortages, staging-id collection for the lead's morning approval, and GitHub Releases once a version is live. Use whenever you gate, merge, version, stage or release any Strutvane package, or watch release runs overnight.
---

# release-train: from a green PR to an approved npm release

The scripts live in hub [`scripts/release/`](../../../scripts/release/) (Node 24+, no dependencies, every one has `--help`). They share these exit codes: **0** done · **1** stopped, read it · **2** usage · **3** gave up waiting · **4** identity-check failed. Their tests run with `node --test "scripts/**/*.test.mjs"` against a fake `gh`/`git`/`npm`, with no network.

| Script | What it does |
|---|---|
| [`gate.mjs`](../../../scripts/release/gate.mjs) | Local 3× gate of a PR head in `packages/_work/dep-<dir>`, under a lane lock, on capped CPU |
| [`capped.mjs`](../../../scripts/release/capped.mjs) | Runs any command on one lane's 4 cores at low priority (exit code passed through) |
| [`cpu-guard.mjs`](../../../scripts/release/cpu-guard.mjs) | Exits when total CPU stays above 90% for 3 samples: start it next to local gates |
| [`ship-version.mjs`](../../../scripts/release/ship-version.mjs) | Waits for CLEAN, re-runs shortage-cancelled macOS jobs, merges with `--match-head-commit`, prints the staging id |
| [`stage-watch.mjs`](../../../scripts/release/stage-watch.mjs) | Watches release.yml runs on given commits (up to 10 h) and prints the staging ids. `--no-rerun` makes it read-only |
| [`first-release.mjs`](../../../scripts/release/first-release.mjs) | First release of a new add-on, in the order that never stages `0.0.0` |
| [`dev-chain.mjs`](../../../scripts/release/dev-chain.mjs) | Runs gate.mjs on a list of PRs, then ship-version.mjs for each green one (after its version PR if given) |
| [`cancel-noop-releases.mjs`](../../../scripts/release/cancel-noop-releases.mjs) | Cancels release runs that can only end in "already on npm", to free macOS runners |
| [`sync-prs.mjs`](../../../scripts/release/sync-prs.mjs) | After a tooling merge: syncs every target repo on a branch; `--open-prs` commits, pushes and opens PRs |

**What these scripts never do:** publish, approve or move a dist-tag on npm (the lead approves each staged version on npmjs.com with 2FA), force-push, merge with `--admin`, or switch accounts. Every merge, commit and push is preceded by `scripts/identity-check.mjs`, and its **exit code** is checked (never piped), with one retry after 40 s.

## 1. Gate: 3× green, in lanes

1. **Review the diff first** (bugs, security, TSDoc and comments), then gate the exact head you reviewed. `gate.mjs` skips a repo whose branch head no longer matches the `<sha7>` you give it.
2. **CI is the evidence, in every repo** (decision #175, 31 Dec, extends #151): a PR merges when its GitHub CI is fully green (`verify` Ubuntu + Windows × Node 24/26, `repeat` = tests 3× in a row, `security`, `package-check`, `integration` where present, `ci passed`). No local 3× gate. Read the CI results, not just the badge: a test skipped on one OS is only covered on the others. Local runs are now for targeted tests and for real-server suites CI cannot run; the lanes below apply to those.
3. **Lanes:** a = cores 0–3 (lock `packages/_work/.gate-lock`), b = cores 4–7 (`.gate-lock-b`), c = cores 8–11 (`.gate-lock-c`). One gate per lane at a time. The lock is a directory, so the old bash gates and `gate.mjs` share it. The lock is removed on errors and on Ctrl+C. If a crash left one behind, check that nothing is running before you remove the directory.
4. **At most two heavy gates at once** (HANDOFF §5, 7 and 23 Dec: four framework-size gates at once ran one test for 94 minutes; ten agents made Docker answer 500). Overnight, keep at most 3 agents in total. Run `cpu-guard.mjs` in the background and pause new gates when it exits.
5. **Framework too** (decision #151, now #175 for all repos). A local full framework gate (about 7,400 tests plus database containers) overheats the laptop. Framework PRs merge when GitHub CI is fully green: verify on Ubuntu, Windows and macOS (Node 24 and 26), plus the `repeat` job (tests 3×), package-check and security. Record "CI 3× evidence (decision #151)" in the PR and in STATE. Still review the diff and run targeted local tests through `capped.mjs`.
6. **Timing-sensitive tests** (cancel/abort timing, installer e2e) fail when Docker apps or other gates run alongside. Re-run them alone before you call a failure real.
7. **POSIX-only tests are skipped on Windows:** read the CI `repeat` job before you trust a local "3× green" (14 Dec: it found a real signal race).

```bash
node scripts/release/gate.mjs tags:dependabot/npm_and_yarn/x:abc1234 --lane b
node scripts/release/cpu-guard.mjs &     # exits when CPU stays above 90%
```

## 2. Release order

- **Framework first.** Add-ons depend on the published framework, so merge and release the framework, wait until it is live, and only then move add-on ranges onto it.
- **Version before merge.** Where `RELEASE_ENABLED=true`, every push to `main` runs the release workflow. Run `npx changeset version` on a release branch, so the merge carries the new version. **A changeset-only merge stages nothing** (`stage-watch` reports it as "no staging line").
- **A 0.x minor bump moves `strutvane.compat`** in the framework's own package.json (the compat test catches it), and the add-on peer ranges follow (`^0.4.0 || ^0.5.0`).
- **Packages with `.changeset/pre.json` in exit mode** version to x.y.0 of their own line (health 0.2.0), not to the framework's number.
- **First release of a new add-on** (`first-release.mjs`). The order: merge the feature PR while `RELEASE_ENABLED` is **unset** → version PR → set `RELEASE_ENABLED=true` → merge the version PR with `ship-version.mjs`. Any other order stages the unversioned `0.0.0` (9 Dec). The lead must first create the npm trusted publisher. The script refuses when the variable already exists and no version PR does. It also never reads an empty answer from gh as "unset".
- **Merge a PR** with `ship-version.mjs <repo> <pr> --expect-head <gated sha7>`. `--match-head-commit` makes GitHub refuse the merge if anything was pushed after your gate.

```bash
node scripts/release/first-release.mjs tags 12 0.1.0 --why "First release: tags for any model."
node scripts/release/ship-version.mjs tags 13 --expect-head 1a2b3c4
node scripts/release/dev-chain.mjs tags:14:fix/x:5d6e7f8:13 --lane a
```

## 3. GitHub Actions trouble

- **macOS runner shortage.** A macOS job that ends "cancelled" (or "failure") **with 0 steps** never got a runner. That is not a test result. Re-run it with `gh run rerun <id> --failed`, and **check that `attempt` went up**: during a gh timeout the re-run silently does nothing (23 Dec). The scripts do both, and they stop on any job that ran steps and failed. A protected `main` waits for these jobs, and a release run stages nothing until macOS passes.
- **Stale release runs hold runners.** `cancel-noop-releases.mjs` cancels a queued or running release run only when its version is unchanged against its first parent **and** that version is already on npm. If either fact is unknown, the run stays. A version that npm has not accepted yet (files' 403) is never cancelled. `stage-watch.mjs` also skips re-running a run whose version is already on npm.
- **TruffleHog** scans every commit of a PR, and it flags fake credentials and `user:pass@` URLs even in tests. Mark the line `// trufflehog:ignore` before the first commit, and put the URL in its own constant, because the formatter moves a trailing marker. If an older commit in the PR is flagged, rebuild the branch as one commit (`git commit-tree <tree> -p origin/main`), push it as a **new** branch and open a new PR. Never force-push.
- **Laptop sleep and network drops.** Every read in the scripts is retried on empty or timed-out output until its deadline, so a sleeping laptop only delays a watcher. Ask the desktop app to keep the machine awake for overnight runs.

## 4. Staging ids and the morning approval table

After each merge, `ship-version.mjs` or `stage-watch.mjs` prints one line: `STAGED <id>`, `already on npm`, or `NO STAGING ID` with the npm errors (E403/E404). Collect them into one table for the lead. Keep staging ids in the chat and in the session's scratchpad logs only, never in committed files:

| # | Package | Version | Staging id | PR / merge | Notes |
|---|---|---|---|---|---|
| 1 | `@strutvane/framework` | 0.x.y | (from the log) | framework#NN abc1234 | approve first: add-ons need it |

Order the rows by dependency: framework first, then auth/ui, then the add-ons. Never approve on the lead's behalf. Keep working while you wait: stage, list the ids, and let the lead approve when they can.

## 5. After the lead approves: check, then GitHub Release

1. `npm view @strutvane/<pkg>@<version> gitHead` must equal the merge commit. `npm view @strutvane/<pkg> dist-tags.latest` must show the version.
2. Create the GitHub Release from that version's CHANGELOG section, at exactly that commit:
   `gh release create v<version> --repo vishwajit-vm/<repo> --target <gitHead> --title v<version> --notes-file <section.md>`
3. Record it in STATE.md (live, gitHead checked, Release created).

## 6. Docker cleanup (after every test run that used Docker)

Remove only what the test created: our containers, volumes and networks, found by exact name or by our prefixes (`sv-…`, `s13…`, the test project name), plus the dangling images we built. **Never** `docker system prune`, never restart Docker Desktop, and never touch other projects' containers (`flo-*`, `lms-*`, `python-practice`). Tell every agent that uses Docker the same thing in its brief.

## 7. Identity and the stop rule

- Run `node scripts/identity-check.mjs` before every commit and push. Check the exit code, and chain with `&&`, never `;` (20 Dec incident). If it fails twice, push nothing and tell the lead.
- On "stop" or the usage cap, follow HANDOFF §4. Kill the watchers (they hold no state: re-running a script resumes it), commit WIP by path, and write each staging id you collected into the chat summary.
