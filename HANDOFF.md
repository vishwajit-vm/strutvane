# HANDOFF.md: how any AI session (any Claude account) picks up and hands back Strutvane work

> **Why this file exists:** the project lead uses more than one Claude account, and each account has its own private memory. This file is the **shared memory**: it lives in the repo, so every account and session reads the same thing. Private, per-account memory is only a cache and must never contradict this file, `STATE.md` or git.
>
> Read with `CLAUDE.md` (which imports it), `STATE.md` (live status) and `docs/21-delivery-plan.md` §0 (dashboard).

## 1. Start of every session (any account), in this order
1. Read `CLAUDE.md`, `.claude/ECOSYSTEM.md`, then **`STATE.md`** in full.
2. Read §5 of this file (the session log): the newest entry says where the last session stopped and what it left half-done.
3. Run `node scripts/state-check.mjs` in the hub. It must print `OK`. If it reports unpushed or uncommitted work, find out who left it (session log), and don't build on top of it until it's understood.
4. **Identity check (mandatory):** run `node scripts/identity-check.mjs`. It must print `OK`.
   - **What it checks:** every repo's commit email is the project lead's **personal** email, and the active GitHub CLI login is the **personal** account `vishwajitvm`. Strutvane is a personal project on a personal GitHub org; a work account and a work email also exist on this computer and must **never** be used here.
   - **If it fails:** don't commit, push or run `gh` against these repos. Don't switch accounts or change `git config` yourself. Tell the project lead which check failed.
   - **When to run it again:** before **every** commit and push, because the login can change in the middle of a session.
5. Read the `NEXT.md` of the branch you'll work on (for example framework `v2/data-layer`, `v2/app-core`).
6. Only then plan the work. Take the next item from `STATE.md` §4 / §2a, or `docs/21-delivery-plan.md` §0.3–0.4, unless the project lead says otherwise.

## 2. Anti-hallucination rules (binding)
1. **Check, don't remember.** Before saying something is merged, pushed, passing, released or decided, check it (`git log`, `git status`, `git ls-remote`, the gate output, `state-check`).
2. **Files beat memory.** If a summary, your own memory or a chat message disagrees with git or `STATE.md`, git wins; fix the note.
3. **Verified vs reported.** A test count is "verified" only once the coordinating session re-runs it itself. An agent's numbers are marked *(agent-reported)* until then.
4. **Never invent:** no made-up commit ids, test counts, versions, APIs, package names or dates. Say "I don't know" and look.
5. **Write it down in the same change.** Status goes in `STATE.md`, decisions in `spikes/CONSISTENCY-2026-11-15.md` or an ADR, branch progress in that branch's `NEXT.md`, the session's story in §5 below, all in the same commit as the work.
6. **After a context summary:** re-read `STATE.md` and §5 before acting. A summary is a lossy copy.
7. **Security findings that are not fixed yet** go only in the git-excluded private file `docs/research/2026-11-15-audit-findings.md`, never in commits, `NEXT.md`, `STATE.md`, commit messages or this file. Counts ("2 critical") are fine; the "how" is not.

## 3. Working rules that bite (the full rules are in `CLAUDE.md` and `.claude/ECOSYSTEM.md`)
- npm only. Gate before every commit: `npm ci` then `npm run ci`; commit or push only if it exits 0 (WIP commits on a work branch at a stop are the one exception, and are labelled WIP).
- Conventional commits, signed off (`git commit -s`). Stage by path (pathspec); in the hub, never `amend`, `reset`, `checkout` or `stash` (other sessions may be working there).
- **`main` is protected in every Strutvane repo** (ruleset "Protect main", set by the lead's request on 2026-11-30, no bypass, admins included): no deleting it, no force-push, and **changes reach `main` only through a pull request** (`gh pr create`, then `gh pr merge` as `vishwajitvm`), with every review thread resolved. On the 13 repos with the standard CI, the PR also needs `verify` on Linux, Windows and macOS (Node 24) and, where the job exists, `security (audit, secrets)`. Since 2026-12-31 (strutvane-tooling#18) the macOS job is skipped on pull requests (it runs in release runs, nightly and on demand) and a skipped job counts as passed, so PRs no longer wait for a macOS runner; a release run that loses its macOS job is re-run, never skipped (`docs/research/2026-12-31-delivery-bottlenecks.md`). This includes the hub: STATE/HANDOFF/plan updates go on a branch and merge by PR. The private backup repo can't have rules on GitHub's free plan; `backup-private.mjs` keeps pushing there directly. To change the rules: each repo's Settings → Rules → Rulesets.
- Work on short-lived branches and merge into `main` only when the PR's GitHub CI is fully green (decision #175, 31 Dec: CI is the merge evidence in every repo; the coordinator reviews the diff and the CI results instead of re-running a local 3× gate). `RELEASE_ENABLED=true` on framework, auth, ui, logs and create-strutvane: **any push to `main` there runs the release workflow**, so run `changeset version` first and merge the framework first.
- **Releasing:** follow the `release-train` skill (`.claude/skills/release-train/SKILL.md`). Use its scripts in `scripts/release/` (3× gates in capped CPU lanes, `ship-version`, `stage-watch`, `first-release`), not one-off scratchpad scripts, which a reboot loses.
- Never: commit `.env`, secrets or Docker files; type passwords, OTPs or tokens; publish or approve on npm without the project lead's 2FA; touch `C:\personal_projects\demo-strutvane-project`.
- Commit and push only after `node scripts/identity-check.mjs` prints `OK` (personal email and personal GitHub account only, never the work ones).
- Ask the project lead before: creating, renaming or deleting repos; pushing to `main` in a new way; anything a running agent says it was blocked from doing.

## 4. Stop protocol: on "stop", "pause", the usage limit, or a hand-over to another account
**When the project lead says "stop": stop immediately.** No new work, no verification runs, no waiting for agents to finish their steps.
1. Stop every subagent and background task (TaskStop / stop the shells and sleep timers).
2. Commit everything uncommitted on its work branch, by path, with a `wip:` / `docs(next):` message. Update that branch's `NEXT.md`: done, half-done, next, how to verify.
3. Update `STATE.md` (§2 rows, §2a, §6 log; mark agent numbers *(agent-reported)*).
4. Update `docs/21-delivery-plan.md` §0 (the dashboard: % done, done list, now / next / after, hours spent and left, release dates), then regenerate the PDF:
   ```bash
   node scripts/plan-to-pdf.mjs docs/21-delivery-plan.md <temp-dir>/plan.html
   "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" --headless=new --disable-gpu --no-pdf-header-footer --print-to-pdf="C:\personal_projects\strutvane\docs\21-delivery-plan.pdf" "file:///<temp-dir>/plan.html"
   ```
5. Add an entry at the top of §5 below (template there).
6. Run `node scripts/identity-check.mjs`. Only if it prints `OK`: commit the hub (`docs(state): …`) and **push every repo and branch**. If it fails: commit nothing more and push nothing; say so in the §5 entry and to the project lead.
6a. **All memory layers (the lead, 2026-11-21: "memory, state, results, failures, all must be there … what you did last, where you stopped or got interrupted"):**
    - every touched repo's **own memory**: its active branch's `NEXT.md` (done / half-done / results with numbers / failures / next / how to verify). Its `CLAUDE.md` is updated whenever a lasting fact about the repo changes. Commit these on the work branch, never directly on a release-enabled `main` just for notes.
    - an interruption (network stall, killed agent, usage cap) is written down like a stop.
    - then **back up what can't be public:** run `node scripts/backup-private.mjs`. Every Strutvane repo is public, so these go to the PRIVATE repo `vishwajit-vm/strutvane-private`, so losing this computer loses nothing (decided by the lead on 2026-11-21):
    - branches with unreleased security fixes (as `<repo>/<branch>`);
    - the private findings file;
    - each account's Claude memory folder;
    - the demo app and its acceptance suite;
    - **per-package memory** `packages/<name>/` (generated STATUS.md, every branch's NEXT.md, RELEASE-READINESS.md, CLAUDE.md) and the hand-written `context/CONTEXT.md` (rewrite it at every stop: last action, result, failures, where it stopped, next).
    A new account restores from there: `git clone` it, copy `memory/account-a/*` into its own memory folder, and fetch a fix branch with `git -C packages/<repo> fetch https://github.com/vishwajit-vm/strutvane-private.git <repo>/<branch>:<branch>`.
6b. **Docker cleanup (the lead, 29 Dec: "when I say stop … include docker things as well … cleanup"):** remove every unused Strutvane container, its volumes, our test-app networks, Strutvane test images (postgres, mysql, mariadb, node, meilisearch, typesense, mailpit) and the unused build cache (`docker builder prune -af`, `docker image prune -f`). Keep only what a running Strutvane test still uses and `demo-strutvane-project*`; never touch other projects (flo-*, lms-*, python-practice, mssql). Report the space freed (`docker system df` before and after).
7. Release this session's git worktrees once their branch is pushed and clean (`git -C packages/<repo> worktree remove <path>` and then `git worktree prune`). Worktrees in a session's scratchpad belong to that session only: while one exists, no other session or account can check out that branch. The branch and its commits stay.
8. Run `node scripts/state-check.mjs` and report the result in one line.
9. Update your own account's private memory with a pointer to this file. Nothing more is needed, because the facts live here.

**Same computer, different Claude accounts:** both accounts use the same project folder, so nothing needs to move between them. But only one account works at a time, and each finishes the stop protocol (including step 7) before the other starts.

**The 5-hour usage limit:**
- If the session can read usage (the Claude desktop app's usage tool), check it every ~15 minutes while agents run.
- At about **85%**, run the stop protocol above, so everything is pushed before 100%.
- If usage can't be read, run the stop protocol after each big milestone anyway; then hitting the limit loses nothing.

## 5. Session log (newest first; every session adds one entry when it stops)
Template:
```
### YYYY-MM-DD HH:MM (timezone): <account label, e.g. "account A" / "account B"> — <one-line summary>
- Did: …
- Commits / branches (pushed? yes/no): …
- Verified by re-running: … | Agent-reported only: …
- Left half-done: … (see <repo> NEXT.md)
- Next session should start with: …
```

### 2027-01-01 ~06:15 IST: account A — overnight run 31 Dec → 1 Jan (cap 50% weekly, strict; the lead asleep); framework 0.6.0 live, 32 versions staged
- Did: decision #175 (CI is the merge evidence); tooling#18/#19/#20 merged and synced. Went live on the lead's approval: framework 0.6.0, create-strutvane 0.5.8, auth 0.5.8, form-builder/workflows/translations 0.1.0, charts 0.2.0, dashboards 0.3.0, design-vivid 0.5.1 and about 20 add-on patches. Staged: framework 0.6.1, three designs, 28 add-ons that accept framework 0.6. Merged in the hub: the R6 nightly (hub#128/#129), the readiness evidence (hub#126) and the plan re-estimate (hub#123). Proposed: ADR-0025 (hub#124). Filed six issues.
- Commits / branches (pushed? yes): every PR in STATE's top entry; hub `docs/state-0101` (this PR).
- Verified: `npm view` versions and gitHeads, the release-run logs ("has been staged"), PR and issue states with `gh`. | Agent-reported only: the readiness scores and the agents' local test numbers.
- Lessons: (1) never merge into a release-enabled repo while it has a merged but unreleased version (create-strutvane#53 and the design-vivid #25 mismerge slipped, and both were fixed); (2) auto mode blocks templated review comments across our own PRs: write each review for its own diff; (3) check hard-coded `VERSION` constants in version PRs.
- Left half-done: auth#63 (CI running), the ui version PR (needs a minor-or-0.6.0 decision), pdf#19, and GitHub Releases for design-vivid 0.5.1, pdf 0.1.2 and webhooks 0.1.2.
- Next session should start with: §1; the lead approves the 32 staged versions, then `npm view` and GitHub Releases; framework#176 (0.7.0) after 0.6.1 is live; the hold-rule PRs in STATE; the lead's decision list in STATE.

### 2026-12-28 ~23:10 IST: account A — save before the lead slept; run continues to a strict 70% weekly stop
- **Did:**
  - five releases live, each with a GitHub Release: auth 0.5.7, comments, backup, agent-tools, api-explorer 0.1.0
  - merged: framework #67, #73; tooling #15, #16; settings#7; the agent-tools and Strata version PRs
  - the lead delegated pending decisions: framework 0.6.0 = #76 + #81; six RFC PRs accepted (#156–#162)
  - ten new add-ons started (RFC-0032 to RFC-0041)
- **Verified by re-running:** `npm view` gitHead for every release above; tooling#16 gate 3× (171). | **Agent-reported:** every in-flight branch's gate numbers.
- **Lessons:**
  1. A closed lid sleeps the laptop even with keep-awake. Watchers must treat an empty `gh` answer as "retry", never as "head moved".
  2. A release-run canceller must check that the version is already on npm, not only that it is unchanged; a never-published version (files' 403) is still a real release.
  3. Unfixed gaps never go into public issues: auto mode caught one. Use the private findings file.
- **Next session should start with:**
  - §1, then the STATE top entry
  - the lead approves the staged versions
  - framework 0.5.9 → 0.6.0 train
  - merge the remaining RFC PRs
  - review and accept the ten new add-on RFCs and their package PRs

### 2026-12-29 ~04:15 IST: account A — overnight run to the lead's 70% weekly cap; nine add-on RFCs accepted on delegation; first add-on 0.1.0s staging
- Did: accepted RFC-0032/0033/0034/0035/0037/0038/0039/0040/0041 (decisions #163–#171; the lead delegated pending decisions on 28 Dec); all ten new add-ons built (pdf, media-library, feature-flags, webhooks, mail-templates, resource-views, notification-channels, translations, form-builder, workflows); media-library merged and versioned; oauth-server 0.1.0 staged; framework #90/#91 PRs (#100, #105) held for 0.6.0; tooling#17 sync targets.
- Verified by re-running: the coordinator gates listed in STATE (3× each). | Agent-reported: every package's own gate numbers, the RFC reviews, the follow-up work in progress.
- Lessons: (1) accepted add-on RFCs always came back with 10–14 package follow-ups — gate AFTER acceptance, not before, or the gate is wasted; (2) an independent security review found real issues in a package its builder had already self-reviewed (mail-templates): keep independent reviews for packages that render user content; (3) a stopped gate script left its lane lock behind — `dep-gate.sh` now traps EXIT; (4) don't paste unreleased-package findings in public text even when the package isn't published.
- Next session should start with: §1; the lead approves the staged versions (STATE top list); then finish the RFC follow-ups on each add-on branch (each NEXT.md), coordinator re-gate, `first-release` for each (translations/form-builder/workflows need the lead's npm trusted publisher first); framework 0.5.9 → 0.6.0.

### 2026-12-30 ~03:30 IST: account A — overnight run 29–30 Dec to the 04:00 hard stop; framework 0.5.9 and eleven add-on 0.1.0 releases live; acceptance from npm; big PR queue for the lead
- Did: framework 0.5.9 live (+ Release); oauth-server, tags, privacy, activity-log, media-library, notification-channels, pdf, webhooks, settings, feature-flags, mail-templates 0.1.0 and design-strata 0.5.0 live (the lead approved on 29 Dec); form-builder and workflows 0.1.0 version PRs merged (staging needs the lead's trusted publishers); framework 0.6.0 integration PR #115 built; 0.6.1 fixes and six 0.7 (RFC-0042) PRs opened; fresh-app acceptance from npm (core + add-ons) with every defect filed as an issue; A-01 MySQL fix chain; add-on 0.1.1 version PRs; macOS CI research (tooling#18, hub#114); RFC-0045 web pages + spike 22 (hub#115), RFC-0043/0044 (hub#112); decisions #173 (merged, hub#110) and #174 (hub#108, open); Dependabot triage of 99 PRs.
- Commits / branches (pushed? yes): every PR in STATE's top entry is pushed and open; hub `docs/state-1230` (this PR).
- Verified by re-running: auth#48 1,639 ×3 and ui#24 1,270 ×3 (coordinator); npm versions, Releases and PR states (STATE §6, 30 Dec). | Agent-reported only: every other gate number from 29/30 Dec (see lesson 1), the acceptance results, the macOS data.
- Lessons: (1) never share one gate script path between agents: bash reads a running script as it goes, so overwriting it corrupts gates already running. Each agent uses its own private script, with the body wrapped in `{ }` (read whole before it runs), and writes an owner file into the lock. (2) Stale lane locks: check that the lock's holder is still alive before waiting on it. (3) `changeset version` does not bump hard-coded `VERSION` constants (backup#14 had to be fixed by hand): check for them before gating a version PR. (4) macOS runner queues of 2+ hours again; tooling#18 is the proposed fix.
- Left half-done: the PR queue in STATE's top entry (the workflows 0.1.0 release run still waits for a macOS runner); Strata default waits for the lead's look at the screenshots; the acceptance apps under `C:/personal_projects/strutvane-acceptance-1229` are kept running on purpose.
- Next session should start with: §1; the lead's npm approvals and trusted publishers (form-builder, workflows, translations); then STATE's merge order: framework#115 (0.6.0) → 0.6.1 (#146, #149, #152, #156) → 0.7; auth#48 → #49; skeleton#28 → create-strutvane#43 → #44; add-on 0.1.1 version PRs; the lead's decisions on tooling#18 + rulesets, the Dependabot rules, RFC-0043/0044/0045.

### 2026-12-23 ~03:30 IST: account A — overnight run to the lead's 04:00 deadline; framework 0.5.8 + redis 0.2.2 live; many PRs waiting on macOS runners
- Did: architecture docs (hub#69); fixes found by the doc writers (search#9, redis#18, observability#13); docs#27 CodeQL (hub#72 + docs#34); Strata polish pass (design-strata#1); ui#19, charts#11, dashboards#15, tooling#12, design-crisp#18; eight add-ons moved to framework 0.5.8; framework#67, auth#41, hub#73 + docs#35; Releases v0.5.8 (framework) and v0.2.2 (redis).
- Verified by re-running: every gate listed as "coordinator" in STATE (top entry). | Agent-reported: the add-on gates, auth#41, framework#67 run 1, the docs notes.
- Lessons: (1) GitHub macOS runners were unavailable for hours ("capacity constraints"): a protected `main` can't merge, and release runs are skipped. Re-run with `gh run rerun --failed`, and check that the re-run really started (`attempt` goes up); my first loops "re-ran" during gh timeouts and did nothing. (2) identity-check fails on gh keyring/TLS timeouts: retry after 40 s, never push on a failing run. (3) Ten parallel agents overload the laptop: local gates time out and Docker answers 500. Keep at most two heavy gates at once.
- Next session should start with: §1; re-run the cancelled macOS jobs, then merge ui#19, charts#11, dashboards#15, tooling#12, design-crisp#18 (each stages a release except tooling/crisp) and the search/observability release runs; the mysql2 advisory fix PRs (framework, auth) before framework#67; the lead's look at Strata; quiet-machine gates for auth#41, framework#67, hub#73/docs#35.

### 2026-12-20 ~23:30 IST: account A — run to the lead's 60% weekly cap; the 15 Dec acceptance fixes are live (framework 0.5.7, auth 0.5.5, create-strutvane 0.5.5)
- Did (15–20 Dec; no HANDOFF entry was written for 15 Dec, STATE's 15 Dec update covers it):
  - released, each checked with `npm view` gitHead = merge and a GitHub Release: framework 0.5.5 / 0.5.6 / 0.5.7 (framework#54, #57, #58), auth 0.5.3 / 0.5.4 / 0.5.5 (auth#31, #33, #37), create-strutvane 0.5.3 / 0.5.4 / 0.5.5 (#22, #23, #24), dashboards 0.2.1 (#12), charts 0.1.2 (#8);
  - merged skeleton#16, #18, #19 (6e60400), #21 (6ce501a); docs hub#63 + strutvane-docs#23, hub#65 + strutvane-docs#24;
  - RFC-0027 drafted and revised (hub#64); filed framework #55, #56, #59–#62, auth #29, #32, #35, #36, #38, create-strutvane #25, #26, strutvane-docs #25, skeleton #20.
- Commits / branches (pushed? yes, except as noted): every merge above is on its `main`; framework `fix/0.5.8-cli-errors` 11a5599 and auth `fix/0.5.6-mysql-retry` 16c590b pushed; create-strutvane `fix/e2e-stack-cleanup` was local only at the time of writing; strutvane-docs `fix/sync-keeps-repo-files` has no commits yet; hub `docs/state-1220` (this PR).
- Verified by re-running (coordinator): framework 0.5.7 7,335 passed / 39 skipped (3 clean of 4 runs; one load-related 503); auth 0.5.4 1,289 ×3 + integration 125; auth 0.5.5 1,357 ×3 + integration 162; create-strutvane 0.5.5 789 ×3 (Docker e2e included); skeleton#21 183 ×3 + integration 21; docs verify 181/181. | Agent-reported only: gate numbers of framework 0.5.5/0.5.6, auth 0.5.3, create-strutvane 0.5.3/0.5.4, dashboards 0.2.1, charts 0.1.2; anything on the in-flight branches.
- Left half-done: framework 0.5.8 (#59, #60, #62), auth 0.5.6 (#38), the strutvane-docs#25 and create-strutvane#26 fixes (see each branch's NEXT.md, where one exists).
- Next session should start with: §1; push create-strutvane `fix/e2e-stack-cleanup` if still local; then STATE §4 (0.5.8 → auth 0.5.6 → installer/docs follow-ups); the lead's RFC-0027 (hub#64) and RFC-0025/0026 (hub#60).

### 2026-12-14 ~15:30 IST: account A — stopped by the lead; installer 0.5.1 live, 0.5.2 staged, multi-project WIP
- Did: create-strutvane 0.5.1 live + Release; the lead's real run exposed stale-volume / lockfile / trusted-step bugs → 0.5.2 built, proven, merged, staged; my-app repaired; disk cleanup; create-strutvane#20 filed and started (WIP).
- Lessons: (1) test apps must reuse names and run side by side — unique-name, one-at-a-time runs hid the lead's failures; (2) charts groupBy accepts only date / enum / relation columns — check docs before giving the lead code.
- Next session should start with: §1; the lead approves 0.5.2 → `npm view` + Release; then create-strutvane#20 from the WIP branches (STATE top).

### 2026-12-14 ~14:00 IST: account A — day run to the lead's 70% cap; nine releases live, installer 0.5.1 proven and staging
- Did: the lead approved framework 0.5.3/0.5.4, auth 0.5.1/0.5.2, log-viewer, charts, inspector, social-login, search (Releases done); skeleton#15 merged; installer 0.5.1 proven in three real apps and merged; skeleton#16 open; framework#53 filed.
- Verified by re-running: every merged gate 3x (framework 0.5.4: 2 full runs + the cancel-timing file 3x alone, run 3 failed under load; installer: 2 full runs + e2e alone). | Agent-reported only: acceptance results, skeleton#16 numbers.
- Lessons: (1) TruffleHog flags a fake `user:pass@` URL even in a test: put it in its own constant with `// trufflehog:ignore` (the formatter moves a trailing marker), and rebuild the PR as one commit. (2) identity-check can fail on a GitHub API timeout: re-run it, never push on a failing run. (3) cancel-timing and installer e2e tests fail when Docker apps run alongside: re-run them alone before judging.
- Next session should start with: §1; the lead approves create-strutvane 0.5.1 → `npm view` + Release v0.5.1; then STATE "Still open", skeleton#16 → installer 0.5.2.

### 2026-12-14 ~00:30 IST: account A — overnight fix run after the lead's Docker bug; four releases staged
- Did: framework 0.5.2 + launcher 0.2.1 live (Docker Desktop bind mounts look root-owned; plugin commands never loaded). Two acceptance runs (no-Docker, Docker) found 2 blockers and ~35 more defects; four fix agents; coordinator gates 3x; staged framework 0.5.3, auth 0.5.1, log-viewer 0.1.1, charts 0.1.1 (ids in STATE). create-strutvane#18 held until proven in a real Docker + MySQL app. Skeleton follow-up agent started.
- Verified by re-running: every staged package's gate 3x (numbers in STATE); auth integration on real PostgreSQL/MySQL/MariaDB. | Agent-reported only: acceptance findings; installer gate 624; skeleton work.
- Lessons: (1) a POSIX-only test is skipped by the Windows gate: read the CI repeat job before trusting "3x green" (it found a real `schedule:work` signal race). (2) Never assert that random ids lack a short string ("bcc"); assert the header/structure. (3) Docker Desktop on Windows shows bind mounts as uid 0: any ownership check must allow it inside the container.
- Next session should start with: §1; the lead approves the four staged releases → `npm view` + GitHub Releases; finish the skeleton PR → re-vendor into create-strutvane#18 → fresh Docker + MySQL app end to end on the published builds → merge/stage installer 0.5.1; then the "Still open" list in STATE.

### 2026-12-13 ~03:30 IST: account A — checkpoint of the 12–13 Dec run (cap 56% weekly, deadline Sun 23:59; at 26%)
- **Did:** see STATE.md top entry: 0.1.1 ×3 + inspector 0.1.2 merged; RFCs accepted; framework `release/0.5.0` assembled with two security reviews; ui screens; 6 add-ons upgraded; tooling, docs.
- **Interruption:** a 5-hour usage limit at ~03:00. All agents were stopped and resumed after the reset with their context. Uncommitted work in `_work/fw-cancel2`, `_work/agent-tools-01` and `_work/settings-01` was kept on disk.
- **Lessons:**
  1. Agents must commit and push in steps so a usage pause loses nothing.
  2. Timing tests (abort/cancel) fail when two framework gates run at once: verify them alone.
  3. `npm pack` needs the build first (`npx tsdown`).
- **Next:** see STATE.md. Framework 0.5.0 last fixes → coordinator 3x → stage. Then ui / inspector / dashboards 0.2 on 0.5.0. The lead's npm setup for the 6 add-ons.

### 2026-12-13 ~17:30 IST: account A — stopped by the lead; framework 0.5.1 live, create-strutvane 0.5.0 staged
- Did: framework 0.5.1 approved and live (+ Release); skeleton and installer moved to core 0.5 (skeleton#14, create-strutvane#17 merged); npm support ticket for files filled in by me and submitted by the lead.
- Commits / branches (pushed? yes): skeleton main 96006e8; create-strutvane main 59e2f5c; hub `docs/state-1213d` (this PR). All worktrees clean and pushed.
- Verified by re-running: skeleton 3x 115, installer 3x 603. | Agent-reported only: the agent's catalogue rebuild details.
- Left half-done: create-strutvane 0.5.0 approval; files (npm); backup 0.1 PR; installer catalogue decisions (STATE).
- Next session should start with: §1; check create-strutvane 0.5.0 is live → GitHub Release v0.5.0; files after npm replies; backup PR.

### 2026-12-13 ~14:50 IST: account A — checkpoint at 54% weekly (the lead then raised the cap to 60%); 0.5 train live, framework 0.5.1 staged, files blocked by npm 403
- Did: released (the lead approved) auth/ui/design-crisp/design-vivid 0.5.0, inspector/dashboards 0.2.0, five add-ons 0.1.0 (search, charts, import-export, log-viewer, queue-dashboard), four add-on patches; GitHub Releases for all; framework 0.5.1 merged and staged; backup 0.1 built and reviewed.
- Commits / branches (pushed? yes): every merge above on `main`; framework main eefe4b2; backup `feat/backup-0.1` 221303e; hub `docs/state-1213c` (this PR).
- Verified by re-running: every gate in STATE (3x each). | Agent-reported only: backup Docker suite 3/3; the agents' review findings.
- Lessons: (1) a test that asserts message text must be run before pushing a message change (I pushed one red, fixed it next commit); (2) the framework gate fails under load (EPERM rename, worker crash 0xC0000005, timeouts): run it alone; (3) the new add-on release steps after npm Trusted Publisher setup worked for five packages; files gets 403 from npm for reasons not visible to us.
- Left half-done: files 0.1.0 (npm side); backup PR; skeleton + create-strutvane 0.5.
- Next session should start with: §1; check framework 0.5.1 is live (then GitHub Release v0.5.1); skeleton + create-strutvane 0.5; files once npm allows it.

### 2026-12-21 ~03:45 IST: account A — stopped by the lead ("please stop everything") at 57% weekly
- Did: auth 0.5.6 released (the lead approved; Release v0.5.6); framework 0.5.8 merged (framework#66, replaces #63 so the secrets scan reads one clean commit); create-strutvane#27 merged (test-only); **Strata** started (decision #156, first recorded as #150): repo created, spec/plan/RFC-0028/ADR-0024 on draft hub#67, package on design-strata#1 (gate 3× 220, CI 10/10, held for the lead's visual look).
- Commits / branches (pushed? yes): framework main d4cbe72; auth main 077a441; create-strutvane main 60b08dc; design-strata `feat/strata-0.1` c6991bc; hub `design/strata` 600a37d, `docs/state-1221` (this PR).
- Verified by re-running: every gate above 3× (numbers in STATE §6). | Agent-reported only: the Strata spec deviations (its NEXT.md).
- Incident: earlier on 20 Dec the framework 0.5.8 agent committed and pushed once after identity-check failed, because it chained with `;`. Author was the personal email and gh was `vishwajitvm`, so no wrong identity was used. Agents were told again: `&&` only.
- Left half-done: framework 0.5.8 release run was still running at the stop (no staging id yet).
- Next session should start with: §1; framework 0.5.8 staging id → the lead approves → Release; show the lead Strata in a real browser; then framework#65.

### 2026-12-28 ~12:30 IST: account A — mid-run save (run extended by the lead to 29 Dec 04:00 / 68% weekly; weekly ~32%)
- Did: the lead approved ui 0.5.2 and create-strutvane 0.5.6/0.5.7 (live). Accepted RFC-0030, the RFC-0007 amendment, RFC-0029, RFC-0031 and the seven add-on RFCs (decisions #150–#155; #151 = CI evidence for framework merges). Resolved all 11 conflicted PRs (5 code PRs merged or merging; 6 RFC PRs mergeable, waiting for the lead). Merged the auth 0.5.7 version (auth kits + `auth:recover`), framework #69/#72/#75/#68, nine add-on feature PRs, 16 dev-only Dependabot groups, the ui 0.5.2 docs and the add-on guides (hub#85).
- Commits / branches (pushed? yes): every merge above is on `main` of its repo; version PRs open for design-strata, api-explorer, comments, privacy, tags, backup, oauth-server, agent-tools; this hub update on `docs/state-1228`.
- Verified by re-running: every gate number in STATE (each ×3 by the coordinator); docs 192 and 204 tests ×3. | Agent-reported only: the `fix/docs-accuracy` PRs, RFC-0029 work in progress.
- Left half-done: framework 0.5.9 (#67, #73, #74 then the version PR; #74's secrets-scan job is red on example credentials in tests); settings 0.1.0 (table-clash refusal first); activity-log 0.1.0 (macOS); files (npm 403, trusted publisher re-created, re-run in progress).
- Next session should start with: §1, then read the ship logs in the coordinator's scratchpad (or `gh pr view` each version PR) for staging ids; finish framework 0.5.9; settings and activity-log 0.1.0; merge the 0.1.1 text fixes after the 0.1.0 releases are live.

### 2026-12-09 ~05:20 IST: account A — stopped by the lead; dashboards + observability 0.1.0 live
- Did:
  - the lead approved dashboards and observability 0.1.0: both live, with GitHub Releases v0.1.0 at the npm gitHeads;
  - merged inspector#7 (test fix), so its release run will stage inspector 0.1.0.
- Next session should start with: §1; check the inspector release run and `npm stage list`; the lead approves; then GitHub Release v0.1.0. Then the tooling fix (refuse 0.0.0), `sync.mjs` for the three new repos, and the aggregates gate after RFC-0014.

### 2026-12-09 ~04:40 IST: account A — add-ons merged and versioned, release runs queued; final save (the lead: work till 05:00; weekly 96%)
- **Did:**
  - after the lead's npm trusted-publisher setup, merged inspector#2, dashboards#2 and observability#2 (which replaces #1);
  - set `RELEASE_ENABLED`, then merged the 0.1.0 version PRs inspector#6 and dashboards#4; observability#6 waits for CI;
  - merged tooling#8; RFC-0015 is draft hub#40; decision #144 recorded;
  - an agent built query aggregates on framework `feat/query-aggregates` 9b78a69.
- **Verified by re-running:** gates on each version commit (223 / 188 / 129), tooling 149. | **Agent-reported only:** the aggregates test counts.
- **Lessons:**
  1. With `RELEASE_ENABLED=true`, merging a never-versioned add-on would stage `0.0.0`. Always merge the feature, then set the variable, then the version PR (and fix the script in tooling).
  2. `jq` is not installed here: use `gh --jq` in monitors.
  3. Separate clones in `packages/<name>` may lack `node_modules`: run `npm ci` before the gate.
- **Left half-done:**
  - dashboards 0.1.0 staged (the lead approves);
  - observability release run in progress at 04:44;
  - inspector#7 (a test-only fix for a property-test coincidence) in CI; merge it to stage inspector 0.1.0;
  - aggregates: no full gate, server-side cancel not done (see its NEXT.md).
- **Next session should start with:** §1, then:
  - merge inspector#7; check the release runs, `npm stage list` and the lead's approvals, then GitHub Releases;
  - the tooling fix for `0.0.0`;
  - `sync.mjs` for the new repos;
  - the aggregates full gate after the lead accepts RFC-0014.

### 2026-12-09 ~01:25 IST: account A — final save of the overnight run at 95% weekly (saved early, before the 99% cap)
- Did:
  - observability 0.1: built by an agent, security-reviewed, every finding fixed, coordinator gate 3x (129 passed); opened observability#1, held for the lead;
  - filed framework#43 (tracing seams);
  - reviewed and revised RFC-0014 (hub#35);
  - deleted the heartbeat and hard-stop crons.
- Commits / branches (pushed? yes):
  - observability `feat/observability-0.1` 53727ac;
  - hub `docs/state-1209` (this PR).
  - Every worktree was clean and pushed at the stop.
- Verified by re-running: observability gate 3x. | Agent-reported only: nothing new.
- Left half-done: nothing in code. Still to do for observability: port RFC.md to the hub as RFC-0015, a tooling manifest target, a soak test.
- After the save: the lead approved framework 0.4.2 (live, Release v0.4.2 at 3d50dd1).
- Next session should start with: §1; then the lead's reviews (inspector#2, dashboards#2, observability#1, hub#34, hub#35, hub#22) and npm setup for the three new add-ons.

### 2026-12-09 ~01:00 IST: account A — overnight run (the lead asleep from ~22:00): auth 0.4.1 + npx 0.2.0 live, framework 0.4.2 merged, inspector + dashboards 0.1 built; checkpoint at 93% weekly
- Did: auth lazy passkey loading (auth#20, live 0.4.1 + Release); npx 0.2.0 live + Release; framework boot deps lazy (framework#39 merged 3d50dd1, 0.4.2 staging); inspector 0.1 (inspector#2) and dashboards 0.1 (dashboards#2) built by agents, security-reviewed, all findings fixed, coordinator gate 3x; RFC-0012/0013 (hub#34), RFC-0014 (hub#35, agent-written); tooling#7 merged (sync targets); framework issues #40–#42 filed.
- Commits / branches (pushed? yes): auth main ade4d89; framework main 3d50dd1; tooling main 2a5fbda; inspector `feat/inspector-0.1` f28f80f; dashboards `feat/dashboards-0.1` 00ed9f9; hub `rfc/inspector-dashboards`, `rfc/query-aggregates`, `docs/state-1208e` (this PR).
- Verified by re-running: auth gate 3x (1,102 each); framework gate 3x with real DBs (6,114 each); inspector 3x (223); dashboards 3x (188); tooling 3x (149). | Agent-reported only: RFC-0014 content; boot timings.
- Lessons: (1) GitHub macOS runners were short tonight ("not acquired by Runner of type hosted"): a cancelled job with 0 steps is not a failure; re-run it, sometimes 2–3 times, and the protected `main` waits for it. (2) Two new-package security reviews found real high findings in both; run the security-reviewer on every new package before its PR. (3) Unfixed findings stay in the private file; PR text describes the fix neutrally only after it is fixed.
- Left half-done: none of the code is half-done; waiting on the lead (approve framework 0.4.2 once staged; review inspector#2, dashboards#2, hub#34, hub#35, hub#22; npm setup for the new add-ons).
- Next session should start with: §1; if framework 0.4.2 is live → GitHub Release v0.4.2 from the CHANGELOG; then the inspector/dashboards UI decision, H-02 after RFC-0011, framework#40–#42 after their RFCs.

### 2026-12-08 ~12:30 IST: account A — framework 0.4.1 reviewed, gated and staged; stopped at 84% weekly (cap 88%)
- Did: folded H-06 into the 0.4.1 branch; independent review posted on framework#36; an agent fixed every finding (8 commits, each with a test); RFC-0003 amended (hub#28); coordinator gate 3x with real servers; versioned 0.4.1; CI 9/9; merged; staged `80130139-6d70-4a74-a688-0bd3f227c0f8`. Issues #35 and #37 opened.
- Commits / branches (pushed? yes): framework main d48abb5; hub main (hub#28, this PR).
- Verified by re-running: framework gate 3x (6,100 passed each). | Agent-reported only: none new.
- Left half-done: create-strutvane `fix/0.4.1-installer` 053bb91; framework `feat/manifest-belongs-to-many` 312883f (needs RFC-0011 accepted).
- Next session should start with: §1; if the lead approved 0.4.1, check npm and create GitHub Release v0.4.1 from the CHANGELOG; then the installer 0.4.1 (one gate at a time).

### 2026-12-07 ~20:20 IST: account A — redis 0.2.0 released; 0.4.1/H-02/H-06/installer WIP; stopped at 80% weekly (cap 85%)
- Did: redis#8 reviewed (posted on GitHub), integration 158/158 + gate 3x, versioned 0.2.0, merged, staged, the lead approved, Release v0.2.0. skeleton#10 and hub#24 merged. RFC-0011 architecture review posted on hub#22; draft revised. 11 GitHub issues for the acceptance defects (the lead wants reviews and issues on GitHub, real work only).
- Commits / branches (pushed? yes): framework `fix/0.4.1-acceptance` d1d779d, `feat/manifest-belongs-to-many` 7dd194a, `fix/queue-max-time` 038105a; create-strutvane `fix/0.4.1-installer` 053bb91; hub `rfc/manifest-belongs-to-many` 4fdef8d.
- Verified by re-running: redis gate 3x + integration; skeleton gate 3x. | Agent-reported only: fw-041 pre-review gate 6,073 passed.
- Lessons: (1) four framework-size gates at once overload this laptop (a queue-signal test ran 94 min; 17 timeouts) — run at most two heavy gates at once; (2) identity-check fails intermittently (gh API timeout): re-run it, never push on a failing run; (3) agents waiting on gates still burn weekly usage (~4%/30 min with four).
- Left half-done: the four WIP branches above (each NEXT.md has a STOP note); none has a PR yet except the RFC (hub#22).
- Next session should start with: §1, then review + gate (max two at once) + PR + merge for framework 0.4.1 (fold in H-06), stage; installer 0.4.1 after; H-02 after the lead accepts RFC-0011.

### 2026-12-06 ~21:45 IST: account A — stopped by the lead; the whole 0.4 core train is live; 0.4.1 fixes WIP
- **Did:**
  - create-strutvane 0.4.0 released (the lead approved) with its GitHub Release;
  - an acceptance run from npm on 0.4: 0 blockers, H-01..H-08;
  - started 0.4.1 (H-01 + lows) and H-02 (manifest + ui) with two agents, stopped on the lead's "stop now".
- **Commits / branches (pushed: yes):**
  - framework `fix/0.4.1-acceptance` 122bcd8 (WIP);
  - framework `feat/manifest-belongs-to-many` a4fda68 (WIP);
  - hub `rfc/manifest-belongs-to-many` (draft hub#22, RFC-0011).
- **Verified by re-running:** nothing new after the 19:30 entry. **Agent-reported only:** the acceptance numbers; anything on the two WIP branches.
- **Left half-done:**
  - H-04, H-08, the include 422 hint, the changeset and the gate on `fix/0.4.1-acceptance`;
  - H-02 tests/changeset/gate, and the whole ui part.
  - Details in each branch's NEXT.md.
- **Next session should start with:** §1, then:
  1. review and finish `fix/0.4.1-acceptance`, gate 3×, PR, release 0.4.1;
  2. the lead reviews RFC-0011 (hub#22), then finish H-02 in framework + ui.
  Also open: redis (Docker), catalogue rebuild, add-on npm setup, RFC-0010.

### 2026-12-06 ~19:30 IST: account A — the 0.4 core train is released; add-ons accept framework 0.3/0.4
- **Released (the lead approved), each with a GitHub Release:**
  - framework 0.4.0 (RFC-0009 relations);
  - ui, auth, design-crisp, design-vivid and create-strutvane 0.4.0 (skeleton#9 vendored);
  - social-login 0.3.0, health 0.2.0;
  - earlier today: framework 0.3.3/0.3.4.
- **Verified by re-running:**
  - the coordinator gate 3× for every package above (numbers in STATE);
  - the skeleton integration suite 113/113 against the npm-published framework and auth 0.4.0.
  - Framework#18 was merged on CI's real-server evidence by the lead's decision: local Docker Desktop hung (npipe timeout, VM healthy), and nobody restarted it, because other containers run there.
- **Lessons:**
  1. A 0.x minor bump must also move the framework's own `strutvane.compat`; the compat test caught it.
  2. The skeleton's integration suite only runs with `STRUT_FRAMEWORK_TARBALL` / `STRUT_AUTH_TARBALL`. Point them at `npm pack @strutvane/framework@<v>` of the published version before merging, because CI skips it.
  3. redis/health with `.changeset/pre.json` in exit mode version to x.y.0 of their own line (health 0.2.0), not the framework's number.
- **Held / next:**
  - redis#8: integration tests need a real Redis server;
  - the 0.4 acceptance run from npm (agent; report `packages/_work/_acceptance/ACCEPTANCE-2026-12-06-0.4.md`);
  - the installer catalogue rebuild;
  - a docs/17 row for redis's cache driver;
  - the six add-on releases (the lead's npm setup);
  - RFC-0010;
  - restarting Docker (the lead's OK).

### 2026-12-06 ~08:00 IST: account A — 0.3.x patch train released (framework 0.3.2, auth/ui/installer 0.3.1); framework 0.3.3 staged
- Did: merged framework#21, auth#16/#17, ui#10/#11, skeleton#8, create-strutvane#9 (re-vendored at skeleton 4fd8990), framework#22/#23/#24 via release PR #25, framework#26; the lead approved the four 0.3.x releases; GitHub Releases created; docs 0.3.x line merged (hub#19, docs#14).
- Verified by re-running: framework 0.3.3 gate 3× (5,933 passed) + CI; npm `latest` for all four. | Agent-reported only: the per-branch gate counts of #22/#23/#24 and the docs gate.
- Found: a changeset-only merge into a release-enabled `main` stages nothing (needs `changeset version`); a random Message-ID can contain a test's email string (fixed, #26). One medium internal-tables item: fixed in 0.3.3 (details in the private findings file only).
- Next session should start with: the lead approves framework 0.3.3 (`7f872724-ef1f-4a64-9e2f-cc1c8f1f805a`) → GitHub Release v0.3.3; then RFC-0009/G-01, remaining acceptance items, docs review, 0.4 add-on releases.

### 2026-12-05 evening: account A — 0.3 train released; acceptance from npm; 0.3.x fixes in progress
- Did: the lead approved the 0.3 train: framework 0.3.0 (framework#14) then 0.3.1 (framework#17), auth 0.3.0 (auth#13, includes auth#12 `/api`), ui 0.3.0 (ui#8), design-crisp 0.3.0 (#7), design-vivid 0.3.0 (#8), create-strutvane 0.3.0 (#8, skeleton re-vendored from skeleton `main` efc35f3 after skeleton#6 and #7). Hub#15 merged (road to 1.0, decisions #139–#142). RFC-0009 relations drafted (hub#16); framework#18 (relations, CI green) held for the lead's RFC acceptance. 0.3 acceptance run from npm (`packages/_work/_acceptance/ACCEPTANCE-2026-12-05-0.3.md`, local): no blockers, CRUD suite 35 pass / 4 fail, new non-blocking defects G-01…G-12, 8 items from 0.2 still open.
- Commits / branches (pushed? yes): this hub update on `docs/state-1205` (PR, not merged). Fix branches (agent-run, in progress): framework `fix/0.3.2-acceptance`; `fix/0.3.x-acceptance` in auth, ui, skeleton, create-strutvane.
- Verified by re-running: `npm view … dist-tags.latest` for every package above; each npm `gitHead` = the PR merge commit; GitHub Releases at those commits (`gh api`), except **framework 0.3.0, which has no `v0.3.0` tag or Release**; PR states and CI with `gh pr view`. | Agent-reported only: the acceptance results; everything on the fix branches.
- Waiting on the lead: npm trusted publisher + `RELEASE_ENABLED` for queue-dashboard (#1, CI green), files#5, search#1, charts#2, import-export#2, log-viewer#4; RFC-0009 acceptance; removing the stale `next` tags on ui, design-crisp, design-vivid (2FA).
- Usage: weekly ~35% at this point; the lead's cap for this run is 50%.
- Next session should start with: §1, then verify the fix branches (gate 3×) → PRs → framework 0.3.2 first, then auth/ui/create-strutvane 0.3.x (re-vendor the merged skeleton) → the lead approves → re-run the acceptance from npm. Create the framework `v0.3.0` tag + GitHub Release at 36da329.

### 2026-12-02 ~midday IST: account A (coordinator session caac6857) — stopped by the lead for office work
- Live: framework 0.2.0-next.6, social-login 0.2.0 (first plain-0.x). 0.2 verified end to end from npm.
- Ready, not merged: files#5, search#1, charts#2, import-export#2, log-viewer#4 — after the lead's npm trusted publishers (+ `RELEASE_ENABLED` on 4 repos).
- VAPT fixes WIP, untested: framework `fix/vapt-hardening` 361b243; auth/skeleton `fix/vapt-config-auth` 5840673/a00fed8 (merge session 4d9b0ca2's `fix/api-prefix-laravel` PRs first). Installer part not started.
- Next: lead's npm setup → merge add-ons → approve; finish VAPT fixes; widen add-on framework ranges after 0.3.0; plain 0.x in the remaining repos; hub #10.

### 2026-12-02 ~15:25 IST: account A (coordinator session 4d9b0ca2) — stopped at the lead's 13% weekly cap
- Did: the "unusual setup" audit (memory `strutvane-unusual-setup-audit`); decisions #137 plain 0.x and #138 `/api` like Laravel (+ better-than-Laravel RFC); framework 0.3.0 prepared on PR #14 (main merged, macOS + flaky test fixes, pre exit → 0.3.0); `/api` switch PRs skeleton#6, auth#12, ui#8, create-strutvane#7 (not merged).
- Verified by re-running: skeleton `fix/api-prefix-laravel` gate 3x (82 passed). | Agent-reported: framework 0.3.0 gate runs (2 green, 1 incomplete), auth 1,056, ui 651, installer 582 (+ a load-killed Docker e2e re-run green).
- Coordination: the other coordinator session (fork 2) owns plain 0.x in the other repos, add-on releases, hub #10 practices, acceptance items, VAPT fixes (incl. VAPT-H1 in skeleton/auth/installer, built on the `/api` branches) and the docs site.
- Next: framework PR #14 gate 3x → CI → merge → lead approves 0.3.0; merge skeleton#6, re-vendor installer#7 from it; version + merge auth#12, ui#8, installer#7 (plain 0.x); update docs-site `/api/v1` mentions (list in skeleton#5) and the hub blueprint docs (00, 05–08, 13, 17, RFC 0001/0004) via blueprint-sync.

### 2026-12-01 ~19:40 IST: account A — end-to-end from npm; acceptance blockers fixed and released; saved at ~94% weekly
- Released (lead approved): framework 0.2.0-next.5, auth 0.2.0-next.5, ui 0.2.0-next.3, create-strutvane 0.2.0-next.6. Staged: framework 0.2.0-next.6 (approve first next session if not done).
- Found by a real `npm create strutvane@latest` run + an acceptance agent: generated API not served, admin manifest empty, UI sent wrong value types/nulls, SQLite referenced-table rebuild, no admin-password command, printed `@next`/nonexistent commands, generated models with `fillable: []`, relation errors hidden at boot. All fixed via issues + PRs (framework#11–15, auth#10–11, ui#6–7, create-strutvane#5–6).
- Lessons: (1) GitHub macOS runners are often not assigned when many repos run CI — a cancelled job with no runner and 0 steps is not a failure; re-run it. (2) The secrets scan reads every commit of a PR: open PRs from a single-commit branch (`git commit-tree <tree> -p origin/main`) when older commits hold unmarked example credentials. (3) A force-push/history rewrite is refused by auto mode; use a new branch instead.
- Next session: approve framework next.6 → re-run the e2e app from npm; 0.3.0-next.0 (PR #14: merge main, version, CI); add-on releases; remaining acceptance items (`ACCEPTANCE-2026-12-01.md`); resume VAPT; skeleton `install:*` comments → `node strut add`; npx launcher `next`→`latest`; hub doc 18 §5.2 CSRF text.

### 2026-11-30 ~20:45 IST: account A — stopped by the lead ("stop now, push everything"); 0.2 core train fully live
- Live today: framework 0.2.0-next.4, auth 0.2.0-next.3 → next.4, ui 0.2.0-next.2, **create-strutvane 0.2.0-next.5** (the v2 installer; `npm create strutvane` no longer gets the placeholder). Skeleton v2 on `main`. Stale `next` tags removed (lead).
- Pushed: framework `release/0.3` f3a080c (WIP, untested). Security branches (charts, import-export, search, files, log-viewer, social-login, health, redis, tooling release-hygiene) backed up privately by `backup-private.mjs`.
- Stopped: the 0.3 integration agent (mid-gate) and the demo run (mid-`npm install`); their containers/processes were removed. No agents, crons or test containers left.
- Next session: §1, then (1) demo acceptance from `npm create strutvane@latest demo -- --db sqlite --no-docker --yes` (+ start, sign in, UI), (2) finish `release/0.3` (NEXT.md there), (3) add-on releases, (4) a local secrets pre-check so fake test credentials are marked before the first commit.

### 2026-11-30 ~19:45 IST: account A — 0.2 core train released; installer staged (cap 85% weekly; at 77%)
- Released (lead approved): framework 0.2.0-next.4, auth 0.2.0-next.3 + next.4, ui 0.2.0-next.2. Staged: create-strutvane 0.2.0-next.5. Skeleton v2 on `main`. All through PRs (now mandatory: "Protect main" ruleset in 53 repos).
- Verified by re-running: framework 4,354 (+ CI 3x all OS), auth 1,007 / 1,016 x3, ui 583 x3, skeleton 82 x3 + end-to-end 12/12, installer 576 x3, tooling 148 x3.
- Lessons: (1) fake credentials in tests trip TruffleHog: mark them `// trufflehog:ignore` on the same line BEFORE the first commit, because the scan reads every commit of a PR (auth#8 had to be replaced by #9); (2) let GitHub CI (macOS) pass on the PR before merging a release branch (framework#8's release run failed on macOS).
- Next: the lead approves create-strutvane next.5 → run the demo acceptance from `npm create strutvane@latest`; then 0.3 (merge queues/mail/scheduler/cache into a release branch, gate, RFCs 0007/0008 + cache RFC), add-on releases, the 5 stale `next` tags (lead).

### 2026-11-30 ~13:30 IST: account A — personal identity back; all work committed and pushed (cap: 80% weekly)
- Did: identity-check exit 0 (global email personal, gh `vishwajitvm`); committed the 18 folders of uncommitted work by repo, signed off; pushed 11 public branches; `backup-private.mjs` pushed 9 security branches + findings + memory + demo to the private repo. Heads: STATE.md top line.
- Verified by re-running: identity-check, the pushes. | Agent-reported only: every test number on the new branches.
- Next: coordinator 3× gates → framework merges → installer release → auth/ui/skeleton → demo re-run (plan §0.3).

### 2026-11-29 ~12:30 IST: account A — stopped at ~59% weekly (development only, NOTHING committed; preparing a laptop move)
- **Built today** (uncommitted, *agent-reported*):
  - framework notifications (in `_work/fw-mail`, 3,556 ×1);
  - framework cache (`_work/fw-cache`, run 1 green);
  - new package `packages/queue-dashboard` (built, security-reviewed, 3× not done).
- **All worktrees moved** from `C:/personal_projects/strutvane-work` into `packages/_work/`. Memory, the private repo and the demo are copied into `packages/_carry/`.
- **READ `packages/_carry/MOVE-README.md` FIRST on the new laptop:** the full map of uncommitted work and the restore steps.

### 2026-11-27 ~17:30 IST: account A — stopped by the lead at 43% weekly (development-only, NOTHING committed)
- **More uncommitted work since 13:05** (*agent-reported* numbers; full map in the Claude memory `strutvane-resume-point`):
  - queues (all 14 review findings) 3,492 ×3;
  - mail (new local branch v2/mail) 3,411 ×3;
  - scheduler (new local branch v2/scheduler) 3,501 ×3;
  - log-viewer 289 ×3;
  - import-export 215 ×3;
  - search 273–292 ×3;
  - files 298 ×3 + 23 integration;
  - charts 130 ×3;
  - social-login: fixes done and its gate 3× green; stopped while writing NEXT.md.
- **Locations:** `C:\personal_projects\strutvane-work\{fw-queues,fw-mail,fw-scheduler,logs,files,social-login}` and `packages\{import-export,search,charts}`.
- **Next session (personal identity):**
  1. identity-check;
  2. commit everything by path;
  3. push (security branches to the private repo);
  4. re-verify 3×;
  5. merge the framework branches;
  6. releases;
  7. hub RFCs (mail RFC-0007, RFC-0006 amendments, the scheduler lock-store decision).

### 2026-11-27 ~13:05 IST: account A — development-only day, stopped at 29% weekly (the lead's cap: 30%)
- **The office git identity was active**, so by the lead's instruction NOTHING was committed, pushed or staged today. All work is UNCOMMITTED in durable worktrees under `C:\personal_projects\strutvane-work\` (fw-runtime, fw-crud, fw-env, fw-queues, auth-sec2, ui, installer) and in `packages\skeleton` (fix/tenant-role-scopes). Exact list: Claude memory `strutvane-resume-point`, 2026-11-27 entry.
- **Lost:** the scratchpad (temp folder) was wiped, along with the 25 Nov uncommitted work (fw-runtime NEXT.md, 1 fw-crud file, auth item-2 draft). Lesson: never leave uncommitted work in the scratchpad.
- **Done today** (all *agent-reported*):
  - framework app-runtime gate 3,796 ×3;
  - data-crud 3,286 ×3 (seeder errors, more 400s);
  - #132 framework 3,713 ×3 (DB TLS, `DB_MIGRATION_*`, runtime-role check);
  - auth round 2 (items 2–5) 962 ×3 + 70 integration;
  - ui (impersonation, verify-email POST, password re-prompt, forgot/reset screens) 583 ×3;
  - skeleton (`storage/app/private`, #132 keys) 76 ×3;
  - installer (own-server check + exact SQL, no fake commands, #132 keys) 569 pass, docker e2e blocked by the registry;
  - queues resumed (see fw-queues NEXT.md).
- **The 25 Nov hub STATE/HANDOFF/plan edits are still uncommitted** in the hub working tree.
- **Next session (personal identity):**
  1. identity-check;
  2. commit everything above by path;
  3. push (auth stays local; back it up privately);
  4. re-verify gates 3×;
  5. merge the framework branches onto main;
  6. installer release;
  7. demo acceptance re-run.

### 2026-11-25 ~20:55 IST: account A — stopped at 14% weekly usage (the lead's cap: 15%)
- **Released (the lead approved):** auth 0.2.0-next.2, redis 0.2.0-next.1, health 0.2.0-next.1. **Coordinator-verified 3×:** auth 883, redis 80 + 154, health 190. The health release needed two CI fixes: a secrets-scan marker, then a formatter fix. Once a commit went out before its gate (my chain didn't stop on a red gate); the release CI caught it, and the fix followed. Lesson: gate first, then commit; stop the chain on failure.
- **Decision #136** copyright: Vishwajit Mall + TRADEMARKS.md. On `chore/copyright-holder` in 19 repos, on main in 8, in the hub.
- **Installer** `release/0.2.0-next.3` (pushed, not merged): 1 of 3 green; the red runs are e2e timeouts from machine load. The laptop also went into Modern Standby 16:39–18:46; keep-awake is now requested.
- **Skeleton and installer role maps** (`fix/tenant-role-scopes`) pushed. Hub doc 07 updated.
- **Agents stopped mid-work:** framework `v2/app-runtime`, framework `v2/data-crud`, auth `fix/hardening-2` (local). See each branch's NEXT.md.
- **Next session should start with:** §1, then:
  1. the installer 3× on a quiet machine → merge `release/0.2.0-next.3` → the lead approves;
  2. the demo blockers (both framework branches) → acceptance re-run;
  3. auth `fix/hardening-2` → auth next.3;
  4. the lead's npm-release environments → tooling sync;
  5. the stale `next` tags;
  6. #132; the ecosystem CI test.

### 2026-11-21 ~20:25 IST: account A — stopped at 89% weekly usage (the lead: build until 90%)
- **Live:** framework 0.2.0-next.2 (approved by the lead).
- **Did (all local, on purpose — unreleased security fixes):**
  - auth `fix/hardening-2026-11-20` **da3c6f5**: the two high items are fixed. Features default to off; tenant `owner` is kept separate from platform roles. 883 + 64 tests *(agent-reported)*.
  - tooling `feat/release-hygiene` **ecdd069**: build and stage are separate jobs, release only from `main`, and the 409 check fails closed. 212 tests, **3× verified**.
  - health / redis: hardening in progress (see each branch's NEXT.md).
- **Network:** all three agents stalled once on a network drop and were resumed. The auth WIP was saved first (b97d901).
- **Next session should start with:** §1, then:
  1. re-run auth da3c6f5 3× (my run was stopped at the limit) → `changeset version` → merge to auth main → stage auth 0.2.0-next.2 (the lead approves);
  2. the skeleton and installer role maps give tenant roles `scope: 'tenant'`;
  3. finish health and redis → patch releases;
  4. the lead creates the `npm-release` environments and re-binds the trusted publishers → merge tooling → sync → watch one release (redis first);
  5. the installer gate → release;
  6. the demo blockers.
  Queues stay paused. Weekly usage resets 25 Nov.

### 2026-11-20 ~07:30 IST: account A — stopped by the project lead ("stop working now, we'll work tomorrow")
- **Released today (live as `latest`):** `@strutvane/redis`, `strutvane` (npx), `@strutvane/health`, `@strutvane/social-login` (0.2.0-next.0). **Staged, waiting for approval:** framework 0.2.0-next.2.
- **Decisions:** #132 (every `.env` key, several databases at once), #133 (changelogs, versioning, GitHub Releases), #134 (security review for every package). Hub script `scripts/npm-latest-check.mjs` checks every package's `latest`.
- **Security:** 5 reviews over 17 packages; no critical. The fixes are on LOCAL-ONLY `fix/hardening-2026-11-20` branches and tooling `feat/release-hygiene` (see STATE §2a), which is why `state-check` flags them. The details are only in the private findings file.
- **Demo:** the acceptance run (`C:\personal_projects\strutvane-demo\ACCEPTANCE.md`) found 10 blockers; fix branches are pushed (STATE §2a).
- **Verified by re-running:**
  - framework `v2/gaps` 3,221 tests, 3×;
  - redis 56 + 127, 3×;
  - npx 116, 3×;
  - health 149.
  Every other number is agent-reported.
- **Incident:** GitHub's API timed out for a while, so identity-check failed. One hub commit (601fb77, decision #134) was pushed anyway, because a piped command hid the failure. The author was the personal email and the stored credential was `vishwajitvm`, so no wrong identity was used. Lesson: check the identity-check EXIT CODE; never pipe it.
- **Next session should start with:** §1. Then:
  1. the auth security fixes → auth 0.2.0-next.2;
  2. health and redis fixes;
  3. the tooling release split;
  4. the installer gate 3× → release;
  5. the demo blockers;
  6. #132.
  Queues stay paused until the lead says so. Pace by weekly usage: 79% at the stop, resets 25 Nov.

### 2026-11-19 ~23:35 IST: account A — stopped for the night (the lead asked to stop by 12:00)
- **Released today (live on npm, now the `latest` default):** `@strutvane/auth`, `@strutvane/design-crisp` and `@strutvane/design-vivid` at 0.2.0-next.1, joining framework and ui. The lead moved `latest` for all five by hand.
- **Decision #131:** pre-1.0 releases go to `latest`. tooling 14c0922 stages `next` versions as `latest` and never moves it backwards; it's synced into framework, ui, auth, both designs, npx, create-strutvane and social-login.
- **Merged but not released:**
  - **create-strutvane 0.2.0-next.2** (main cc34ddb): Linux, Windows and the security checks are green. **macOS CI fails:**
    1. generated apps hit fsevents under strict-allow-scripts;
    2. 2 path tests (`/var` vs `/private/var`).
    FIRST TASK next time.
  - **social-login** (main 1306a62): needs a trusted publisher plus `RELEASE_ENABLED`.
- **Verified by re-running:**
  - auth: 864 + 64 tests, 3×;
  - designs: 106 / 233 tests, 3×;
  - installer: 524 tests, 3× on Windows;
  - tooling: 148 tests, 3×.
- **Next:**
  1. installer macOS fixes → release;
  2. framework gaps (`v2/gaps`);
  3. search verification;
  4. health, redis, import-export, files, charts;
  5. log-viewer after framework logging;
  6. the npx macOS fix.
  Weekly usage was about 65%, so stay paced.

### 2026-11-18 ~17:20 UTC: account A — stopped by the project lead ("stop everything")
- **Did:**
  - **released `@strutvane/framework` 0.2.0-next.1 and `@strutvane/ui` 0.2.0-next.1 to npm** (approved by the lead; CI green on all platforms);
  - installer v2 merged (0.2.0-next.1; its GitHub CI fix on `fix/ci-linux`);
  - social-login verified and synced;
  - search done (agent-reported);
  - tooling has 6 new targets.
- **All pushed.** No agents, no worktrees, no scheduled resume.
- **Note:** the old v1 `create-strutvane@0.1.0-next.0` was published to `next` by a batch approval; the v2 installer release replaces it.
- **Next session:** see STATE §2a, top rows first:
  1. installer CI fix → stage;
  2. auth → stage;
  3. designs → stage;
  4. trusted publishers + `RELEASE_ENABLED` for the new packages (the lead clicks on npmjs.com);
  5. framework gaps.

### 2026-11-18 ~14:10 UTC: account A — agents stopped at 71% (5-hour window), all pushed
- **Did:**
  - after the lead fixed the git email, pushed the pending status update (1fcbfcd);
  - resumed 8 package agents; 3 stalled under machine load (files, charts, health) and were WIP-committed;
  - the others were stopped and committed at the usage limit;
  - verifying framework `fix/release-0.2` myself: run 1 is 3,121 passed.
- **All branches are pushed:** heads in STATE §2a.
- **Next:**
  1. Finish the framework verification (runs 2–3, R1/R5), then merge to `main`, push and stage the npm release.
  2. Resume the package agents a few at a time; overload stalls them.
  3. Framework extension points that the package agents keep hitting (STATE §2a).

### 2026-11-18 ~11:35 UTC: account A — stopped by the project lead ("stop things")
- **Did:**
  - after the 16:00 IST reset ran 9 agents: framework blockers, the installer, and 7 new packages (social-login, files, charts, health, redis, search, import-export);
  - framework `fix/release-0.2` reached 3 green gate runs (3,121 tests, agent-reported).
- **All pushed:** heads are in STATE §2a. No agents, no worktrees, no auto-resume.
- **Next session should start with:**
  1. Framework `fix/release-0.2`: R1/R5 checks and my own 3× gate, then merge to `main` and push. The release stages 0.2.0-next.0 and the lead approves it on npmjs.com.
  2. The installer gate.
  3. Resume the 7 package agents from their NEXT.md files.
  4. Max 2–3 heavy gates at once.
  5. Watch the weekly limit (37% used).

### 2026-11-18 ~10:12 UTC: account A — stopped at 84% before the 16:00 IST reset
- **Did:**
  - framework `fix/release-0.2` 2492d9f: 4 of 5 blockers fixed (compat, database connection, exports, timeout); resources.json is WIP; the gate hasn't run;
  - installer `v2/installer` 62bbf28: renders from the skeleton, the 7 bugs fixed in code; tests still to update;
  - log-viewer `v2/log-viewer` 8d85229 done;
  - catalogue `feat/catalogue` d15a218 and docs `docs/framework-0.2` 51f7120 done, waiting on decisions or a port to the hub;
  - tooling d91e087 and npx 10aa9b1 verified and merged;
  - ui verified (499 tests).
- **All pushed.** No agents and no worktrees left.
- **Next session:**
  - 16:07 IST auto-resume: resume framework + installer, start 7 new packages (social-login, files, charts, health, redis, search, import-export), keep ≥10 in development;
  - verify framework `fix/release-0.2` 3×, then merge it to `main` and push, which stages the npm release;
  - the npx CI fails on macOS: fix it;
  - framework gaps from the docs agent (STATE §4);
  - storage gaps: `config/filesystems.ts` not read, no public disk / `storage:link`.

### 2026-11-18 ~10:00 UTC: account A — checkpoint before the 16:00 IST reset (agents still running)
- **Did:**
  - resumed at 08:20 UTC;
  - verified ui `v2/behaviour` c375f7b 3× (499 tests, against a framework 0.2 tarball);
  - verified and merged tooling `main` d91e087 (144/144) and npx `main` 10aa9b1 (107 passed);
  - the framework release blockers are partly fixed on `fix/release-0.2` 2ec0b7a (compat, sandbox timeout);
  - started the installer→skeleton switch, the log-viewer, the catalogue and docs agents;
  - stopped agent-tools (the project lead: release-critical work first).
- **Commits / branches:** all pushed. Agents in flight: STATE §2a.
- **Next session should start with:** STATE §2a.
  - Resume any stopped agent: its id is in memory `strutvane-resume-point`, or start a fresh one from the branch's NEXT.md.
  - When framework `fix/release-0.2` is done and verified 3×, merge it to `main` and push; the release then stages 0.2.0-next.0.

### 2026-11-18 ~04:10 UTC: account A — stopped by the project lead ("stop now")
- **Did:**
  - after the weekly reset ran 7 agents: framework CI fix, framework logging, auth codes, ui codes + RFC-0003, skeleton, npx guard, docs;
  - created 43 planned repos (2026-11-17) and renamed strutvane-logs to strutvane-log-viewer;
  - fixed the framework TruffleHog failure (6dfc239).
- **Commits / branches (all pushed):**
  - framework: `fix/ci-cross-platform` bf2fa91, `v2/logging` f3e28b8;
  - auth `v2/native-engine` 9e4bf38;
  - ui `v2/behaviour` c375f7b;
  - skeleton `v2/skeleton` 7a8be7e;
  - npx `main` 1e58faf;
  - docs `docs/framework-0.2` 2c9b4a1;
  - hub RFC-0003 faa5a14.
  No worktrees are left.
- **Verified by re-running:** npx guard 3× (107 passed). ui a9e8751: 1 of 3 runs failed on a flaky test, which is now fixed, so ui needs a re-run. The rest is agent-reported.
- **Left half-done:** see `STATE.md` §2 and §4 and each branch's `NEXT.md`.
- **Next session should start with:** `STATE.md` §4 step 1. These framework release blockers came from the skeleton's integration test:
  - `strutvane.compat` still `^0.1`;
  - no database connection in the v2 Application.
  Then the CI fix merge, which stages the npm release. Run at most 2–3 heavy test gates at once.

### 2026-11-17: account A — paused for the weekly usage limit (85%)
- Did: read `STATE.md`, ran state-check and identity-check (both OK); read both framework branches' `NEXT.md` and the private findings; started two agents (data-layer security fixes, app-core finish) in scratchpad worktrees, then stopped them within minutes when the weekly limit reached 85%. Neither had changed anything; the worktrees were released.
- Commits / branches (pushed? yes): this hub commit only; framework branches unchanged (`v2/data-layer` f9e505a, `v2/app-core` ef3ab03).
- Verified by re-running: state-check, identity-check. | Agent-reported only: nothing new.
- Left half-done: nothing new; the plan is unchanged (see the 2026-11-16 entry below and each branch's `NEXT.md`).
- Next session should start with: after 2026-11-18 00:00 UTC (weekly reset), §1, then re-launch the same two jobs: (1) data-layer: fix the 2 critical + 2 high findings (private file) with whole-class tests, stabilise the gate under load, re-run the security review; (2) app-core: NEXT.md items in order (tsc fixture, command tests, lowercase codes, exports/facades, serve wiring, deterministic serve-lifecycle test, changeset, gate 3×). Check usage (`get_usage`) every ~15 minutes and stop at ~85% of the 5-hour OR weekly limit.

### 2026-11-17: account A — commit identities corrected on the hub
- Did: two hub commits made with the wrong (work) identity, and a README contributor-badge commit, were rewritten on `main` at the project lead's request. All five commits since `ade92da` now carry only the personal identity (author, committer and `Signed-off-by`), with unchanged content, messages and dates; the badge commit was dropped. `main`'s force-push protection was lifted for that single push and restored.
- Commit id changes: 376e5d2→19871a4, 301c480→0cd873f, e6170dd→f80f25b, 418c2f3→713b5c9, 833fa40→25349c9; ea9744f dropped. Local clones made before this must reset to `origin/main`.
- Verified: content identical to the pre-badge tree; no commit in the hub history carries the work identity; identity-check OK.
- Next session should start with: §1 as usual.

### 2026-11-16 evening: account A (the original coordinator) — paused for the hand-over
- **Did:**
  - stopped all agents;
  - framework `v2/data-layer` (f9e505a) and `v2/app-core` (ef3ab03) were committed with `NEXT.md` and pushed;
  - `STATE.md`, the plan dashboard and the PDF updated and pushed (hub 0cd873f);
  - wrote this file. Its commit was made on 2026-11-17 while the office GitHub account was active, so it was **not pushed** then; the next session should push it with the personal account.
- **Verified:** `state-check` OK at the pause.
- **Agent-reported only:**
  - data-layer gate: 2,205 passed, 1 green run;
  - auth v2: 819 + 63;
  - installer v2: 473.
- **Left half-done:** both framework branches; see each one's `NEXT.md` and `STATE.md` §2a.
  - **data-layer:** 2 critical + 2 high security findings (private file). Fix these first.
  - **app-core:** 1 `tsc` error in a test fixture; command tests missing; the full gate has never run.
- **Next session should start with:**
  1. §1 of this file.
  2. Fix the data-layer review findings, each with a whole-class regression test, then re-run the security review.
  3. Finish app-core.
  4. Merge both, resolving the `make:migration` conflict, and run the gate 3×.
  5. Once npm has unlocked (from 2026-11-17 08:35 UTC), and only with the project lead present for 2FA: stage the framework release, then the 0.2 core train (`release/0.2/patches/README.md`).
  6. Answer the 6 open decisions in `STATE.md` §3, or ask the project lead.
