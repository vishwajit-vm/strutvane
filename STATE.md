# STATE.md: the single source of truth for "where are we right now"

> **Rules for this file** (project lead, 2026-11-16):
> - Read it first at the start of every session and after any context summary. Trust it over memory.
> - Every number here was **verified by the coordinator** (re-run, not taken from an agent's report). An unverified claim is marked *(agent-reported)*.
> - Update it in the same commit as every verification, merge, decision or plan change. Add the date.
> - **Run `node scripts/state-check.mjs` at the start of every session and before reporting status.** It fails if any repo has uncommitted or unpushed work, or if this file names a commit that doesn't exist.
> - Details live elsewhere and are linked, not copied: decisions in `spikes/CONSISTENCY-2026-11-15.md`, the plan in `docs/21-delivery-plan.md`, rules in `docs/19-production-readiness.md`, each branch's `NEXT.md`.

_Last updated: 2027-01-02 ~16:10 IST — **framework 0.8 train, 2 Jan** (the lead: cap 60% weekly, strict; weekly 46% at this save). Versions checked with `npm view <pkg>@<v> gitHead` and `gh release view`; PRs with `gh pr view`._
- **Live on npm (the lead approved), each with a GitHub Release:**
  - **framework 0.8.0** (265504c: RFC-0046 resource API extras, related data, RFC-0048 storage parity).
  - 31 packages that accept framework 0.8: auth 0.5.11, ui 0.6.3, activity-log 0.1.5, agent-tools 0.1.3, api-explorer 0.1.6, backup 0.1.4, charts 0.3.1, comments 0.1.4, dashboards 0.3.5, feature-flags 0.1.4, form-builder 0.1.3, health 0.2.4, import-export 0.2.1, inspector 0.2.5, log-viewer 0.1.4, mail-templates 0.1.4, media-library 0.1.6, notification-channels 0.1.5 (category `integrations`), oauth-server 0.1.4, observability 0.1.6, pdf 0.1.5, privacy 0.2.1, queue-dashboard 0.1.4, redis 0.2.5, search 0.2.3, settings 0.1.4, social-login 0.3.5, tags 0.1.4, translations 0.1.3, webhooks 0.1.5, workflows 0.1.4 (0.1.0–0.1.3 deprecated by the lead: their manifests broke the catalogue build).
  - Designs: design-strata 0.5.4, design-crisp 0.5.3, design-vivid 0.6.1. All three accept 0.8 and fix the ui 0.6 switcher/user-menu popups (design-strata#31).
  - **create-strutvane 0.6.0** (6c9d9d9): new apps start on framework 0.8, with **Strata as the default design**. Checked by the coordinator from npm: `npm create strutvane@latest smoke-app -- --db sqlite --no-docker --yes` installed framework 0.8.0, auth 0.5.11, ui 0.6.3 and design-strata 0.5.4; `/up` answered 200; the app's tests passed 4/4.
- **Merged:**
  - strutvane-skeleton#42: a CHANGELOG rebuilt from history, plus Changesets.
  - strutvane-skeleton#45: skeleton 0.4.0 on framework 0.8.
  - strutvane-tooling#24: the CI changeset check (`check-changeset.mjs`), synced to 38 repos. storage#27 and resource-views#7 are held until their first releases.
  - hub#140: the package catalogue tool is now on main (it replaces #107, #118, #59).
  - hub#141: the catalogue lists 35 packages for framework 0.8.
  - create-strutvane#64 and #65.
- **Hospital test app** (`C:\personal_projects\strutvane-hms`, local): on framework 0.8 with every package at `latest`, running at localhost:3000. Results are in `UPGRADE-0.8.md` *(agent-reported)*. Issues filed: design-strata#31 (fixed), framework#210 (no per-tenant scheduled work, so prunes do nothing under RLS), ui#60, tooling#25.
- **Still open:**
  - storage 0.1.0 (npm 403, support ticket #5246631; the trusted publisher's pending validation expires 3 Jan 19:08 IST);
  - resource-views first release (the lead's trusted publisher);
  - the lead's decisions: RFC-0047 GraphQL (hub#134), ADR-0025 (hub#124), UX RFC outlines R1–R5, auth#72;
  - the catalogue source still names `files`/`strutvane-files` for storage.

_Previous update: 2027-01-01 ~12:50 IST — **day run 1 Jan** (the lead: cap 50% weekly, strict; "keep working, don't sit idle"; weekly ~28% at this save). Versions checked with `npm view <pkg>@<v> gitHead` (= the merge commit) and `gh release view`; PRs with `gh pr view`._
- **Live on npm since the 06:15 update (the lead approved), each with a GitHub Release:** every one of the 32 versions staged at 06:15 (framework 0.6.1, the three designs, the 28 add-on patches); auth 0.5.9; ui 0.6.0; pdf 0.1.3; then ~11:00 IST api-explorer 0.1.4, dashboards 0.3.2, media-library 0.1.4, design-strata 0.5.2, import-export 0.1.2, and ~12:30 IST **framework 0.6.2** (2a86dc1: #178 `dev --port`, #179 planned commands, #180 factory sequences, #182 belongsTo any key, #183 signed links for private disks). `rel-check.sh` found no live version without a Release (framework v0.6.2 created after it ran).
- **Author credit and trademark (the lead's request, 1 Jan):** `chore/author-credit` merged in every non-archived repo: LICENSE holder "Vishwajit Mall", package.json `author` (name, email, GitHub URL), a README "Author" section, `TRADEMARKS.md` (Strutvane™ as an unregistered mark, never ®), docs-site footer, tooling/new-package templates. Generated-app templates untouched on purpose (skeleton#38, create-strutvane#58 touch only the repo's own README/TRADEMARKS/package.json).
- **Demo app `my-app-strata-32ee67`:** the lead saw it "not working": the `app` container only runs `sleep infinity`, and the server runs only while `npm run dev` runs (stopped at the 31 Dec stop). Filed skeleton#39 (Docker Desktop shows a running app with a dead port). The lead then asked to clean it: `node strut services:destroy --yes` removed its containers, volumes and network (files kept).
- **Now (the lead, 1 Jan):** a massive **hospital management system** test app in Docker (100 branches you can switch between, 30–40 doctors and 100 patients a day per branch, departments, wards/beds, many user types, very complex relationships), built from npm with every released package, to check each package does what it was built for. Plan and results: `C:\personal_projects\strutvane-hms\PLAN.md` and `REPORT.md` (local, not committed). In parallel: framework 0.7.0 prep (#176 plus reworked #167 and #150) and the `^0.7` widening of the add-ons.
- **Still waiting on the lead:** ADR-0025 (hub#124); auth#56; framework#136/#137; the external auditor; tooling#21; stale `next` dist-tags (2FA); files npm 403 (support ticket).

_Previous update: 2027-01-01 ~06:15 IST — **overnight run 31 Dec → 1 Jan.** The lead: cap 50% weekly, strict ("stop immediately at 50%"); work on many packages in parallel; asleep from ~04:30 IST; approves staged versions in the morning. npm versions, staging and PR states below were checked at ~06:15 IST with `npm view`, the release-run logs and `gh pr view`. Agent numbers are *(agent-reported)*._
- **Process:** decision #175 (the lead, 31 Dec): GitHub CI is the merge evidence in every repo; no more local 3× gates (hub#122). strutvane-tooling#18 (macOS off PRs, one required check `ci passed`, macOS in nightly and release), #19 (fewer Dependabot PRs) and #20 (release.yml `issues: write`; #18 had broken every release run at startup) are merged and synced.
- **Live since the last update** (the lead approved; version + gitHead checked):
  - 31 Dec evening: auth 0.5.8; backup, activity-log, privacy, pdf, settings, oauth-server, feature-flags, mail-templates, notification-channels, webhooks, api-explorer 0.1.1.
  - First releases: form-builder, workflows, translations 0.1.0. files still gets 403 from npm on the stage request, with the same setup as pdf (npm support ticket; evidence in `packages/_work/files-npm-403-evidence.md`).
  - 1 Jan ~03:15 IST: **framework 0.6.0** (f4aee15), create-strutvane 0.5.8 (61647bd), charts 0.2.0, dashboards 0.3.0, search 0.2.0, inspector 0.2.2, activity-log 0.1.2, api-explorer 0.1.2, media-library 0.1.2, comments 0.1.1, queue-dashboard 0.1.1. ~03:45 IST: design-vivid 0.5.1, pdf 0.1.2, webhooks 0.1.2.
  - GitHub Releases exist for all of these except the ~03:45 batch (design-vivid v0.5.1, pdf v0.1.2, webhooks v0.1.2): create them.
- **Staged, waiting for the lead's approval: 32 versions** (each release run's log says "has been staged"):
  - **framework 0.6.1** (c9494c8; integration PR #175, patch fixes only);
  - design-vivid 0.5.2 (#36 fix), design-crisp 0.5.1, design-strata 0.5.1;
  - 28 add-on patches that accept framework 0.6: activity-log 0.1.3, agent-tools 0.1.1, api-explorer 0.1.3, backup 0.1.2, charts 0.2.1, comments 0.1.2, dashboards 0.3.1, feature-flags 0.1.2, form-builder 0.1.1, health 0.2.2, import-export 0.1.1, inspector 0.2.3, log-viewer 0.1.2, mail-templates 0.1.2, media-library 0.1.3, notification-channels 0.1.2, oauth-server 0.1.2, observability 0.1.4, privacy 0.1.2, queue-dashboard 0.1.2, redis 0.2.3, search 0.2.1, settings 0.1.2, social-login 0.3.3, tags 0.1.2, translations 0.1.1, webhooks 0.1.3, workflows 0.1.1.
- **Not staged yet:**
  - auth 0.5.9: auth#63 (accept framework 0.6) is open. Its CI against 0.6.0 found two framework MySQL keys missing from `DATABASE_ENV_KEYS`, and mysql2 3.27 needs TLS for MySQL 8.4. Both are fixed on the branch (b675b1d); CI is running.
  - ui: ui#38 (accept framework 0.6) is merged, but there is no version PR yet. Two changesets wait on `main`, and `board-calendar-screens` is a **minor**. Decide whether this is ui 0.6.0 (ui#36 is the 0.6.0 draft).
  - pdf: pdf#19 (accept framework 0.6) is open. pdf 0.1.2 is live now, so it can merge and get a version.
- **Open PRs held, and why:**
  - framework 0.7.0 #176 (#157 #171 #121 #122 #120 #123 #147) waits for 0.6.1 to go live. Left out: #167 (duplicates 0.6.0's tenancy reader, needs rework) and #150 W1 (CI red; its security review findings are in the private file).
  - framework 0.6.2 fixes, after 0.6.1 is live (or folded into 0.7.0): #178 (`dev --port`), #179 (planned commands), #180 (factory sequences), #182 (belongsTo with any key name), #183 (signed links for private disks, under security review). #181 is a draft (trashed rows; needs an RFC note).
  - The lockstep 0.6 core train drafts auth#62, ui#36, create-strutvane#56 and skeleton#36 ship together with the installer later.
  - auth#56 (team read wildcard on global tables) is held for the lead. framework#170 is its framework half.
  - Hold rule (each waits for its staged version to go live): import-export#20, api-explorer#23, dashboards#33, media-library#26, design-strata#24, design-vivid#34. create-strutvane#55 (readiness notes) can merge now.
- **Hub:**
  - The R6 ecosystem nightly is merged (hub#128, hub#129). Manual run 53052454438 was green on six entries: sqlite, sqlite-node26, postgres, postgres-teams, mysql, mariadb. The first scheduled run (01:17 UTC) has not been checked yet.
  - ADR-0025 (LTS and release lines) is proposed and open for the lead (hub#124).
  - Merged: the R1–R9 evidence summary (hub#126; best core package 4/9 *(agent-reported)*), RFC-0027 Amendment 2 (decision #176, hub#127), the RFC-0042 0.7 scope note (hub#108), and the support-window text fix (hub#125, strutvane-docs#46).
  - Plan re-estimate merged (hub#123): ~1,410 agent-hours, ~40% done. At ~40% of the weekly allowance a week: core 1.0 with LTS ~23 Mar 2027, everything ~28 May 2027 (±30%; the audit is not booked).
- **Issues filed:** tooling#21 (macOS × Node 26 never runs), strutvane-docs#47 (no 0.6.x docs line), skeleton#37 (CI skips coverage and integration), create-strutvane#57 (MariaDB own-server gets `DB_CONNECTION=mysql`), framework#170 (global tables in ResourceDescription), framework#177 (flaky MariaDB seeding and redact timing tests).
- **For the lead:**
  1. Approve the 32 staged versions (0.7.0 waits on framework 0.6.1).
  2. ADR-0025 (hub#124).
  3. auth#56.
  4. framework#136 (debug-only include reason, RFC-0003 amendment) and #137 (trashed list key, RFC note, 0.7 minor).
  5. Book the external auditor.
  6. tooling#21 (where macOS × Node 26 runs).
  7. The stale `next` dist-tags on ui, crisp and vivid (2FA).
- **Lessons:**
  1. Never merge into a release-enabled repo while it has a merged but unreleased version. Two slips were caught and fixed: create-strutvane#53 (folded into 0.5.8 by #54) and the design-vivid #25 mismerge (carried by #33).
  2. Auto mode blocks templated review comments posted across many of our own PRs. Post only reviews written for each diff.
  3. Check hard-coded `VERSION` constants in every version PR (backup#21 again).

_Previous update: 2026-12-31 ~20:30 IST — **bottleneck fixes** (the lead: "first fix the bottleneck"; cap 30% weekly). Details: `docs/research/2026-12-31-delivery-bottlenecks.md`._
- macOS no longer runs on PRs (strutvane-tooling#18, merged 3948447) and Dependabot opens fewer PRs (tooling#19, merged 0a77e95); both synced to every library and app repo (`chore/sync-ci-1231`, `chore/sync-dependabot-1231`), except auth, form-builder and workflows, held until their merged versions are live. framework#161 also carries ws 8.23.4 (new high ws advisories failed the audit gate).
- **Decision #175 (the lead, 31 Dec): GitHub CI is the merge evidence in every repo** (extends #151); no more local 3× gates.
- Released notes for the lead's approvals: GitHub Releases tags v0.1.1 and media-library v0.1.1. auth 0.5.8 had not staged (its release run lost the macOS job); re-run 52632893797 attempt 2, waiting for a macOS runner.
- Dependabot: 38 of 41 @types/node major PRs closed (3 in archived repos); open Dependabot PRs 124 → 79.
- **Merged on CI evidence (#175):** backup#14, activity-log#17, privacy#19, mail-templates#17, pdf#13, webhooks#15, feature-flags#13, settings#15, notification-channels#13, oauth-server#13, api-explorer#13 (the 0.1.1 versions), charts#17, dashboards#22, ui#24, design-vivid#24, skeleton#28 (5df9f92; template ui floor ^0.5.2 for Strata), auth#58 (sync).
- **Regression fixed:** tooling#18 made every release run fail at startup (release.yml's ci call lacked `issues: write`); tooling#20 (928427d) fixed it, synced to 36 repos. Release runs for auth 0.5.8 and the eleven 0.1.1 versions started at ~21:40 IST and wait for runners (one macOS job each); staging ids not yet collected.

_Previous update: 2026-12-30 ~03:30 IST — **overnight run 29–30 Dec** (the lead asleep from ~23:00 with "approve things and move forward"; pending decisions delegated on 28 Dec; hard stop 04:00 IST). Every merge, open PR and npm version below was checked by the coordinator with `gh pr view` / `npm view` at ~02:20 IST. **Gate caveat:** several agents' local gates tonight ran one shared gate script that was overwritten mid-run, so every *agent*-run gate result from 29/30 Dec is *(agent-reported)* only; only the coordinator's own gate runs count as verified._
- **Coordinator-verified gates (dep-gate 3x in a row, this run):** skeleton#28 1134eac (194 passed ×3), charts#17 2b59864 (212 ×3), dashboards#22 3152334 (305 ×3), backup#14 d329a95 (239 ×3; the coordinator added d329a95 to bump the hard-coded `VERSION` constant), auth#48 59dd47c (1,639 ×3). Each waits only for its macOS CI job; none merged before the stop.
- **0.1.1 version PRs retargeted to `main` at the stop** (each contains its fix PR, so merging the version PR lands both): backup#14, activity-log#17, privacy#19, tags#15, mail-templates#17, pdf#13, webhooks#15, feature-flags#13, settings#15, media-library#12, notification-channels#13, oauth-server#13, api-explorer#13. privacy#17 and tags#11 (docs-only 0.1.1) were closed as superseded. All but backup#14 still need the coordinator's 3× gate (agent gates only).
- **Stop at 03:10 IST:** every coordinator job and agent stopped, no crons; leaked create-strutvane test stacks (`s13-sweep-*`) removed; the four acceptance apps' containers and volumes kept on purpose for the lead's morning check.
- **Live on npm since the last save (29 Dec, the lead approved; `npm view` version + gitHead checked; GitHub Releases created per the coordinator's notes, `gh release view` re-checked for the third line and framework):**
  - framework **0.5.9** (c9af499, Release v0.5.9)
  - oauth-server, tags, privacy, activity-log, media-library, notification-channels **0.1.0**; design-strata **0.5.0**
  - pdf (e2d95a0), webhooks, settings, feature-flags, mail-templates **0.1.0**
  - Not on npm yet (still `0.0.0-reserved.0`): form-builder, workflows, translations, files, resource-views.
- **Merged tonight:** form-builder **0.1.0** version PR #5 (58d95f6; its release run ended with the `release` job failed; all CI jobs green; cause *unverified*, most likely the missing npm trusted publisher) and workflows **0.1.0** version PR #6 (85b8800; release run waiting for a macOS runner). translations#1 merged; its version PR translations#2 is open. hub#110 RFC-0027 Amendment 1 (598e6db, decision #173). Plus about 30 README npm-link and tooling sync PRs across the add-ons, R1–R9 evidence notes (oauth-server#10, tags#10, privacy#11, activity-log#11), mail-templates#10, docs#44, hub#106.
- **No staging id from tonight is recorded** in the coordinator's notes (`npm stage list` not re-checked: *unverified*). Everything below is open and waits for macOS runners, a coordinator gate, or the lead.
- **Open PR queue, in merge order (all checked open at ~02:20 IST):**
  - **framework 0.6.0:** merge the integration PR framework#115 (6458910; contains #109, #76, #81, #105, #100, #111, #108, #89; compat `^0.6.0`). Merging it stages 0.6.0.
  - **framework 0.6.1, after 0.6.0 is live:** #146 (`--dry-run` never runs a destructive command, A-02), #149 (uuid search on PostgreSQL + `in` list filter, A-03/A-11), #152 (A-12/13/16/17), #156 (outgoing request hardening in `safeFetch`/`HttpClient`). Each then needs a rebase; #146 conflicts with #94.
  - **framework 0.7 (RFC-0042), after 0.6.x:** #121 X1 exports, #122 K1 secret helpers, #147 N1 vetted fetch (rebase after #156), #120 O1, #123 E2 → #150 W1 (stacked on #123; tenancy-critical `update()`/`lockForUpdate()`: needs a security review and the real-server CI engines before merge). A security review of #122/#147 ran tonight; its items were fixed on #122, #147 and #156 (details only in the private findings file).
  - **auth 0.5.8:** auth#48 (59dd47c; coordinator gate 3× green, 1,639 tests each) → merge stages 0.5.8; then auth#49 (team role `*` docs + tests, agent gate only) after 0.5.8 is live.
  - **create-strutvane A-01 (MySQL default app):** skeleton#28 (1134eac) → create-strutvane#43 (55513e1) → retarget and merge create-strutvane#44 (ccf21e6, version 0.5.8), which stages it. Conflicts with create-strutvane#38 in `version.ts`. The own-server MySQL follow-up is tracked as create-strutvane "#41" in the agent notes, but no PR #41 exists (*unverified*: probably an issue).
  - **Strata as the installer default:** create-strutvane#38 (catalogue, eaf3bbb; needs a re-gate on a quiet machine) → skeleton#22 (e3e42d8) → re-vendor create-strutvane#33 (draft, 944eae9) → **the lead approves the look from screenshots** (acceptance criterion 10) → merge #33 → version → hub#117 (docs) and hub#118 (catalogue, on hub#107).
  - **Add-on 0.1.1 version PRs (acceptance fixes):** backup#14 (d329a95; VERSION constant fixed to 0.1.1), activity-log#17 (8a21a46), privacy#19 (95bc608), tags#15 (4f8f8e2), api-explorer#13 (f6d4757), mail-templates#17 (after #16), pdf#13 (after #12); also open: media-library#12 (after #11), notification-channels#13 (after #12), oauth-server#13 (after #12). privacy#17 and tags#11 were closed as superseded.
  - **charts/dashboards:** charts#17 (SQL aggregates, 2b59864) + dashboards#22 (3152334), then their version PRs. **charts#19 HOLD**: permission naming (resource name vs table name) must be reconciled across charts and dashboards first; it also conflicts with #17.
  - design-vivid#24 → #25 (0.5.1); ui#24 (board/calendar screens; coordinator gate 3× green at b48fa58, 1,270 tests each).
  - **After 0.6.0 is live:** skeleton#24 and hub#109 (https `APP_URL` notes, both draft), add-on peer widening and design compat (`packages/_work/fw060-PLAN.md` §4–§5), resource-views first release.
  - **Waiting on the lead's npm trusted publishers:** form-builder, workflows, translations first releases (then `gh run rerun <id> --failed`). files: npm 403 still open.
- **Fresh-app acceptance from npm (29 Dec, agent-run, reports in `packages/_work/_acceptance/`):**
  - core (`ACCEPTANCE-2026-12-29-core.md`): 96 checks, 73 pass / 19 fail / 4 info; 32 defects: 1 blocker (A-01), 7 high, 9 medium, 15 low. Tenancy checks 15/15 held. Issues filed (map `ISSUES-2026-12-29-core.md`).
  - add-ons (`ACCEPTANCE-2026-12-29-addons.md`): 105 checks, 56 pass / 31 fail / 15 notes / 1 partial / 1 skipped / 1 not run. 51 issues + 5 comments filed (map `ISSUES-2026-12-29-addons.md`); framework#151 (shared tenancy helper).
  - **Kept running for the lead's morning look** (excluded from the Docker cleanup), under `C:/personal_projects/strutvane-acceptance-1229`: `my-app` (SQLite), `my-app-pg` (:3000, PostgreSQL in Docker), `my-app-mysql` (:3001, MySQL in Docker), `my-app-addons` (:3009, PostgreSQL in Docker). Sign-in details are in each app's `LOCAL-TEST-ACCESS.md` (local only, never copied anywhere).
- **macOS CI research:** draft tooling#18 (macOS skipped on PRs, required in release runs + a nightly job, one required `ci passed` aggregator) and the research note draft hub#114. Data *(agent-reported)*: ~630 macOS jobs a week, 219 never got a runner, 0 macOS-specific test failures. **Decision for the lead:** merge tooling#18, then change each repo's "Protect main" ruleset (add `ci passed`, remove the three `verify` checks); merging alone changes PR gating.
- **RFCs drafted (left for the lead):** RFC-0045 web pages beside the admin + spike 22 (draft hub#115; framework seams + a new `@strutvane/pages` add-on; Q1–Q12 open). RFC-0043 realtime and RFC-0044 SSO (draft hub#112; security-heavy, SSO needs auth changes and a D12 vs docs/07/12 location question).
- **Decisions:** #173 RFC-0027 Amendment 1 (framework 0.6 surface; merged in hub#110). #174 RFC-0042 add-on seams for framework 0.7, accepted on delegation; recorded on hub#108, which is still open (merge it before the 0.7 PRs). hub#111 (blueprint sync) and hub#116 / hub#107 (catalogue drift) open.
- **Dependabot triage (99 PRs, `packages/_work/dependabot-triage-1229.md`); decisions needed from the lead:**
  1. `@types/node` majors (33 PRs): close them and add an ignore rule for the `@types/node` major to tooling's canonical `dependabot.yml` (packages target Node 24), then sync.
  2. Fontsource 6 majors (design-crisp#22, #24, design-strata#7): HOLD until a real-browser check of font bytes and the look.
  3. fast-check 5 (19 PRs, breaking: `fc.assert` returns a promise): close and migrate per repo on `chore/fast-check-5` follow-ups (`await fc.assert`).
  - Not merged tonight on purpose (release-enabled mains with version PRs in flight). Never merge dev-dependency PRs into form-builder, translations or workflows before their 0.1.0.

_Previous update: 2026-12-29 ~06:10 IST — **overnight run (the lead asleep; strict stop at 70% weekly, stop protocol from 67%; pending decisions delegated by the lead on 28 Dec ~22:00).** Weekly 65% at the stop (started early so the save finishes before 70%). Merges checked with `gh`; gate numbers marked "coordinator" were re-run by the coordinator 3× in a row, everything else is *(agent-reported)*._
- **Staged for the lead's approval (npm 2FA):** oauth-server **0.1.0** `9a90e3e7-73a9-4882-af10-c4a3738b7d8e`. Release runs still in flight (ids captured in the next save): tags 0.1.0, privacy 0.1.0, media-library 0.1.0 (version PR #6), feature-flags 0.1.0, settings 0.1.0, files 0.1.0 (**npm 403 again** on run 52239856507 at 04:33 — needs the lead's npm support reply), activity-log 0.1.0 (already staged earlier, E409 on re-run).
- **Add-on RFCs accepted on the lead's delegation (29 Dec):** RFC-0034 feature-flags #163, RFC-0037 resource-views #164, RFC-0033 media-library #165 (+ as-built note hub#103), RFC-0040 form-builder #166, RFC-0035 webhooks #167, RFC-0038 notification-channels #168, RFC-0039 translations #169, RFC-0041 workflows #170, RFC-0032 pdf #171. RFC-0036 mail-templates (hub#89) waits for review fixes (take #172+).
- **New add-ons (package PR `feat/<name>-0.1` #1 each):**
  - media-library: merged a72cb59 (coordinator gate 3× green at d2757e7, 213 tests); version PR #6 → 0.1.0.
  - feature-flags: coordinator gate 3× green at a76b6db (180 tests); first-release chain running.
  - workflows: coordinator gate 3× green at fb2a381 (152 tests) before acceptance; RFC follow-ups (14, incl. two blockers) partly done (stopped; see NEXT.md).
  - form-builder: RFC follow-ups done, coordinator gate 3× green at 648f06b (186 tests); needs the lead's npm trusted publisher. Residual risk (public forms: many valid addresses can use up hourly budgets) accepted, to note in RFC-0040 §13.
  - notification-channels: RFC follow-ups done at c3accbc (213 tests, agent-reported); coordinator gate + first release chained (shell job, left running).
  - webhooks: RFC follow-ups 1–7 pushed (9ce4408), 8–11 not done (stopped).
  - pdf: RFC follow-ups done at 410a788 (309 tests, agent-reported); coordinator gate + first release chained (shell job, left running).
  - translations: RFC follow-ups partly done, WIP pushed at ea45c8b (stopped mid-way; see the branch's NEXT.md).
  - mail-templates: independent-review findings all fixed at 831fd5c (361 tests, agent-reported); RFC-0036 (hub#89) updated, acceptance not finished (stopped) — take decision #172+; coordinator gate queued.
  - resource-views: 2dc18bb matches RFC-0037; held until framework 0.6.0 is on npm.
  - translations, form-builder, workflows need the lead's npm trusted publisher before their first release.
- **Full stop by the lead at ~05:55 ("stop now"): every background job was stopped too** (no watchers run). So these are NOT merged/staged yet and the next session must re-run them: version PRs media-library#6, pdf#2, notification-channels#2 (packages merged: a72cb59, b8545b5, 1f15fee); feature-flags#1 (coordinator gate 3× green at a76b6db) → first release; settings#4 → first release; framework #78/#80/#88/#103/#104; the remaining tooling sync PRs. Also coordinator gate 3× green: mail-templates 831fd5c, pdf 410a788, notification-channels c3accbc. privacy#9 merged.
- **Docker cleanup at the stop (the lead, 29 Dec):** removed 18 Strutvane test database volumes (2.68 GB), 8 test images (postgres 18, mysql 8.4, mariadb 11.4, node 24, meilisearch, typesense, mailpit; 5.48 GB), 3 test-app networks and all unused build cache (5.13 GB): ~13.3 GB freed inside Docker. Other projects' containers, volumes and images untouched. The Docker disk file `docker_data.vhdx` is still 189.5 GB on C: and shrinks only when the lead compacts it with Docker Desktop stopped.
- **Merged since the last save:** backup#8 (59b4f10), api-explorer#7 (3da5f7b), privacy#9 (coordinator gate 3× green at ca61405), hub#96/#93/#95/#97/#99/#94/#103/#101, 13 of 31 tooling sync PRs (loop continues).
- **framework:** 0.5.9 still waits for #78, #80, #88 (+ two hardening PRs) on macOS runners, then the version PR. 0.6.0 = #76 + #81, plus #100 (#90 ISO-BMFF types) and #105 (#91 model-deleted `keyText`) — merge after 0.5.9. New framework issues from the RFC reviews: #95–#99, #101, #102.
- **auth#41:** merged 103703d (coordinator gate 3× green at 6488864). Next: auth version PR (0.5.8) with a full gate incl. integration.
- **tooling#17** merged f6c6190 (sync targets for the ten new add-ons; coordinator gate 3×). Eight new add-ons carry pre-tooling#16 action pins → sync PR after each first merge.
- **ui:** board/calendar screen renderers for resource-views (hub#102) started, stopped before a PR (branch `feat/board-calendar-screens`, check its NEXT.md).

_Previous update: 2026-12-28 ~23:10 IST — **run continues overnight; the lead set a strict stop at 70% weekly (stop protocol from 67%) and delegated pending decisions at ~22:00** ("wherever you need my permission … I approve"). Weekly ~41% at this save. Checked by the coordinator with `npm view` / `gh`._
- **Live on npm 28 Dec (the lead approved; each `npm view` gitHead = merge commit, GitHub Release created):**
  - auth **0.5.7** (2ca1122)
  - comments **0.1.0** (4bd7880)
  - backup **0.1.0** (b3e4f38)
  - agent-tools **0.1.0** (17b9884)
  - api-explorer **0.1.0** (0499e56)
  - plus ui 0.5.2 and create-strutvane 0.5.6/0.5.7 (below)
- **Merged, release runs waiting for macOS runners:**
  - design-strata **0.5.0** (161dc0e)
  - activity-log **0.1.0** (7208827)
  - files **0.1.0** (re-run 52239856507; the npm step shows whether the earlier 403 is gone)
- **Version PRs waiting on CI:** privacy#2, tags#2, oauth-server#2.
- **settings:** settings#7 merged (eb147ad); 0.1.0 follows once settings#4 passes CI.
- **framework 0.5.9:**
  - merged: #67, #68, #69, #72, #73 (f6b42e0), #75
  - in CI: #78, #80 (v2 hooks, #44), #82 (#79 flaky test + #56 secret path segments), #88 (#35 command start about 2× faster)
  - then the version PR
- **framework 0.6.0 decided** (the lead, 28 Dec, delegation):
  - contents: #76 (RFC-0029 extension points) + #81 (#61 production refuses a non-https `APP_URL`, opt-out `APP_REQUIRE_HTTPS=false`)
  - order: 0.5.9 first, then 0.6.0, then add-on peer ranges `^0.5.8 || ^0.6.0` and skeleton/installer to 0.6
- **RFCs accepted on the lead's delegation (28 Dec), decisions #156–#162, merging in order:**
  - hub#67 Strata (RFC-0028 + ADR-0024)
  - hub#64 RFC-0027
  - hub#60 RFC-0025/0026
  - hub#50 RFC-0020
  - hub#40 RFC-0015
  - hub#18 RFC-0010
  - hub#98 RFC-0019 questions
- **tooling:** #15 (macOS CI only on Node 24) and #16 (action pins) merged (c4e3243, 17e5c34); sync PRs to every repo are being opened.
- **New add-ons in progress** (draft RFC hub PR + `feat/<name>-0.1` package PR each; npm trusted publishers set by the lead for the first seven):
  - pdf (RFC-0032)
  - media-library (0033)
  - feature-flags (0034)
  - webhooks (0035)
  - mail-templates (0036)
  - resource-views (0037)
  - notification-channels (0038)
  - translations (0039)
  - form-builder (0040)
  - workflows (0041)
- **Other open work:**
  - create-strutvane#34 (auth kits; coordinator gate running)
  - auth#41 (deadlock retry, #40)
  - docs for auth 0.5.7 + comments 0.1.0
  - framework `perf/lazy-commands` (stacked on #88)
  - hub `feat/release-train-skill` (release scripts → hub `scripts/release` + skill)
- **Incident:** the laptop slept 18:20–21:10 (lid closed); watchers died and were restarted, and they now retry after a sleep. Keep-awake is on.
*(Agent-reported until re-run by the coordinator: gate numbers on the in-flight branches above.)*

_Last updated: 2026-12-28 ~12:30 IST — **27–29 Dec run, mid-run save** (the lead extended the run to 29 Dec 04:00 IST / 68% weekly; weekly ~32% at this save). Checked by the coordinator with `gh` / `npm view` unless marked *(agent-reported)*._
- **Live on npm (the lead approved 28 Dec):** ui **0.5.2** (gitHead 7b60074), create-strutvane **0.5.6** (088a2a1) and **0.5.7** (fab0f08), each with a GitHub Release.
- **Decided / accepted 28 Dec (the lead):** RFC-0030 auth kits + `auth:recover` (decision #150, hub#78); RFC-0007 amendment (MySQL public key), RFC-0029 framework extension points, RFC-0031 OAuth server, RFC-0017–0019 and 0021–0024 add-ons (hub#76, #77, #79, #49; decisions #151–#155 in hub#81). **Decision #151:** GitHub CI on all 3 OS plus the `repeat` job counts as the framework merge evidence (local full framework gates overheat the laptop). Strata is now **decision #156** (it was first recorded as #150 on 2026-12-21; #150 is RFC-0030).
- **Merged 28 Dec (coordinator gate 3× unless noted):** framework#69 mysql2 3.27 opt-in, #72 log redaction + taskkill path, #75 hono 4.13.28, #68 savepoint deadlock (framework: CI evidence, decision #151); auth#44 `auth:recover`, auth#27 test cleanup (1,539 ×3), auth#45 auth kits **0.5.7** (1,613 ×3, merge 2ca1122, release run staging); skeleton#17 (190 ×3); create-strutvane#21 (876 ×3), #30, #32; tooling#14; hub#80 + strutvane-docs#37 ui 0.5.2 docs (192 ×3), docs#38 release notes, hub#85 add-on guides (204 tests, 176,161 links ×3).
- **Add-on feature PRs merged** (gate ×3): api-explorer#1 (271), comments#1 (152), privacy#1 (136), tags#1 (164), backup#2 (230), oauth-server#1 milestone A (79), design-strata#1 (292, ui 0.5.2 hooks), settings#2 (240), agent-tools#2 (193). Dev-only Dependabot groups merged: design-vivid#18, health#12, log-viewer#12, npx#10, social-login#15, inspector#16, import-export#8, redis#19, files#9, queue-dashboard#6/#7, design-crisp#17, charts#13, dashboards#16.
- **Releasing now (npm trusted publishers set up by the lead 28 Dec; `RELEASE_ENABLED=true`; version PR merges itself when CI is green, then the lead approves the staged version):** auth 0.5.7; design-strata **0.5.0** (#2); api-explorer, comments, privacy, tags **0.1.0** (#2 each); backup **0.1.0** (#3); oauth-server **0.1.0** (#2); agent-tools **0.1.0** (#7).
- **framework 0.5.9 (in progress):** left #67 `database_missing` (90cd764), #73 admin requires auth (f4b2cc9), #74 hardening (ea7f0c9; its secrets-scan job is red on example credentials in tests and must be fixed before merge); then the version PR.
- **files:** npm still refused staging with 403 (run 52201812988). The lead re-created the trusted publisher 28 Dec; re-run 52239856507 in progress. If it is still 403, the lead replies to the npm support ticket.
- **Open, not released:** activity-log#3 (gate 120 ×3; waits for macOS, then 0.1.0); settings 0.1.0 waits for the installer table-clash refusal (RFC-0018) *(agent in progress)*; `fix/docs-accuracy` PRs (0.1.1 text fixes in backup, tags, oauth-server, api-explorer, privacy; agent-tools text) *(agent-reported)*; framework `feat/extension-points-rfc29` (RFC-0029) *(agent in progress)*; docs-site sync of hub#85 *(agent in progress)*.
- **Waiting on the lead:** approve staging ids as they arrive; accept or comment on hub#18 (RFC-0010), #40 (RFC-0015), #50 (RFC-0020), #60 (RFC-0025/0026), #64 (RFC-0027), #67 (Strata spec, RFC-0028 + ADR-0024) — all mergeable. RFC-0029 §15 questions 1 and 3–6 and RFC-0019's five questions are still open.
- **Lessons:** (1) a release script that splits GitHub job names on commas misreads "verify (macos-latest, node 24)" — join with `;`. (2) `git -C <repo> worktree add <relative path>` resolves the path inside that repo; always pass absolute paths and stop if `cd` fails. (3) GitHub's macOS runners were short all day; a cancelled macOS job with 0 steps is re-run, never treated as a failure.

_Previous update: 2026-12-23 ~03:30 IST — **22–23 Dec overnight run, stopped at the lead's 04:00 deadline** (weekly ~91%). Checked by the coordinator with `gh` / `npm view` unless marked *(agent-reported)*._
- **Live on npm (the lead approved 22–23 Dec), each with a GitHub Release:**
  - framework **0.5.8** (gitHead d4cbe72, Release v0.5.8, created 23 Dec);
  - redis **0.2.2** (redis#18, 5bca28f, closes redis#17: the message catalog is registered, so Redis problems carry their detail; coordinator gate 85 ×3; Release v0.2.2).
- **Merged, release runs blocked by GitHub's macOS runner shortage** ("not acquired by Runner … capacity constraints"; every cancelled job ran 0 steps; no test failed). Re-run them, then the lead approves:
  - search **0.1.2** (search#9, 3aff721, closes search#8: search errors answer 400/503 instead of 500; gate 311 ×3); release run 51110941124;
  - observability **0.1.3** (observability#13, 2e46eaa, closes observability#12: `PACKAGE_VERSION` from package.json; gate 132 ×3); release run 51124080898.
- **Merged, no release:** hub#69 architecture docs (0595051), then moved private by hub#71 (another session); hub#72 (a645064) + strutvane-docs#34 (9cf82be): CodeQL file-system races fixed, closes docs#27 (coordinator: hub verify 192 ×3, docs script tests 64 ×3).
- **Ready, gated 3× by the coordinator, waiting only for macOS CI** (`main` requires it; merging a release-enabled repo stages the version):
  - ui **0.5.1** (ui#19: stricter design/override value checks; versioned; gate 1,050 ×3; Crisp 110, Vivid 237 and Strata 249 pass against it; a slow existing test made load-proof);
  - charts **0.1.3** (charts#11) and dashboards **0.2.2** (dashboards#15): the install commands print the exact team-role grants (auth#29 minimum; `*` behaviour unchanged, decision open); versioned; gates 193 ×3 and 278 ×3;
  - tooling#12 (`design-strata` sync target; 171 ×3) and design-crisp#18 (re-sync of 4 stale synced files; 110 ×3; no changeset).
- **Strata** (design-strata#1, `feat/strata-0.1` 5eb1d41): polish pass done. Themed select popups (customizable select), disabled buttons, tables, 320–1440 px, touch targets, safe areas, forced colours, more contrast, RTL, print. Coordinator gate 249 ×3, CI 10/10. **Held for the lead's look**; preview at `packages/_work/strata-preview-out/index.html`. Nine `@strutvane/ui` follow-ups in its NEXT.md.
- **URGENT for the lead (framework#70):** mysql2 3.27 no longer fetches MySQL 8's RSA key over non-TLS unless opted in, so a fresh app on MySQL 8 without TLS may fail to sign in (the framework's peer `>=3.24.6` already resolves 3.27.x). Decide: test-only `allowPublicKeyRetrieval`, plus a framework `serverPublicKey` / opt-in setting or TLS-only. framework#69 and auth#42 (the advisory floor raise; `security` now green) are held on it. charts, dashboards, queue-dashboard still pin mysql2 3.24.6 (dev).
- **Security:** public advisory GHSA-f763-mv98-7rv9 (mysql2 ≤ 3.24.6) fails framework's `security` CI job on `main`. Fix in progress: `fix/mysql2-3.27` in framework (peer floor `>=3.27.0`) and auth (dev pin) *(agent; see the PRs)*. Merge it before framework#67.
- **Open PRs, not verified 3× by the coordinator (machine overloaded tonight):**
  - framework#67 (#64 `database_missing`; CI verify green on all OS; security job red on the advisory above);
  - auth#41 (#40 MySQL retry for all remaining transactions; draft; CI integration 182 green);
  - hub#73 + strutvane-docs#35 (release notes framework 0.5.8 / redis 0.2.2, exit-code table fix; verify 1× each);
  - activity-log#3 (replaces #2), settings#2, privacy#1, api-explorer#1 (framework 0.5.8; agent gates green ×3; held for RFC acceptance hub#49 + npm trusted publisher);
  - comments#1, tags#1, backup#2, agent-tools#2 (fw 0.5.8, agent gates ×3, held for RFCs); framework#68 (#65 savepoint deadlock; MariaDB CI unverified); create-strutvane#29 (#25, draft; Docker hung) and branch `fix/framework-058-codes-28` (#28, WIP). See each NEXT.md.
- **Lesson:** Docker Desktop answered HTTP 500 for hours under ten parallel agents; nobody restarted it (shared). Ten agents on one laptop make every local gate time out: cap heavy gates at two.

_Previous update: 2026-12-21 ~03:45 IST — **stopped by the lead ("please stop everything") at 57% weekly** (cap 60%)._
- **Released 21 Dec (the lead approved):** auth **0.5.6** (auth#39, 077a441: MySQL/MariaDB deadlock retry of the guarded transactions, closes auth#38). Checked: `npm view @strutvane/auth@0.5.6 gitHead` = 077a441, `latest` = 0.5.6, GitHub Release v0.5.6. Coordinator gate 3× (1,367 each) + integration 168/168, CI 10/10.
- **Merged, release run in progress at the stop:** framework **0.5.8** (framework#66, d4cbe72; replaces #63; closes #59/#60/#62). Coordinator gate 3× with real PostgreSQL/MySQL/MariaDB (7,399 passed / 39 skipped each), CI 9/9. Release run 50683749592 was still running at the stop: no staging id recorded yet.
- **Merged (test-only, no release):** create-strutvane#27 (60b08dc, closes #26): gate 3× (820/9, 814/15, 820/9), CI 9/9.
- **New: Strata, the official design** (decision #156, first recorded as #150; the lead 2026-12-21). Repo `vishwajit-vm/strutvane-design-strata` created (public, "Protect main" with required checks). Spec, plan, RFC-0028 (Draft), ADR-0024 (Proposed): draft hub#67 (`design/strata` 600a37d). Package: design-strata#1 (`feat/strata-0.1` c6991bc), coordinator gate 3× (220/220 each), CI 10/10, coordinator review posted; **held** for the lead's look in a real browser, then `changeset version` (0.4.0 base → 0.5.0), the lead's npm trusted publisher, then `RELEASE_ENABLED`.
- Issues filed 20–21 Dec still open: framework#61, #64, #65; auth#40; create-strutvane#25, #28; docs#27.

_Previous update: 2026-12-20 ~23:30 IST — **15–20 Dec run, to the lead's 60% weekly cap.** Every version below was checked on 20 Dec with `npm view <pkg>@<v> gitHead` (= the PR merge commit) and `gh release list` (a GitHub Release exists for each).
- **Live on npm (`latest`), released 15–20 Dec:**
  - framework **0.5.5** (framework#54, dcd5a7f: migration error DX, interrupted MySQL migrations #53, test hygiene, drizzle-kit optional), **0.5.6** (framework#57, 74168d4: teams-aware generators, role map for generated resources, GRANT hints), **0.5.7** (framework#58, 6e21c65: acceptance B-11, B-18, B-26 and permissions columns). All three published 20 Dec; Releases v0.5.5–v0.5.7.
  - auth **0.5.3** (auth#31, fdedeac: teams and API tokens end to end), **0.5.4** (auth#33, bf16657: the role map reads the framework's resource catalog, B-02), **0.5.5** (auth#37, 2a09158: a passkey removal keeps a way to sign in; an unknown session sign-in method reads as `unknown`, closes auth#35/#36). Releases v0.5.3–v0.5.5.
  - create-strutvane **0.5.3** (create-strutvane#22, 784b659, published 19 Dec: several projects on one computer in Docker mode, #20), **0.5.4** (#23, 1c4261e: acceptance fixes from the 15 Dec run), **0.5.5** (#24, 969dfbd: framework GRANT hint B-14, B-18, B-23, token command, framework `^0.5.6` / auth `^0.5.3`). Releases v0.5.3–v0.5.5. (0.5.2, staged on 14 Dec, is live too: gitHead 3340c9c.)
  - dashboards **0.2.1** (dashboards#12, 8004899, published 19 Dec: widget isolation); charts **0.1.2** (charts#8, 55c9847; Release 15 Dec).
- **Merged, not published (app template / docs):** skeleton#18 (c69671f, multi-project Docker), skeleton#19 (6e60400: setup in a fresh clone works the day an installer is released), skeleton#21 (6ce501a: `apiPrefix` comment per stack, closes skeleton#20; documents `APP_REQUIRE_HTTPS`; framework `^0.5.7`, auth `^0.5.4`). Docs: hub#63 + strutvane-docs#23 (19 Dec, the 0.5.x line checked against the published packages), hub#65 (926755f) + strutvane-docs#24 (a3a6f97: pages for framework 0.5.5–0.5.7, auth 0.5.3–0.5.4, installer 0.5.3–0.5.4).
- **Coordinator-verified (re-run by the coordinator on 20 Dec):** framework 0.5.7: 7,335 passed / 39 skipped (3 clean runs of 4; the 4th failed on one load-related 503); auth 0.5.4: 1,289 ×3 + integration 125; auth 0.5.5: 1,357 ×3 + integration 162; create-strutvane 0.5.5: 789 ×3 (Docker e2e included); skeleton#21: 183 ×3 + integration 21; docs `npm run verify` 181/181. Every other number from 15–20 Dec is *(agent-reported)*.
- **In flight (NOT done):** framework **0.5.8** on `fix/0.5.8-cli-errors` (11a5599, pushed; framework#59, #60, #62); auth **0.5.6** on `fix/0.5.6-mysql-retry` (16c590b, pushed; auth#38); the strutvane-docs#25 fix (local `fix/sync-keeps-repo-files`, no commits yet); the create-strutvane#26 fix (local `fix/e2e-stack-cleanup`, not pushed at the time of writing).
- **Open for the lead:** RFC-0027 (hub#64, revised: the new public surface in framework 0.5.5–0.5.7); RFC-0025 + RFC-0026 (hub#60); hub#59 catalogue (its CI check fails); the older drafts hub#40, #49, #50, #18.
- **Open issues filed 19–20 Dec:** framework #55, #56, #59, #60, #61 (0.6: refuse to start in production without an https `APP_URL`), #62; auth #29, #32, #38 (#35, #36 closed by auth 0.5.5); create-strutvane #25, #26; strutvane-docs #25; skeleton #20 closed by skeleton#21.
- **Unchanged since 15 Dec (npm `latest` = gitHead checked 20 Dec):** ui, design-crisp, design-vivid 0.5.0; strutvane (npx) 0.2.1; inspector 0.2.1; observability 0.1.2; search 0.1.1; import-export, queue-dashboard 0.1.0; log-viewer 0.1.1; health, redis 0.2.1; social-login 0.3.2. **files** is still the `0.0.0-reserved.0` placeholder (npm 403, support ticket). agent-tools, activity-log, settings, comments, tags, privacy, api-explorer, backup: not released; their repos' `main` still holds only the README.
- **Open PRs besides the above:** `fix/test-cleanup` PRs auth#27, create-strutvane#21, skeleton#17, inspector#15, search#7, import-export#6, health#11 (CI green or a cancelled job only); inspector + log-viewer `feat/access-token` (no PR; held for RFC-0026); many Dependabot PRs; some fail CI (dev-dependency group or `@types/node` bumps in framework, auth, ui, create-strutvane, skeleton, dashboards, charts, queue-dashboard, social-login, npx; framework#4 hono and #20 actions also fail a job). Review them one repo at a time; none is merged.

_Previous update: 2026-12-15 ~18:10 IST — **15 Dec parallel run (the lead: use the weekly limit, never wait for approvals).** create-strutvane **0.5.2 LIVE** + Release. skeleton#16 merged a517b6a (21/21 integration vs npm framework 0.5.4/auth 0.5.2).
- **Open PRs, verified but HOLD:** charts#8 (0.1.2: string groupBy, bad metric isolated; gate 3x 176 + integration 4/4 on dd1a85d; second security review fixes in progress — private file) · skeleton#18 + create-strutvane#22 (multi-project Docker #20, installer 0.5.3; 3-project real-Docker proof passed; **do not merge** until the security-review data-loss items are fixed — private file).
- **Hub drafts for the lead:** #60 RFC-0025 (social-login ↔ auth binding) + RFC-0026 (dev-tool tokens); #59 catalogue search text. Provisional defaults chosen: auth social binding behind a switch, off; `token.environments` = ['local'].
- **WIP branches (stopped at the usage limit, committed + pushed unless noted):** framework `fix/0.5.5-dx-errors` (migration errors, #53, test hygiene, drizzle-kit audit), framework `fix/teams-generators` (B-01..B-04, AC1215B-S1 — **local + private backup only**), auth `fix/0.5.3-acceptance`, create-strutvane `fix/acceptance-flags`, docs `docs/0.5-line`, dashboards `fix/0.2.1-widget-isolation`, inspector + log-viewer `feat/access-token` (RFC-0026; hold until accepted), `fix/test-cleanup` in ~12 repos. Worktrees: packages/_work/<fw-055|fw-teams|auth-053|inst-flags|docs-05|dash-021|insp-tok|lv-tok|th-*>.
- **Acceptance B** (no-Docker, API-only, teams): 27 defects (1 blocker B-20 `--sign-in none`, 4 high), 0 tenant leaks in 95 checks; report packages/_work/_acceptance/ACCEPTANCE-2026-12-15-nodocker-api-teams.md. Acceptance A (Docker + add-ons) stopped mid-run.
- Heavy jobs go through the scratchpad slot runner (max 2 at once): 16 GB RAM hit 0.5 GB free with 12 agents.

_Previous update: 2026-12-14 ~15:30 IST — **STOPPED by the lead ("stop everything now").**
- create-strutvane **0.5.1 LIVE** (+ Release); **0.5.2 STAGED** `e702bee1-88e1-4944-b308-6855aeeb100b` (create-strutvane#19 merged 3340c9c: leftover Docker data under the same compose name, installed-version minimums, re-checked "done" steps; proven on real Docker; coordinator gate 2 full runs green + slow e2e files 17/17 alone; CI 9/9) → the lead approves, then `npm view` + Release v0.5.2.
- The lead's my-app (C:\personal_projects\arch\my-app) was repaired at the lead's request: yesterday's volumes + a lockfile pinning framework 0.5.1 → upgraded to 0.5.4/0.5.2, set up, running.
- **Top priority next: create-strutvane#20** (several projects on one computer in Docker mode; the lead found it). WIP, untested: skeleton `fix/multi-project-docker` 67b1cb1, create-strutvane `fix/multi-project-docker` 355e11f (worktrees `_work/multi-skel`, `_work/multi-inst`). Re-read the issue, review the WIP, gate, then the three-project real-Docker proof.
- Open: skeleton#16, framework#53, D-20 drizzle-kit esbuild, a helpful framework error for unknown column methods (`t.name()`), test helpers leaving anonymous volumes and %TEMP% folders. Disk cleanup done (C: 124 → 146 GB free); Docker's 203 GB vhdx still needs compaction (the lead's OK).

_Previous update: 2026-12-14 ~14:00 IST — **day run (the lead: work till 70% weekly; at 64%).**
- **Live today (the lead approved; `npm view` gitHead = merge; GitHub Releases created):** framework **0.5.3** and **0.5.4** (864767c: dev/start print APP_URL instead of 0.0.0.0, D-14), auth **0.5.1** and **0.5.2** (ee22043: team commands hidden and refused when teams are off, N-17), log-viewer **0.1.1**, charts **0.1.1**, inspector **0.2.1** (9090eab: local mode stays closed to the Docker gateway on purpose — a published-port edit would expose request data; Docker users get a warning to bind a gate), social-login **0.3.2** (59284a6: `--providers` re-run fix), search **0.1.1** (92cc43e: database engine default). create-strutvane v0.5.0 GitHub Release added (was missing).
- **create-strutvane 0.5.1** (create-strutvane#18 merged 52fe455): **proven in real apps** from the packed tarball against the live packages — Docker + MySQL defaults (the lead's path: setup, `--password-env` in Docker, sign-in surviving `services:down/up`, owner-stamped CRUD, hot reload, dev restart, `db:shell`, tests, idempotent setup), Docker + PostgreSQL with six add-ons all set up by setup, SQLite no-Docker. Report: `packages/_work/_acceptance/ACCEPTANCE-2026-12-14-installer.md` (local). Coordinator gate: runs 1–2 green (636 passed / 8 skipped); run 3 had 3 e2e npm-install timeouts (network TLS timeouts all day), e2e file re-run alone 11/11; CI 9/9. **STAGED** `d3fdc779-67bb-4620-b01f-f769d36a1b81` → the lead approves, then `npm view` + Release v0.5.1.
- skeleton#15 merged 9010c51 (the lead decided D-04 = a second dev stops the first; D-09 = db:shell as the DB owner).
- **Open PR:** skeleton#16 (S-01: a cut-off test migration on MySQL left the test database half-applied; the helper now rebuilds the test database only, with name and server-side guards; gate 3x 120 / integration 21 *(agent-reported)*; proven by hand on MySQL 8.4). Decision for the lead: the test database name must contain "test". Needs an installer 0.5.2 re-vendor (its fake framework fixture needs the new functions).
- **Still open:** D-20 `npm audit` moderates = esbuild via drizzle-kit 0.31.11 (framework; only drizzle-kit 1.0 RC drops it); framework#53 (MySQL migration progress after a kill); social-login ↔ auth binding (needs a framework RFC, then auth); `INSPECTOR_TOKEN` (RFC amendment); log-viewer unknown-peer Host-only fallback (review); hub catalogue tool needs the new search description; Ready box should tell Docker users the log-viewer/inspector need a token or gate.

_Previous update: 2026-12-14 ~00:30 IST — **overnight run after the lead's Docker bug report; cap 65% weekly (save from ~63%).**
- **Live (the lead approved; `npm view` version + gitHead = merge; GitHub Releases):** framework **0.5.2** (a325171: a project on a Docker Desktop bind mount looks root-owned to the container user, so no plugin commands loaded and `auth:migration` was "Unknown command"; a root-owned folder is now accepted only when `STRUTVANE_IN_CONTAINER=1`), launcher `strutvane` **0.2.1** (4e41cc0, same rule). create-strutvane 0.5.0 also went live (the lead approved earlier in the evening).
- **Acceptance runs (13 Dec, agents; reports local under `packages/_work/_acceptance/`):** no-Docker `ACCEPTANCE-2026-12-13-no-docker.md` (N-01…N-17), Docker `ACCEPTANCE-2026-12-13-docker.md` (D-00…D-21). Blockers: MySQL gave in-memory auth (N-03/D-02); a `.env`-only Postgres password did not reach auth (N-02). *(agent-reported findings)*
- **STAGED, waiting for the lead (each: coordinator gate 3x + CI 9–10/10 green):**
  - framework **0.5.3** `1ec71265-bf2d-4c56-90bb-47b5471dbb4f` (merge 5bea4d6 = framework#49 + #50): N-01 owner column stamped from the signed-in user on create (client still can't send it; NOT NULL → 422 naming the column on every engine), N-05, N-10/D-18, N-11, N-12, N-13, D-03 polling watcher (`STRUT_WATCH_POLLING=1`), D-06 warning; #50 fixes a `schedule:work` SIGTERM race found by the CI repeat job; a flaky mail test fixed. Gate 3x: 6,946 passed / 39 skipped each.
  - auth **0.5.1** `6cb16cf8-6db9-4838-99c9-93e332bcee89` (merge 0523b30, auth#25): MySQL/MariaDB identity store, never in-memory once a database is configured (production refuses memory), `.env`-only DB settings reach auth, role-only admins get filterable fields. Gate 3x 1,119 + integration 114 (real PostgreSQL, MySQL 8.4, MariaDB 11.4).
  - log-viewer **0.1.1** `7408a0bc-d166-4895-9f5c-d4ab9f15da6c` (68149b1): `ipAllowList: []` means no IP restriction (it denied everyone: N-04/D-10); throwing hooks answer 500 and are logged, not a silent 404. Gate 3x 297.
  - charts **0.1.1** `62c6940c-3331-4c9b-93a8-2ad727f8d9e6` (f1b2e00): one answer for every metric a caller may not see (401 signed out, 404 signed in; N-08 enumeration). Gate 3x 134.
  - After each approval: `npm view` (version + gitHead) and a GitHub Release from the CHANGELOG section.
- **Held on purpose:** create-strutvane **0.5.1** PR create-strutvane#18 (`fix/0.5.1-acceptance` 0648c43; N-06/07/09/17, D-01-installer part, D-04/05/08/09/11/12/14/16/21, retry loop; agent gate 624 *(agent-reported)*). Its add-on step and compose changes never ran against real add-ons/containers: prove it in a fresh Docker + MySQL app on the staged builds before merging. Needs the skeleton follow-up first (agent started 00:10 on skeleton `fix/docker-acceptance-1213`: D-01 forward `--password-env NAME` into the container, D-04, D-05, D-09, D-15), then re-vendor.
- **Skeleton PR strutvane-skeleton#15** (`fix/docker-acceptance-1213` c929c91; coordinator gate 3x: 109 passed / 22 skipped each; not merged): D-01 `--<word>-env NAME` forwarded as `-e NAME` (name only, invalid/reserved names refused), D-04 `dev`/`start` stop a dev server left running in the container, D-05 test/typecheck run through `node strut`, D-09 Postgres `db:shell` logs in as the DB owner, D-15 README ports from `.env`. **Two decisions for the lead:** (1) D-04: a second `npm run dev` now stops the first instead of failing "port in use"; (2) D-09: `db:shell` uses the owner (`DB_MIGRATION_USERNAME`), not `DB_USERNAME`/superuser. Not yet run in a real generated Docker app. After merge: re-vendor into create-strutvane#18 (update its `test/env-and-templates.test.ts` and the Mailpit port in `src/templates/project.ts`).
- **Decision for the lead:** auth 0.5.1 reads the framework-generated `.strutvane/resources.json` for field lists (no framework runtime API yet); one file (`src/resource-fields.ts`) to switch if a framework API is preferred.
- **Still open:** inspector D-07 (local mode from the Docker gateway), D-20 `npm audit` moderates in a new app, N-14 search defaults to Meilisearch, N-17 `tenant:*` listed without teams (auth), D-12 social-login token binding, D-14 `0.0.0.0` URL, D-06 drop `env_file` from the installer compose, hub catalogue tool (shorten long descriptions), charts example metric on `users`.
- The lead's own `C:\personal_projects\arch\my-app`: its containers disappeared 13 Dec 20:28–20:49 (cause unknown; the test agents used their own `acc1213d-*` projects); volumes kept. Nothing was changed in that app.

_Previous update: 2026-12-13 ~17:30 IST — **STOPPED by the lead** ("stop working now"; weekly 54%).
- **Since the 14:50 checkpoint:** framework 0.5.1 LIVE (the lead approved; npm gitHead eefe4b2 = merge; README 22,848 bytes shown in full; GitHub Release v0.5.1). skeleton#14 merged (96006e8) and create-strutvane#17 merged (59e2f5c): **create-strutvane 0.5.0 STAGED** (`4f80838a-8f43-4f92-8083-71f0bbb36647`), the lead approves, then `npm view` + GitHub Release v0.5.0.
  - Coordinator 3x: skeleton 115 (incl. 17 integration tests against the published framework 0.5.1 + auth 0.5.0 tarballs), installer 603 (+3 skipped).
  - Installer decisions for the lead: log-viewer is no longer pre-selected in question 22 (default `[]`, as 0.4 produced); inspector, observability, queue-dashboard are not offered (descriptions over the 60-character catalogue limit: shorten in patch releases or raise the limit). The catalogue tool is still on unmerged hub `feat/catalogue` d15a218 (create-strutvane NEXT.md lists the needed changes).
- **files 0.1.0:** the lead submitted an npm support ticket (13 Dec ~15:25 IST) after both packages' settings pages were compared in the browser (identical). When npm unblocks: `gh workflow run release.yml -R vishwajit-vm/strutvane-files --ref main`.

_Previous update: 2026-12-13 ~14:50 IST (checkpoint at 54% weekly; the lead then raised the cap to 60% weekly; deadline Sun 13 Dec 23:59 IST).
- **Live on npm today (each checked with `npm view` version + gitHead = merge commit, each with a GitHub Release):**
  - core 0.5 train: auth 0.5.0 (3a59043), ui 0.5.0 (1214046), design-crisp 0.5.0 (5a7891e), design-vivid 0.5.0 (6038531); framework 0.5.0 was approved earlier today;
  - inspector 0.2.0 (4916818), dashboards 0.2.0 (a9eb5f9);
  - first releases: search, charts, import-export, log-viewer, queue-dashboard 0.1.0 (21a8727, 4282d9d, 8aa3415, 410043e, fbd6647);
  - patches accepting framework `^0.4.0 || ^0.5.0`: observability 0.1.2 (7a8a89c), health 0.2.1 (8ab3684), redis 0.2.1 (9421b5d), social-login 0.3.1 (114e46e).
- **STAGED, waiting for the lead:** framework 0.5.1 (`afd8fde8-dd3f-4d59-abd1-be292eda0f3f`; framework#47 merged eefe4b2). Contents: the 0.5.1 hardening; README cut to 22,848 bytes (reference moved to `docs/*.md`, npm truncates at ~64 KB); v2 apps honour `csrf.origins`/`csrf.except` from `config/session.ts` (unknown keys, non-lists and `csrf: false` stop the boot); stale "0.3" promises removed from messages (Hash facade, legacy error-code warnings). After approval: `npm view`, GitHub Release v0.5.1.
- **Blocked on npm:** files 0.1.0 (main 8b028dc). Every stage attempt gets `403 Forbidden` from `POST /-/stage/package/@strutvane%2ffiles` (runs 49079214594, 49090486588, 49090963156), also after the lead deleted and re-created the Trusted Publisher. Workflow, publish script, `package.json` repository, peers and version history are identical to search (which staged). The lead's npm settings pages for files and search were compared in the browser on 13 Dec: identical (trusted publisher "Valid", same publishing access, same maintainer); no known keys in the tarball. Next: the lead asks npm support; then `gh workflow run release.yml -R vishwajit-vm/strutvane-files --ref main`.
- **Coordinator-verified 3x today:** observability 131, health 191, redis 84, social-login 326, auth 1,105, ui 989, inspector 291, dashboards 223, design-crisp 110, design-vivid 237, files 299, search 292 (+1 skip), charts 130, import-export 221, log-viewer 289, queue-dashboard 230, framework 0.5.1 6,898 (+38 skipped) with real servers (earlier runs failed only on a Windows EPERM rename, a worker crash 0xC0000005 and timeouts under load), backup 230 (+3 Docker skipped).
- **Not merged:** backup 0.1 on `feat/backup-0.1` 221303e (three security-review passes, all fixed; nobody reviewed the pass-3 fixes; R1–R9 not checked; needs a PR, RFC port to the hub, tooling manifest target, then the lead's npm setup).
- **Next (in order):** (1) the lead approves framework 0.5.1; (2) skeleton + create-strutvane move to 0.5 (bump all five core ranges, integration against npm tarballs, re-vendor, 0.5.1 env keys, README); (3) files after npm support; (4) backup PR; (5) README updates for skeleton, docs site, installer; (6) the lead: remove stale `next` dist-tags on ui/design-crisp/design-vivid; local-mode access key decision; RFC reviews hub#49, #50, #40.
- **Found, not fixed:** auth `strutvane.installer` missing (so `node strut add auth` doesn't register the provider; README says `install:auth`); auth Better Auth warning still says "removed no earlier than 0.3"; ui `docs/design-contract.md` §7 lacks the many-to-many hooks; search README "policy registry" note may be stale.

_Previous update: 2026-12-13 ~09:30 IST (checkpoint; the lead asleep, "keep working till 56%"; weekly 40%).
- **framework 0.5.0 STAGED** (staging id `e689d8ac-0db3-4c4b-b6a9-5e631b0f84f7`; framework#46 merged f2c0479). The lead approves, then `npm view` and GitHub Release v0.5.0.
  - Contents: RFC-0014 aggregates; RFC-0011 manifest relations; RFC-0016 screens (framework part); the query-cancel security fixes (server cancel opt-in; `DB_QUERY_CANCEL` / `DB_MAX_CANCELS` / `DB_STATEMENT_TIMEOUT_MS`); the acceptance fixes; the review lows.
  - Coordinator-verified: `STRUTVANE_TEST_DOCKER=require npm run ci` 3x on a quiet machine at 2e519ea (6,852 passed / 38 skipped each, coverage 96.31/91.05/97.24/97.43), once more at the version commit f7eba5c; abort-server alone 5x (83 each); CI green on all OS.
  - Security reviews: four rounds; the last verdict is safe to stage. Low follow-ups for 0.5.1 are in the private file only.
- **inspector 0.1.2 LIVE** + Release v0.1.2 (local mode checks the `Host` header).
- **After 0.5.0 is live**, in this order: ui 0.5 (`feat/admin-screens`, coordinator 3x 988), inspector 0.2 and dashboards 0.2 (`feat/admin-screens`; dashboards also fixes a 500 on prototype-named parameters, coordinator 3x 223), skeleton `feat/framework-0.5-env` (new `DB_*` keys), then re-vendor create-strutvane. Each one: lockfile refresh, peer `^0.5.0`, gate 3x, version, PR, stage.
- **New packages built on branches**, each security-reviewed with every finding at medium or above fixed (residual lows in the private file). Coordinator 3x:
  - agent-tools 193 (RFC-0019);
  - activity-log 120 (RFC-0017);
  - settings 240 (RFC-0018);
  - comments 152 (RFC-0021);
  - tags 164 (RFC-0022).
  - RFCs in draft hub#49; RFC-0020 (relations to users) in draft hub#50.
  - tooling#11 merged (sync targets for agent-tools, activity-log, settings).
- framework#45 filed (add-on seams from activity-log and agent-tools).

_Previous update: 2026-12-13 ~03:30 IST (checkpoint of the 12–13 Dec run: the lead "start, up to 56% weekly", deadline Sun 13 Dec 23:59 IST; weekly 26%).
- **Released (the lead approved; `npm view` checked; GitHub Releases created):**
  - inspector, dashboards, observability **0.1.1**: acceptance fixes. Dashboards took the safer fix: installers never edit app policies (decision #149).
  - **inspector 0.1.2:** inspector#11 merged b058a1d (local mode also checks the `Host` header). Coordinator gate 3x (235 passed), CI green; its release run succeeded. The lead approves on npm, then Release v0.1.2.
- **RFCs accepted:** 0011, 0012, 0013, 0014 (hub#44, decisions #145–#147) and 0016 admin screens (hub#45, #148). Implementation notes added to RFC-0011 and RFC-0014 (hub#46).
- **framework 0.5.0 on `release/0.5.0`** (59a479f) holds:
  - RFC-0014 aggregates;
  - RFC-0011 manifest relations;
  - RFC-0016 screens (framework part);
  - query-cancel security fixes (server cancel opt-in, `DB_QUERY_CANCEL` / `DB_MAX_CANCELS`);
  - acceptance fixes (`install:<name>`, no duplicate migrations, seeder FK factories, CSRF Origin on API writes, DEP0190, `env:check`);
  - review lows.
  - Two security reviews were done; the details are in the private file only. Open: MySQL backstop and slot ceiling (agent on `fix/0.5-cancel-load`).
  - Then: coordinator gate 3x, `changeset version`, PR, stage.
  - *(agent-reported:)* each branch's gate 3x.
- **ui `feat/admin-screens`:** RFC-0016 screens + RFC-0011 link editing. Coordinator gate 3x, 988 passed. Ships after framework 0.5.0, with the peer raised to `^0.5.0`.
- **inspector and dashboards `feat/admin-screens`:** screen registration (RFC-0016 steps 3–4) *(agent-reported 291 / 219 with a 0.5.0-pre tarball)*. Waits for framework 0.5.0 on npm (lockfile refresh).
- **6 older add-ons** (files, search, charts, import-export, log-viewer, queue-dashboard):
  - all on framework 0.4.2, `release/0.1.0` PRs green;
  - queue-dashboard fixes: internal tables, a worker-heartbeat race (coordinator 3x, 230 passed);
  - files: CI test fixes;
  - files and log-viewer need one more quiet 3x (load timeouts).
  - **Blocked on the lead's npm Trusted Publisher setup.**
- **tooling#10:** the release script skips the `0.0.0` placeholder and pending changesets; synced into inspector, dashboards, observability (and the 6 release branches).
- **Docs site:** pages for inspector, dashboards and observability 0.1.1 (hub#47, docs#21).
- **Acceptance run from npm (12 Dec):** no blockers, 6 medium / 13 low (`packages/_work/_acceptance/ACCEPTANCE-2026-12-12.md`, local); most are fixed in the releases above.
  - J-16 is Node watch mode, not fixable here.
  - J-06 (a users relation picker) needs an RFC later.
- **New packages started (branches, not released):** agent-tools, activity-log, settings 0.1.
- framework#44 filed (v2 hooks).

_Previous update: 2026-12-09 ~05:20 IST (stopped by the lead).
- **LIVE (the lead approved; checked with `npm view`):**
  - **@strutvane/dashboards 0.1.0** (gitHead a1cc513, GitHub Release v0.1.0);
  - **@strutvane/observability 0.1.0** (gitHead b6aab74, GitHub Release v0.1.0).
- **inspector:** inspector#7 (the property-test fix) merged as bc79546. Its release run was in progress when the lead said stop, and it should stage 0.1.0.
  - Next session: check `gh run list --workflow release.yml` and `npm stage list`. The lead approves, then `npm view`, then GitHub Release v0.1.0 at the npm gitHead.

_Previous update: 2026-12-09 ~04:40 IST (final save; the lead asked to work till 05:00 IST; weekly 96%).
- **Three new add-ons merged and on their way to npm** (the lead finished the npm trusted publishers; the coordinator set `RELEASE_ENABLED=true` after merging each feature PR, so nothing staged as 0.0.0):

  | Package | Feature PR | Version PR (0.1.0) | Coordinator gate |
  |---|---|---|---|
  | inspector | inspector#2 merged e43aaeb | inspector#6 merged 37abe40 | 223 passed on the version commit |
  | dashboards | dashboards#2 merged f7536ca | dashboards#4 merged a1cc513 | 188 passed on the version commit |
  | observability | observability#2 merged 7a6b540 (replaces #1: one commit, same tree, scan markers) | observability#6 merged b6aab74 | 129 passed on the version commit |

  - **Release results at 04:44:**
    - **dashboards 0.1.0 STAGED** (id `af543504-ffed-4280-a600-4d556bc12f6e`, provenance signed): the lead approves.
    - **observability 0.1.0:** observability#6 merged b6aab74; its release run was in progress at 04:44.
    - **inspector:** the release run stopped in CI's repeat job. A redaction property test failed, seed -244745597. Reproduced: the secret `valueOf` matched a *key* in the random noise `{ valueOf: '' }`. Every secret value was redacted, so this was a test-generator coincidence, not a leak.
    - The fix is inspector#7 (`fc.pre` skips such noise; gate 223 passed). Its CI was 8/10 green at 04:44. Merging it re-runs the release and stages 0.1.0.
    - The `E401 … could not list staged versions` line in release logs is a non-fatal warning; the stage itself works.
  - Next session: check `gh run list --workflow release.yml` in each repo and `npm stage list`. When the lead approves each 0.1.0: `npm view`, then a GitHub Release at the npm gitHead.
  - Merge inspector#7 once its CI is green; that stages inspector 0.1.0.
- **CI fixes on the three PRs:**
  - `CHANGELOG.md` was missing (the tarball check needs it);
  - fake credential URLs in the observability tests are marked `trufflehog:ignore`;
  - macOS "no runner" jobs re-run.
- **Release-script gap:** `publish-if-new.mjs` would stage a new package's `0.0.0` if a merge reached `main` with `RELEASE_ENABLED=true` before its version PR. Order used tonight: merge the feature PR, then set the variable, then the version PR. Fix this in strutvane-tooling: refuse `0.0.0` and pending changesets.
- **Merged: tooling#8** (sync target for observability). Run `node scripts/sync.mjs` for the three new repos.
- **RFC-0015 observability:** draft hub#40, for the lead's acceptance.
- **Decision #144** (the lead delegated it): the inspector and dashboards screens live in `@strutvane/ui`, drawn from each add-on's API and manifest entries (option A). The manifest entry shape needs an RFC first.
- **framework `feat/query-aggregates`** 9b78a69, pushed, no PR (RFC-0014 not accepted). Built by an agent: scalar sum/avg/min/max, grouped `aggregate()` with UTC `bucket()` and `maxGroups`, `selectRows()`, `withSignal()`/`timeout()` (first slice).
  - *Agent-reported:* `test/database` 1,524 passed / 8 skipped on real engines.
  - The full gate has **not** run. The open items are listed in that branch's NEXT.md.
- **Waiting on the lead:**
  - approve the three 0.1.0 versions on npmjs.com as they are staged;
  - accept or reject RFCs hub#34, #35, #22, #40.

_Previous update: 2026-12-09 ~01:25 IST (final save of the overnight run: weekly 95%, saved early so nothing is lost at the cap; no agents, crons or background tasks left).
- **Observability 0.1 built (1.0 work): observability#1**, branch `feat/observability-0.1` 53727ac, held for the lead's review and npm setup.
  - What it does: OpenTelemetry traces and metrics over its own OTLP/HTTP JSON exporter, plus a Prometheus endpoint that denies every request by default. It depends only on the framework and has no runtime dependencies.
  - Security review done; every finding fixed on the branch (details only in the private findings file).
  - Coordinator-verified: `npm run ci` 3x, 129 passed each, coverage 96.41 / 93.33 / 97.43 / 98.04.
  - Still to do: port RFC.md to the hub as RFC-0015; add a tooling manifest target; a soak test (R4).
- **framework#43 filed:** tracing seams for add-ons (a hook before the kernel stages, W3C trace context, query start time, queue envelope metadata, HTTP client, the same request context in both kernels). Needs an RFC.
- **RFC-0014 (hub#35):** the coordinator reviewed it and the draft was revised; it waits for the lead.
- **framework 0.4.2 LIVE** (the lead approved ~01:35 IST; `npm view`: latest 0.4.2, gitHead 3d50dd1) and **GitHub Release v0.4.2** created at 3d50dd1 from the CHANGELOG.
- **Waiting on the lead:**
  - review inspector#2, dashboards#2, observability#1, hub#34, hub#35, hub#22 and this PR;
  - npm trusted publisher + `RELEASE_ENABLED` for inspector, dashboards and observability;

_Previous update: 2026-12-09 ~01:00 IST (checkpoint) — working through the night (the lead, asleep from ~22:00: work till 03:30 IST or 99% weekly with more agents, develop other packages and start 1.0 in parallel; at 93%).
- **LIVE (the lead approved, checked with `npm view`):** **strutvane (npx) 0.2.0** (gitHead 1dc8032, GitHub Release v0.2.0; suggests `npm create strutvane@latest`, closes npx#7) and **@strutvane/auth 0.4.1** (auth#20 merged ade4d89, GitHub Release v0.4.1): the passkey library loads on first use. Measured in a fresh 0.4.1 app: `node strut list` 753 → 452 modules, median ~1,074 → ~838 ms. Coordinator-verified: auth `npm run ci` runs 4–6 green in a row, 1,102 passed each (run 3 earlier: 30 load timeouts while the machine was busy); CI 10/10 (two macOS jobs re-run after "no runner").
- **STAGED, waiting for the lead's approval: framework 0.4.2** (framework#39 merged 3d50dd1; the release run needed two macOS re-runs for "no runner"). After approval: `npm view`, then GitHub Release v0.4.2 at 3d50dd1 from the CHANGELOG. **framework#39** (`perf/lazy-boot-deps` 1aeb624, part of #35; also releases #38/#37). Six CLI dependencies load on first use (`oxc-parser`, `magicast`, `@clack/prompts`, `diff`, `node-diff3`, `busboy`): 753 → 705 boot modules. New `src/support/lazy.ts` (a test-enforced leaf, allowed in devkit by a CLAUDE.md exception). Coordinator-verified: `STRUTVANE_TEST_DOCKER=require npm run ci` 3x, 6,114 passed / 30 skipped each, coverage 96.36 / 90.94 / 97.2 / 97.49; review posted. 
- **1.0 packages started (agents, then the coordinator):**
  - **@strutvane/inspector 0.1** (server side): inspector#2, branch `feat/inspector-0.1` f28f80f. Security review done; all findings fixed on the branch (details only in the private findings file). Coordinator-verified: `npm run ci` 3x, 223 passed each, coverage 96.63 / 93.31 / 98.47 / 97.49. Held for the lead's review and npm setup; RFC.md to port to the hub; tooling manifest target needed.
  - **@strutvane/dashboards 0.1** (server side): dashboards#2, branch `feat/dashboards-0.1` 00ed9f9. Widgets are authorized through the framework policy registry like the CRUD API. Security review done; all findings fixed on the branch (details only in the private findings file). Coordinator-verified: `npm run ci` 3x, 188 passed each, coverage 97.92 / 93.55 / 100 / 99.16. Held for the lead's review and npm setup.
  - **RFC-0012 (inspector) and RFC-0013 (dashboards)**: draft hub#34, for the lead's acceptance.
  - **RFC-0014 query aggregates** (framework#41): draft hub#35, written by an agent *(agent-reported, not yet reviewed by the coordinator)*. Covers scalar sum/avg/min/max, grouped `aggregate()` with `maxGroups`, UTC `bucket()`, `select()`, `withSignal`/`timeout`; exact decimals as text; aggregates take the same scoping path as `get()`; 7 open questions for the lead.
  - **Framework gaps filed:** framework#40 (observability hooks), #41 (query-builder aggregates, select, AbortSignal; needs an RFC), #42 (add-on extension points).
  - **tooling#7 merged** (2a5fbda): sync targets for queue-dashboard, inspector and dashboards (`npm run ci` 3x, 149/149). Run `node scripts/sync.mjs` after the package PRs reach their `main`.
- **CI note:** GitHub macOS runners were short tonight ("The job was not acquired by Runner of type hosted even after multiple attempts"); cancelled jobs with 0 steps were re-run until they ran (framework#39 PR and release, auth release).
- **Waiting on the lead:** review inspector#2, dashboards#2, hub#34 (RFC-0012/0013), hub#35 (RFC-0014) and hub#22 (RFC-0011); npm trusted publisher + `RELEASE_ENABLED` for inspector and dashboards (and the six older add-ons); approve framework 0.4.2 (staged).
- **Next:** the lead approves framework 0.4.2 → Release v0.4.2; the inspector and dashboards UI screens (where the UI lives: the lead decides); H-02 after RFC-0011; framework#40–#42 after their RFCs.

_Previous update: 2026-12-08 ~16:30 IST — working (the lead: continue till 95% weekly; at 88%).
- **Staged, waiting for the lead's approval: create-strutvane 0.4.1** (id `71bfdd48-9a71-4915-abde-b5d3a16fa7b9`; create-strutvane#16 merged ba99186, closes #13 H-07 wording and #14 empty catalogue; includes #15 db-name prompt). Review posted on #16; review fix: the Ready box prints `Finish: node strut add <package>` per picked add-on (73be8c9). Coordinator-verified: `npm run ci` 3x in a row, 599 passed / 7 skipped each (runs 4–6; run 3 failed only in the end-to-end suite, an `npm install` timeout while the machine was loaded, 38 min vs ~5); CI 9/9 on the version commit.
- **Merged, unreleased (rides the next framework patch): framework#38** 9e64e68, closes #37: a model stub that can't be written (EBUSY, read-only) is a `migrate` warning, not a crash; stubs written atomically. Coordinator-verified: `STRUTVANE_TEST_DOCKER=require npm run ci` 3x, 6,104 passed / 30 skipped each; CI 9/9.
- **npm (the lead, verified on the registry):** every version of `@strutvane/core`, `contracts`, `cli` and `devkit` is deprecated, pointing to `@strutvane/framework/<part>`. `@strutvane/logs` waits for `@strutvane/log-viewer` to be published.
- Plan PDF refreshed for 8 Dec (hub#32).
- **Next:** the lead approves the installer 0.4.1 → Release v0.4.1; H-02 after RFC-0011 (hub#22) is accepted; framework#35, tooling#5.

_Previous update: 2026-12-08 ~12:30 IST — **stopped at the weekly usage cap** (the lead's cap 88%; stopped at 84% so the stop and the 0.4.1 GitHub Release fit).
- **LIVE (the lead approved, checked with `npm view`): framework 0.4.1** (`latest`, gitHead d48abb5, GitHub Release v0.4.1; was staged as `80130139…`) (framework#36 merged d48abb5). It closes #28, #30, #31, #32, #33 and #34 (acceptance H-01, H-03, H-04, H-05, H-06, H-08). Coordinator-verified: `STRUTVANE_TEST_DOCKER=require npm run ci` 3x on Windows with real Postgres, MySQL and MariaDB, 6,100 passed / 30 skipped each, coverage 96.36 / 90.94 / 97.21 / 97.49. PR CI 9/9 on every OS. After approval: GitHub Release v0.4.1.
- **Review on GitHub (the lead's practice):** an independent review ("ready after fixes", 5 minor + 4 nits) and the coordinator's re-review are posted on framework#36. All findings are fixed, one commit each, with tests. RFC-0003 amended for `unique_combination` (hub#28, merged).
- **New issues:** framework#35 (slow, variable app load before a command runs), framework#37 (`fillModelStubs` write failures, same class as review finding 1).
- **Still WIP (pushed, not reviewed or gated):** create-strutvane `fix/0.4.1-installer` 053bb91 (H-07 #13, catalogue #14, skeleton e2bd0ce); framework `feat/manifest-belongs-to-many` 312883f (H-02 #29, waits for the lead to accept RFC-0011, hub#22).
- **Next session:** HANDOFF §1; framework 0.4.1 live? → Release; then the installer 0.4.1 (review → gate 3x → PR → version → merge → stage); then H-02 once RFC-0011 is accepted.

_Previous update: 2026-12-07 ~20:20 IST — **stopped at the weekly usage cap** (the lead: work till 80%, then 85%; stopped at 80% so the stop fits under 85%).
- **Released today (lead approved):** **@strutvane/redis 0.2.0** (peer/compat `^0.3.0 || ^0.4.0`; uses the framework's `CacheDriverRegistryToken`), GitHub Release v0.2.0 at 6c4cf6f. Coordinator-verified: `npm run ci` 3x 84/84, `npm run test:integration` 158/158 on Redis 8 (ACL + TLS, Docker).
- **Merged:** hub#24 (docs/17 §3 `CacheDriverRegistry` row), skeleton#10 (`node strut add <name>` instead of nonexistent `install:redis`/`install:files`; 3x 96 + CI all OS), redis#8.
- **New practice (the lead):** every diff is reviewed before push/PR/merge and the review is posted on the PR as a GitHub review; every real defect gets a GitHub issue closed by its PR. Issues opened: framework #28–#34 (H-01, H-02, H-03, H-04, H-05, H-06, H-08), ui#14 (H-02), create-strutvane #13 (H-07) / #14 (empty catalogue), redis#9 (closed), skeleton#11 (closed), tooling#5 (CI never runs integration suites).
- **RFC-0011** (hub#22): architecture review posted ("accept with changes", 5 major / 5 minor); the draft was revised on `rfc/manifest-belongs-to-many` 4fdef8d. Still Draft: waits for the lead's acceptance.
- **WIP at the stop** (all pushed, gate NOT finished, coordinator review NOT done; four gates at once overloaded the machine, so runs timed out):
  - framework `fix/0.4.1-acceptance` d1d779d: H-01 hint (b6624a1), H-03/H-04 (aa94db9), H-05 (6efb9ba), H-08 (a62e046), README + patch changeset (a83feac). A pre-review gate run was green (6,073 passed *(agent-reported)*); the next run had 17 load timeouts.
  - framework `feat/manifest-belongs-to-many` 7dd194a (H-02 manifest + RFC review fixes).
  - framework `fix/queue-max-time` 038105a (H-06).
  - create-strutvane `fix/0.4.1-installer` 053bb91 (H-07 wording, catalogue rebuild, skeleton e2bd0ce re-vendored).
- **Next session:** HANDOFF §1; then for each WIP branch, one at a time on a quiet machine: review (post on GitHub) → gate 3x → PR with `Closes #N` → CI → merge (framework: combine 0.4.1 + H-06 into one patch, `changeset version`, compat stays `^0.4.0`) → stage → the lead approves → Release. Then H-02 after the lead accepts RFC-0011 (framework, then ui#14), then the installer 0.4.1.

_Previous update: 2026-12-06 ~21:45 IST — **STOPPED by the lead** ("stop now, continue tomorrow"); weekly usage 57%.
- Since the previous update, **create-strutvane 0.4.0 is live** (approved), so the whole 0.4 core train is on npm with GitHub Releases. Hub#21 holds the release record.
- **0.4 acceptance from npm** (`packages/_work/_acceptance/ACCEPTANCE-2026-12-06-0.4.md`, agent-run, *(agent-reported)*): 0 blockers; CRUD, includes and CSRF 55/0; pivot permission checks 11/0 ×2; include cap OK. G-01 and most 0.3 items are fixed. Defects:
  - H-01 (M, framework): migrate writes only `belongsTo`;
  - H-02 (M, framework + ui): no many-to-many management in the admin;
  - H-03..H-08 (low): wording, duplicate-pair message, make:policy table name, `--max-time` slow, installer help text, watcher path.
- **WIP at the stop** (pushed, gate NOT run, not reviewed; see each branch's NEXT.md):
  - framework `fix/0.4.1-acceptance` 122bcd8 (H-01, H-03, H-05);
  - framework `feat/manifest-belongs-to-many` a4fda68 (H-02 manifest part);
  - hub draft RFC-0011 (hub#22).
  - ui `feat/belongs-to-many` has no commits yet.
- **Next session:**
  1. finish 0.4.1 (H-01 + lows, then H-02 with RFC-0011 accepted by the lead), gate 3×, PRs, release; then the ui release;
  2. redis#8 integration tests (needs Docker: the lead's OK to restart it);
  3. the installer catalogue rebuild;
  4. a docs/17 row for redis's cache driver;
  5. the six add-on releases (the lead's npm setup);
  6. RFC-0010.

_Previous update: 2026-12-06 ~19:30 IST — **the 0.4 core train is live on npm** (approved by the lead today; coordinator-checked with `npm view` and `gh`). Each has a GitHub Release.
- **framework 0.4.0** (framework#18, RFC-0009 relations; RFC accepted in hub#16, decision #143):
  - relations come from the model's own methods, and `migrate` writes a relation allow-list into `resources.json`;
  - pure pivot tables get no admin screen;
  - pivot writes need `update` on both parents;
  - belongsToMany includes are capped per parent;
  - framework `strutvane.compat` is now `^0.4.0`.
  - Evidence: coordinator gate 3× with Docker off (5,312 passed); CI on Linux with real Postgres and MySQL (6,058 passed). Merged on CI's real-server results by the lead's decision, because local Docker was hung.
- **The rest of the core train**, coordinator gate 3× each:
  - ui 0.4.0 (ui#13), 656 passed;
  - auth 0.4.0 (auth#18), 1,096 passed;
  - design-crisp 0.4.0 (crisp#9), 107 passed;
  - design-vivid 0.4.0 (vivid#10), 234 passed;
  - skeleton main 562a253 (skeleton#9; also fixes designs pinned at `^0.2`): 96 passed with 17 integration tests skipped ×3, plus the full integration suite 113/113 against the npm-published framework and auth 0.4.0;
  - **create-strutvane 0.4.0** (create-strutvane#12, skeleton re-vendored at 562a253), 582 passed.
- **Add-ons now accept framework 0.3 and 0.4** (`^0.3.0 || ^0.4.0`; the published versions only accepted `^0.2`), coordinator gate 3× each:
  - social-login **0.3.0** (#7), 326 passed;
  - health **0.2.0** (#7), 191 passed; its results table is now `internal` + `global`.
  - redis#8 (it replaced the framework's cache manager; fixed to register a driver) passed its gate 3× (84) but is **held**: its integration tests against a real Redis server have not run (Docker hung; CI does not run them).
- Also today: framework 0.3.2, 0.3.3 and 0.3.4, plus auth/ui/create-strutvane 0.3.1 (see the previous update).
- **Open:**
  - an acceptance run from `npm create strutvane@latest` on 0.4 (agent running);
  - the installer catalogue rebuild (the snapshot offers no add-on, same as under 0.3, G-10);
  - redis release;
  - a `docs/17` integration-map row for redis's `CacheDriverRegistryToken` driver;
  - the six add-on releases (the lead's npm setup);
  - RFC-0010;
  - restarting the hung Docker Desktop (the lead's OK).

_Previous update: 2026-12-06 ~08:00 IST — **0.3.x patch train** (coordinator-checked with `npm view` / `gh`). **Live on npm `latest` (approved by the lead 6 Dec), each with a GitHub Release:** framework **0.3.2** (framework#21: acceptance defects G-03..G-06, G-08, G-09, G-11, F-13, F-16, F-23), auth **0.3.1** (auth#16 + version #17: `auth:user:create --role --verified`, common passwords refused by default #142), ui **0.3.1** (ui#10 + #11: home after sign-in, home page links), create-strutvane **0.3.1** (create-strutvane#9: skeleton 4fd8990 vendored — `/` is the UI, full 0.3 `.env.example`, cache/queue tables follow the cache answer, `--features` help; skeleton#8). **Staged, waiting for the lead's approval:** framework **0.3.3** `7f872724-ef1f-4a64-9e2f-cc1c8f1f805a` (framework#25 = #22 transient DB errors → 503 + Retry-After, #23 `APP_ENV=testing` database commands use the test database and fail closed, #24 framework bookkeeping tables internal; plus #26 a flaky notification-log test that skipped the first release run). **Verified by the coordinator:** framework 0.3.3 gate 3× green (308 files, 5,933 passed, 26 skipped) + all 9 CI checks on #25 and #26; auth/ui/installer PR CI all green. **Docs:** the 0.3.x docs line merged (hub#19 + strutvane-docs#14, the lead's OK; 0.2 marked end of life). **Lesson:** a PR that only carries a changeset doesn't release — run `changeset version` (and bump the lockfile root) before merging into a release-enabled `main` (auth/ui needed version PRs #17/#11). **Next:** the lead approves framework 0.3.3 → GitHub Release v0.3.3; G-01 relations (framework#18) waits on RFC-0009 (hub#16); remaining acceptance items (`make:test`, auth routes in `route:list`); docs page-by-page review of old status notes + redis page; 0.4 = add-on releases (#141; the lead's npm trusted publishers + `RELEASE_ENABLED` for queue-dashboard#1, files#5, search#1, charts#2, import-export#2, log-viewer#4)._

_Previous update: 2026-12-05 evening IST — **the 0.3 train is live on npm** (approved by the lead today; `npm view … dist-tags.latest` checked by the coordinator): framework **0.3.0** (framework#14) then **0.3.1** (framework#17: the dev server serves only the UI, per-user `Cache-Control: no-store`, slow-request limits, https `APP_URL`, `make:controller`), auth **0.3.0** (auth#13, which includes the `/api` PR auth#12), ui **0.3.0** (ui#8), design-crisp **0.3.0** (#7), design-vivid **0.3.0** (#8), create-strutvane **0.3.0** (#8; skeleton re-vendored from skeleton `main` efc35f3 after skeleton#6 and #7). Every npm `gitHead` matches the PR's merge commit. GitHub Releases exist for framework v0.3.1, auth/ui/design-crisp/design-vivid/create-strutvane v0.3.0; **framework 0.3.0 has no `v0.3.0` tag or GitHub Release yet** (gitHead 36da329). **Hub:** plan "Road to 1.0" + decisions #139–#142 merged (hub#15); RFC-0009 relations is a draft (hub#16); framework#18 (relations, CI green) waits for the lead to accept RFC-0009. **Waiting on the lead's npm trusted publisher + `RELEASE_ENABLED`:** queue-dashboard#1 (0.1.0, CI green), files#5, search#1, charts#2, import-export#2, log-viewer#4 (all still `0.0.0-reserved.0` as `latest`). **0.3 acceptance from npm** (`packages/_work/_acceptance/ACCEPTANCE-2026-12-05-0.3.md`, local, agent-run): no blockers; CRUD suite 35 pass / 4 fail; 12 new defects G-01…G-12, none blocking (4 medium, 8 low by the defect list); 7 items from 0.2 still open. **In progress (agent-run, not verified):** framework `fix/0.3.2-acceptance` (0.3.2 patch), `fix/0.3.x-acceptance` in auth, ui, skeleton and create-strutvane. Stale `next` tags remain on ui, design-crisp, design-vivid (0.2.0-next.1; removing them needs the lead's 2FA). Weekly usage ~35%; the lead's cap for this run is 50%._

_Previous update: 2026-12-02 ~midday IST — **STOPPED by the lead** (office work). **Live on npm:** framework 0.2.0-next.6, auth 0.2.0-next.5, ui 0.2.0-next.3, create-strutvane 0.2.0-next.6, **social-login 0.2.0** (first plain-0.x release). **0.2 works end to end from npm.** Decisions: plain 0.x (#137); API prefix `/api` like Laravel, "but better" (#138). Session 4d9b0ca2-ae24 (a session id, not a commit) owns framework 0.3.0 (PR framework#14) and `fix/api-prefix-laravel` (skeleton/auth/ui/create-strutvane). **Add-on release PRs, all checks green, not merged (need the lead's npm trusted publishers + `RELEASE_ENABLED` on files/search/charts/import-export):** files#5, search#1, charts#2, import-export#2, log-viewer#4 (0.1.0). GitHub Releases created for every live version. **VAPT 2026-12-02:** no critical; details only in the private findings file; fixes WIP (backed up privately): framework `fix/vapt-hardening` 361b243, auth/skeleton `fix/vapt-config-auth` 5840673/a00fed8 (on top of `fix/api-prefix-laravel`). Open decision: common-password check on by default (recommended yes). Audit: hub #10._

_Previous update: 2026-12-02 ~15:25 IST — **stopped at the lead's 13% weekly cap** (this session; the other coordinator session "fork 2" keeps working on its own list). **Decisions today:** #137 plain 0.x (framework 0.3 = 0.3.0), #138 API prefix `/api` like Laravel (+ "better than Laravel" via an RFC). **framework 0.3.0:** PR framework#14 (`release/0.3-pr` ac95d8c, worktree `_work/fw-030`): main merged, macOS cwd test + a flaky test fixed, `changeset pre exit` → 0.3.0; gate 2 of 3 green at the stop (run 3 incomplete) → re-run 3x, CI, merge, the lead approves. **`/api` switch:** skeleton#6, auth#12 (also fixes the email-verify POST outside the auth API, from the VAPT), ui#8, create-strutvane#7 (all pushed, not merged; skeleton#6 macOS job re-run; auth/ui/installer need a version bump first — merging starts a release — and create-strutvane#7 must re-vendor the merged skeleton main). **Unusual-setup audit** (Claude memory `strutvane-unusual-setup-audit`): npm placeholders `0.0.0-reserved.0` as `latest` for files/logs/core/contracts/devkit/cli, undeprecated `0.0.0-stage`/v1 versions, ui stale `next` tag, a stray fork repo in the org, ~43 empty repos; the npm fixes need the lead's 2FA (commands given in chat). **VAPT** of a fresh app (fork 2): no critical, 1 high + others (private findings file); fork 2 owns the fixes except the verify-POST one._

_Previous update: 2026-12-01 ~19:40 IST (weekly usage ~94%; saved before the cap). **Live on npm today (approved by the lead):** framework **0.2.0-next.5** (acceptance-run fixes, PR framework#12: generated routes served, admin manifest + `schema.default`, SQLite referenced-table rebuild, value ranges → 422, stricter CSRF, `strut add` → latest), auth **0.2.0-next.5** (`node strut auth:user:password`, auth#11), ui **0.2.0-next.3** (form values/defaults/related records, ui#7), create-strutvane **0.2.0-next.6** (`@latest` + real commands only; printed-commands test gap closed, create-strutvane#6). **Staged, waiting for approval:** framework **0.2.0-next.6** (framework#15: real boot reason for broken relations; generated models fill `fillable` + `belongsTo`; closes framework#13). **End-to-end from npm** (`_work/_e2e/shop`): create, admin password, migrations with a relation, sign-in, CSRF 419, signatures verified ✅; the model/relation gap is what next.6 fixes. **Acceptance report** (27 defects; blockers fixed): `packages/_work/_acceptance/ACCEPTANCE-2026-12-01.md` (local). **0.3:** decided **0.3.0-next.0** (the lead); draft PR framework#14 from `release/0.3-pr` (single commit of `release/0.3`, 5,724 ×3 agent-reported) — next: merge main (next.5 + next.6), version, CI, merge. **VAPT** was interrupted by an app restart (no findings recorded yet); resume. Open decisions: common-password check on by default (recommended yes), uppercase error codes in 0.3, API prefix `/api/v1` (current) vs `/api`._

_Previous update: 2026-11-30 ~20:45 IST — **STOPPED by the lead** (weekly usage ~78%). **create-strutvane 0.2.0-next.5 is LIVE as `latest`** (approved by the lead), so the whole 0.2 core train is on npm: framework 0.2.0-next.4, auth 0.2.0-next.4, ui 0.2.0-next.2, design-crisp/vivid 0.2.0-next.1, create-strutvane 0.2.0-next.5. Stale `next` tags removed by the lead. **Not done:** the demo acceptance from `npm create strutvane@latest` (started, stopped during `npm install`; re-run it first). **framework `release/0.3`** (f3a080c, pushed): queues + mail/notifications + scheduler + cache merged on 0.2.0-next.4, plus WIP feature-interaction code; UNTESTED (gate stopped); see its NEXT.md. Docs site: portfolio design live on Vercel (https://strutvane-docs.vercel.app/) and Pages (separate session)._

_Previous update: 2026-11-30 ~19:45 IST. **Released today (approved by the lead, coordinator-verified 3x + all GitHub checks incl. macOS):** framework **0.2.0-next.4** (demo fixes, CRUD policies, #132 env/named connections, macOS path + secrets-scan fixes; PRs framework#8, #10), auth **0.2.0-next.3** (security round 2 + class policies + `install:auth`; auth#6) and **0.2.0-next.4** (finds the app database from `defineConfig` files; auth#9), ui **0.2.0-next.2** (account screens; ui#5). **Staged, waiting for approval:** create-strutvane **0.2.0-next.5** (v2 installer on skeleton `ad1fe26`, API under `/api/v1`; create-strutvane#4; coordinator gate 576 x3). **Skeleton** v2 template merged to `main` (skeleton#1; 82 x3; end-to-end suite against npm framework next.4 + auth next.4: 12/12). **npm installs the newest at once:** tooling#4 exempts `strutvane`/`create-strutvane` from min-release-age + `prefer-online` (also in the skeleton template); hub#2 flags stale `next` tags (5 to remove with the lead's 2FA). **`main` protected in 53 repos** (ruleset "Protect main": PR-only, no force-push/delete, CI required on the 13 standard-CI repos; hub#3). **Security re-reviews** (notifications, cache, queue-dashboard): no critical/high; mediums fixed on `v2/mail` 50420d5, `v2/cache` 2a7a441, `v2/queue-dashboard` 9cdb878 (details only in the private findings file). **0.3 branches** (queues, mail+notifications, scheduler, cache, queue-dashboard) pushed, not merged. **Open decision:** API prefix `/api/v1` (current, everywhere) vs `/api`. Docs theme + Vercel run in a separate session._

_Previous update: 2026-11-30 ~13:30 IST. **Personal identity back (identity-check exit 0); everything from 25–29 Nov is committed and pushed.** Public branches pushed: framework `v2/app-runtime` 5252e94, `v2/data-crud` 89367bc, `v2/env-connections` df4c3ca, `v2/queues` 3ff0241, `v2/mail` 3448f2a (mail + notifications), `v2/scheduler` 214b9e1, `v2/cache` 62c8e3f; ui `fix/demo` 379dc79; create-strutvane `release/0.2.0-next.3` de58891; skeleton `fix/tenant-role-scopes` da1b1d3; queue-dashboard `v2/queue-dashboard` 0c176a8 (new package). **Private repo only (unreleased security fixes, `scripts/backup-private.mjs`):** auth `fix/hardening-2` 8c64802, files `v2/files` bd9d573, log-viewer `v2/log-viewer` d1139fe, social-login `fix/hardening-2026-11-20` 35a9da1, import-export b401f8c, search e459dff, charts e887f5c, create-strutvane `fix/hardening-2026-11-20` 26fad80, tooling `feat/release-hygiene` ecdd069. All test numbers on these branches are *(agent-reported)* until the coordinator's 3× re-run. Working folders now live in `packages/_work/*` (see `packages/_carry/MOVE-README.md`). Session cap: 80% weekly usage. Package table: `docs/21-delivery-plan.md` §0.2._

_Previous update: 2026-11-27 ~13:05 IST. **Development-only day (the office git identity was active): nothing committed or pushed.** The work is uncommitted in `C:\personal_projects\strutvane-work\*` and `packages\skeleton`; see HANDOFF §5 (2026-11-27) and the Claude memory resume point. Earlier state (25 Nov) follows in the entries below._

_Previous update: 2026-11-25 ~20:55 IST. **Stopped at 14% weekly usage** (the lead's cap for this session: 15%). **Live today (approved by the lead):** auth 0.2.0-next.2, redis 0.2.0-next.1, health 0.2.0-next.1. **Copyright (#136):** `Copyright (c) 2026 Vishwajit Mall` + TRADEMARKS.md in the hub and on `chore/copyright-holder` in all 19 active repos (merged to main in 8; published packages take it at their next version; auth/redis/health already did). **Installer** `release/0.2.0-next.3` (1a790ae, pushed, NOT merged): macOS fix + tenant role map + copyright; the gate was 1 of 3 green; the 2 red runs were e2e tests killed mid-`npm install` by machine load — re-run 3× on a quiet machine, then merge. **Role-scope branches** pushed: skeleton `fix/tenant-role-scopes` d2ed748, create-strutvane f261703 (merged into the installer release). **Local only (security):** auth `fix/hardening-2` (in progress), create-strutvane `fix/hardening-2026-11-20`, tooling `feat/release-hygiene`. Demo blockers on framework `v2/app-runtime` and `v2/data-crud` (see their NEXT.md). Open question for the lead: the `manager` starting role's permissions._

## 1. Release status
| Item | State |
|---|---|
| npm account | unlocked since **2026-11-17 08:35 UTC**; publishing and approving still need the project lead present for 2FA |
| Current line | **0.5.x** (checked with `npm view` 2026-12-30): framework 0.5.9, auth 0.5.7, ui 0.5.2, design-crisp/vivid/strata 0.5.0, create-strutvane 0.5.7 |
| Next release | framework **0.6.0** (integration PR framework#115), auth **0.5.8** (auth#48), create-strutvane **0.5.8** (A-01, create-strutvane#44); then framework 0.6.1 and 0.7 (see the top entry) |
| Release order | framework → auth → ui → designs → create-strutvane (re-vendors the merged skeleton `main`) |
| `RELEASE_ENABLED` | true on framework, auth, ui, create-strutvane and every released add-on; any push to `main` runs the release workflow, which only stages and needs the lead's 2FA approval |

## 2. Repos and branches (`vishwajit-vm/*`)
_Checked 2026-12-20 ~23:15 IST by the coordinator's state agent: `main` head (`gh api …/commits/main`), npm `latest` + `gitHead` (`npm view`), the newest GitHub Release (`gh release list`). "npm = merge" means the npm gitHead is the `main` head shown._

| Repo | `main` | npm `latest` (GitHub Release) | Work in flight / open PRs | Verified by coordinator |
|---|---|---|---|---|
| strutvane (hub) | 926755f (hub#65, 20 Dec) | — | RFC-0027 hub#64; RFC-0025/0026 hub#60; catalogue hub#59 (CI fails); drafts hub#40, #49, #50, #18; hub#4 | — |
| strutvane-framework | 6e21c65 (framework#58) | **0.5.7**, npm = merge (v0.5.7); 0.5.6 = 74168d4, 0.5.5 = dcd5a7f | 🔧 0.5.8 `fix/0.5.8-cli-errors` 11a5599 (#59, #60, #62); issues #55, #56, #61 (0.6) | 0.5.7: 7,335 passed / 39 skipped, 3 clean runs of 4 (one load-related 503), 2026-12-20 |
| strutvane-auth | 2a09158 (auth#37) | **0.5.5**, npm = merge (v0.5.5); 0.5.4 = bf16657, 0.5.3 = fdedeac | 🔧 0.5.6 `fix/0.5.6-mysql-retry` 16c590b (#38); issues #29, #32; PR auth#27 (test cleanup) | 0.5.4: 1,289 ×3 + integration 125; 0.5.5: 1,357 ×3 + integration 162 (2026-12-20) |
| strutvane-ui | 1214046 | **0.5.0**, npm = merge (v0.5.0) | — | 988 ×3 (2026-12-13) |
| strutvane-design-crisp / -vivid | 5a7891e / 6038531 | **0.5.0** each, npm = merge (v0.5.0) | — | 110 / 237 ×3 (2026-12-13) |
| create-strutvane | 969dfbd (#24) | **0.5.5**, npm = merge (v0.5.5); 0.5.4 = 1c4261e, 0.5.3 = 784b659, 0.5.2 = 3340c9c | 🔧 #26 fix (local `fix/e2e-stack-cleanup`, not pushed); issue #25; PR #21 (test cleanup) | 0.5.5: 789 ×3, Docker e2e included (2026-12-20) |
| strutvane-skeleton (app template, not published) | 6ce501a (skeleton#21) | — (vendored into create-strutvane) | PR skeleton#17 (test cleanup) | skeleton#21: 183 ×3 + integration 21 (2026-12-20) |
| strutvane-docs | a3a6f97 (docs#24) | — (https://strutvane-docs.vercel.app/) | 🔧 docs#25 fix (local `fix/sync-keeps-repo-files`) | `npm run verify` 181/181 (2026-12-20) |
| strutvane-tooling | c7c8497 (tooling#11) | — | — | 149 ×3 (2026-12-09) |
| strutvane-npx (`strutvane`) | 4e41cc0 | **0.2.1**, npm = merge (v0.2.1) | — | — |
| strutvane-inspector | 9090eab | **0.2.1**, npm = merge (v0.2.1) | `feat/access-token` 823236e (held for RFC-0026); PR #15 (test cleanup) | — |
| strutvane-dashboards | 8004899 (dashboards#12) | **0.2.1**, npm = merge (v0.2.1, 19 Dec) | — | — |
| strutvane-observability | 7a8a89c | **0.1.2**, npm = merge (v0.1.2) | RFC-0015 hub#40 | 131 ×3 (2026-12-13) |
| strutvane-search | 92cc43e | **0.1.1**, npm = merge (v0.1.1) | PR #7 (test cleanup) | — |
| strutvane-charts | 55c9847 (charts#8) | **0.1.2**, npm = merge (v0.1.2, 15 Dec) | — | — |
| strutvane-import-export | 8aa3415 | **0.1.0**, npm = merge (v0.1.0) | PR #6 (test cleanup) | 221 ×3 (2026-12-13) |
| strutvane-log-viewer | 68149b1 | **0.1.1**, npm = merge (v0.1.1) | `feat/access-token` e684fef (held for RFC-0026) | 297 ×3 (2026-12-14) |
| strutvane-queue-dashboard | fbd6647 | **0.1.0**, npm = merge (v0.1.0) | — | 230 ×3 (2026-12-13) |
| strutvane-files | 8b028dc | `0.0.0-reserved.0` placeholder (no Release) | ⏸ npm answers 403 to the stage request; support ticket 2026-12-13 | 299 ×3 (2026-12-13) |
| strutvane-health / -redis | 8ab3684 / 9421b5d | **0.2.1** each, npm = merge (v0.2.1) | PR health#11 (test cleanup) | 191 / 84 ×3 (2026-12-13) |
| strutvane-social-login | 59284a6 | **0.3.2**, npm = merge (v0.3.2) | — | 326 ×3 (2026-12-13, 0.3.1) |
| agent-tools, activity-log, settings, comments, tags, privacy, api-explorer, backup | README only on `main` | not released | built on branches; RFCs hub#49, #50 (drafts); backup needs a PR | see the 2026-12-13 entries |
| 23 planned repos (README + LICENSE only: ai, billing, cms, sso, webhooks, workflows …) | created 2026-11-17 | — | — | — |
| core, contracts, cli, devkit | archived (moved into the framework) | deprecated on npm | — | — |

## 2a. Work in flight

**2026-12-21 ~03:45 IST (account A, stopped by the lead).** Every branch below is pushed and clean.

| Item | Branch / PR | State / next step |
|---|---|---|
| framework **0.5.8** | merged (framework#66, d4cbe72) | release run 50683749592 was running at the stop: check `npm stage list` / the run log for the staging id → the lead approves → `npm view` gitHead = d4cbe72 → GitHub Release v0.5.8 → mark the private finding fixed → RFC-0027 0.5.8 addendum (text in fw `fix/0.5.8-cli-errors-v2` NEXT.md) |
| **Strata** package | design-strata#1, `feat/strata-0.1` c6991bc (worktree `packages/_work/strata-01`) | gate 3× ✅, CI 10/10 ✅; held for the lead's visual look (light/dark, 1440/375 px, reduced motion) → merge → version PR (0.5.0) → the lead's npm trusted publisher → `RELEASE_ENABLED=true` → stage. Spec deviations: its NEXT.md (17 items) |
| Strata docs | draft hub#67, `design/strata` 600a37d (worktree `packages/_work/hub-design`) | the lead to accept RFC-0028 and ADR-0024; then plan phases C (installer default) and D (docs site) |
| tooling: `design-strata` sync target, re-sync design-crisp (5 stale synced files), a release-script guard | not started | after Strata merges |
| RFC-0027 | hub#64, `rfc/framework-056-surface` | waiting on the lead (6 questions) |

### Earlier snapshot: work in flight (stopped 2026-11-18 ~17:20 UTC; all pushed)
**Released today (live on npm, `next`):** `@strutvane/framework` 0.2.0-next.1, `@strutvane/ui` 0.2.0-next.1.

| Package | Branch | Head | State / next step |
|---|---|---|---|
| `create-strutvane` | `main` 3e279d8 (0.2.0-next.1, merged; CI failed on GitHub: Linux e2e + TruffleHog) · fix on `fix/ci-linux` | d6445c4 | fix nearly done (agent was on gate run 3); verify 3× + the Linux container e2e, merge, push → staged → approval. Replaces the accidentally published v1 0.1.0-next.0 on `next` |
| `@strutvane/auth` | `v2/native-engine` | 6393d72 (wip) | framework dev dependency now 0.2.0-next.1, `createFirstAdmin` written (#13); its tests were being written; then version + gate 3× |
| `@strutvane/framework` gaps | `v2/gaps` | 5a6cb81 | ~20 gap fixes in progress (exports, extension points, storage, `make:*`, small bugs); app-patcher tests next |
| design-crisp / design-vivid | `wip/release-prep` (both; `main` untouched) | 89638b4 / c6dc6e7 | published ui/framework, allowScripts, peer floor `^0.2.0-next.1`; crisp prod audit finding + vivid jsdom prepare script still to resolve; gate 3×, then merge to `main` |
| `@strutvane/social-login` | `v2/social-login` | 28e7025 | ✅ verified 3× by me (247), tooling synced; needs RELEASE_ENABLED + npm trusted publisher, then merge → release |
| `@strutvane/search` | `v2/search` | f06a953 | 212 tests 3× *(agent-reported)*; needs my verification + allowScripts (npm ci fails) |
| `@strutvane/health` | `v2/health` | 0477c71 | finishing (`changeset version` next), then gate |
| import-export / charts / files | `v2/<name>` | 5e7b3a7 / 9ea007f / 1ca9aff | WIP; first step for each: dev dependency → framework 0.2.0-next.1 + allowScripts so plain `npm ci` passes |
| `@strutvane/log-viewer` | `v2/log-viewer` | 8d85229 | done; waits for framework logging (`v2/logging` f3e28b8) to merge and release |
| tooling | `main` 100985b | — | ✅ verified 3× (146): 6 new library targets |

**2026-11-21 session (account A):**
- framework 0.2.0-next.2 is live.
- auth: the two high hardening items are done on local `fix/hardening-2026-11-20` da3c6f5 (agent-reported 883 + 64). **Next:** the coordinator's 3× re-run → `changeset version` → merge to auth main → stage auth 0.2.0-next.2 → the lead approves.
  - **Follow-up first:** the skeleton and installer `config/auth.ts` role maps must give tenant roles `scope: 'tenant'`, because roles without a scope are now platform roles.
- tooling: the build/stage split is verified (ecdd069). **Before syncing it,** the lead creates a GitHub environment `npm-release` (deployment branch `main` only) in every published repo and sets Environment = `npm-release` on each npm trusted publisher (steps in tooling NEXT.md).

**2026-11-20 session (account A), what's open:**
- framework **0.2.0-next.2 is STAGED**; the lead approves it on npmjs.com (it carries the `v2/gaps` work and a signed-link content-type fix).
- Security reviews of all 17 packages are done (#134). The findings and their owners are only in the private findings file. **Do first:** the auth high findings (`fix/hardening-2026-11-20`), then the release-pipeline split (tooling `feat/release-hygiene`).
- Demo blockers: framework `v2/app-runtime` 4ec741d and `v2/data-crud` 617a1d5; auth `fix/demo` b732d6d, ui `fix/demo` 4ae59a1, skeleton `fix/demo` ef0ebff.
- #132: framework `v2/env-connections` 46f7def (also the DB role and TLS safety); skeleton `feat/env-keys` c7884a9; create-strutvane `feat/env-keys` cefa433.
- Installer: `fix/macos` 2565169 (pushed; the code is done, but the gate isn't 3× green in a row because of machine load); hardening on its local branch.
- Queues: `v2/queues` ede99ea, paused by the lead; RFC-0006 is in the hub (01f1f6a).
- The lead's npm steps when asked:
  - move or remove the stale `next` tags (`create-strutvane@next` and `strutvane@next` → v1 0.1.0-next.0) and deprecate those v1 versions;
  - create the `npm-release` GitHub environment and re-bind the trusted publishers once the tooling split is ready.

**Demo acceptance (2026-11-20, agent-reported; report `C:\personal_projects\strutvane-demo\ACCEPTANCE.md`):** the demo does **not** run end to end on the published 0.2.0-next.1 packages. Of 23 steps, 9 work, 7 need a workaround and 6 fail (1 skipped). There are 10 blockers (8 on SQLite, 2 more in Docker mode), 9 major items and 14 minor ones.
Fixing on new branches, all built on framework `v2/gaps`:
- framework `v2/app-runtime`: dev/build/start on one port, the manifest, logs, commands;
- framework `v2/data-crud`: the CRUD controller on ORM models, `migrate` generating the API and UI, seeders, unique-value errors;
- auth, ui and skeleton `fix/demo`: registering auth, one API prefix `/api/v1`, policy style, integer ids, a re-runnable seeder.
DOCK-1 (in Docker on Windows, every framework command fails because folders show as owned by root) needs a decision from the lead, because the fix touches a security check.
Lesson: each package's own tests passed all of these. A cross-package CI job is needed that installs an app from every package together and runs the acceptance suites.

**Lesson (2026-11-18):** every package whose dev dependency points at an unpublished version, or that has esbuild in its tree, fails plain `npm ci`. Fix: dev dependency → the published version, plus a pinned `allowScripts` list like the framework's.

## 3. Open decisions (waiting on the project lead)
| # | Question | Coordinator's recommendation |
|---|---|---|
| 1 | Framework and the npx guard both ship a `strutvane` bin; inside an installed app `npx strutvane` runs the framework's, not the guard | drop the framework's `strutvane` bin, keep `strutvane-cli` |
| 2 | Who owns the `users` table: the skeleton's migration or auth's SQL (`CREATE TABLE IF NOT EXISTS users/sessions`)? | the skeleton owns `users`; auth ships its own tables as normal migrations (ADR-0023) |
| 3 | How the installer gets the skeleton | copy it into create-strutvane at build time from a pinned skeleton tag |
| 4 | Skeleton layout: the app lives under `template/`, with lowercase folders (`app/http/controllers`) | accept |
| 5 | Request logging (node/hono/express adapters): a framework hook, or stays in log-viewer? | framework hook; log-viewer only reads |
| 6 | `log:clear` in production | refuse without `--force` in production |
| 7 | Apps log to `storage/logs` by default instead of stdout (ADR-0022) | accept; the production Dockerfile sets `LOG_CHANNEL=stderr` |
| 8 | Catalogue manifest: one `strutvane` block with both dialects (runtime keys + `manifestVersion: 1`), or a nested `strutvane.catalogue` | nested `strutvane.catalogue` (keeps runtime keys clean) |
| 9 | Docs site: hand-fix `src/data/packages.json` drift (48 errors), or have the site read the hub's `catalogue.json` | read `catalogue.json` (one source of truth) |
| 10 | Catalogue nightly autocommit to the hub's `main` by `github-actions[bot]` (new way of pushing to main) | open a PR instead of pushing; review the first nightly run |
| 12 | `users` and `teams` are in the framework's `INTERNAL_TABLES` (security finding F-01), so they're hidden from `resources.json` and the sidebar; the skeleton expects `users` in the sidebar | keep them hidden from the generic CRUD API (F-01); auth provides its own users screen |
| 13 | The installer's first-admin seeder calls `firstAdmin` from `@strutvane/auth`, which auth v2 doesn't have (`openIdentityAdmin` in `/admin` only supports PostgreSQL + database sessions) | auth adds a driver-neutral `createFirstAdmin()` for all engines |
| 11 | `node strut upgrade` and `registry:build/watch` still ship in 0.2.0-next.0 but the docs catalogue lists them as retired | keep them in 0.2.x, mark deprecated, remove in 0.3 |

## 4. Next steps (in order; updated 2026-12-21)
1. HANDOFF §1 (state-check, identity-check).
2. framework 0.5.8: find the staging id, the lead approves, verify gitHead d4cbe72, GitHub Release v0.5.8, RFC-0027 addendum.
3. Strata: show the lead design-strata#1 in a real browser; then merge, version 0.5.0, npm trusted publisher (lead), `RELEASE_ENABLED`, stage. Then tooling sync target; then phase C (installer default, after ADR-0024 is accepted) and D (docs site).
4. framework#65 (MySQL savepoint deadlock: later statements run outside the transaction) — a data-integrity bug in released code; then #64, auth#40, create-strutvane#28 (read 0.5.8's codes), #25, docs#27.
5. The lead: hub#67 (RFC-0028, ADR-0024), RFC-0027 (hub#64), RFC-0025/0026 (hub#60), hub#59, the add-on RFC drafts (hub#40, #49, #50, #18); whether to remove 13 old unlabelled `s13-*` test containers (6–13 Dec).
6. Merge the `fix/test-cleanup` PRs one at a time and triage the Dependabot PRs.
7. files 0.1.0 when npm support answers.
8. 0.6 items (framework#55, #61) and 1.0: R1–R9 evidence per package, external audit prep.

## 5. Open security items
Tracked privately in `docs/research/2026-11-15-audit-findings.md` (git-excluded), never in this public file.

## 6. Verification log (newest first)
- 2026-12-30 ~02:20 IST: `npm view` version + gitHead for framework 0.5.9 (c9af499), auth 0.5.7, ui 0.5.2, designs 0.5.0, create-strutvane 0.5.7, and every add-on named in the top entry; `gh release view` for framework v0.5.9 and pdf, webhooks, settings, feature-flags, mail-templates v0.1.0; `gh pr view` for every PR in the top entry. Coordinator gates counted tonight: auth#48 59dd47c 1,639 ×3; ui#24 b48fa58 1,270 ×3. All other 29/30 Dec gate numbers are *(agent-reported)* (shared gate script overwritten mid-run).
- 2026-12-21: framework 0.5.8 at 3012466: gate 3× with real servers 7,399 passed / 39 skipped each; CI 9/9. auth 0.5.6 at 56d8bd9: gate 3× 1,367 each, integration 168/168, CI 10/10; live 077a441. create-strutvane#27 at e6d7db6: gate 3× green, CI 9/9. design-strata at c6991bc: gate 3× 220/220, CI 10/10.
| Date | What | Result |
|---|---|---|
| 2026-12-20 | `npm view <pkg>@<v> gitHead` for every 15–20 Dec version: framework 0.5.5 = dcd5a7f, 0.5.6 = 74168d4, 0.5.7 = 6e21c65; auth 0.5.3 = fdedeac, 0.5.4 = bf16657, 0.5.5 = 2a09158; create-strutvane 0.5.2 = 3340c9c, 0.5.3 = 784b659, 0.5.4 = 1c4261e, 0.5.5 = 969dfbd; dashboards 0.2.1 = 8004899; charts 0.1.2 = 55c9847 (each = its PR merge commit). `gh release list`: a GitHub Release exists for each. `latest` = the newest of each. `RELEASE_ENABLED=true` on all 19 published-package repos (files included) | **LIVE** (checked by the state agent) |
| 2026-12-20 | framework 0.5.7: coordinator gate 7,335 passed / 39 skipped, 3 clean runs of 4 (one run failed on a single load-related 503) | ✅ released |
| 2026-12-20 | auth 0.5.4: 1,289 ×3 + integration 125; auth 0.5.5: 1,357 ×3 + integration 162 (coordinator) | ✅ released |
| 2026-12-20 | create-strutvane 0.5.5: 789 ×3, Docker e2e included (coordinator) | ✅ released |
| 2026-12-20 | skeleton#21 (6ce501a): 183 ×3 + integration 21 (coordinator); skeleton#19 merged 6e60400 | ✅ merged |
| 2026-12-20 | docs: hub#65 (926755f) + strutvane-docs#24 (a3a6f97); `npm run verify` 181/181 (coordinator) | ✅ merged |
| 2026-12-15 → 2026-12-19 | create-strutvane 0.5.3, dashboards 0.2.1 (19 Dec), charts 0.1.2 (15 Dec) live; skeleton#16, #18 merged. Gate numbers for these are not re-recorded here | *(agent-reported)* numbers; versions checked on npm |
| 2026-12-09 | Version commits before merge: inspector 0.1.0 `npm run ci` 223 passed; dashboards 0.1.0 188 passed; observability 0.1.0 129 passed (and once more after the CHANGELOG/scan-marker fix: 129). tooling#8 149/149. | ✅ merged (observability#6 pending CI) |
| 2026-12-09 | @strutvane/observability 0.1 (`feat/observability-0.1` 53727ac, after the security fixes): coordinator `npm run ci` 3x, 129 passed each, coverage 96.41/93.33/97.43/98.04. | ✅ observability#1 held |
| 2026-12-08 | framework 0.4.1 (framework#36, merge d48abb5) staged `80130139…`: coordinator gate 3x with real Postgres/MySQL/MariaDB, 6,100 passed / 30 skipped each, coverage 96.36/90.94/97.21/97.49; PR CI 9/9 all OS. | ✅ live + Release |
| 2026-12-07 | **@strutvane/redis 0.2.0 released** (lead approved; redis#8 merged 6c4cf6f, GitHub Release v0.2.0). Coordinator re-ran `npm run ci` 3x (84/84) and `npm run test:integration` (158/158, Redis 8 ACL + TLS in Docker). skeleton#10 merged (3x 96 passed / 17 skipped + CI all OS). | ✅ |
| 2026-12-05 | 0.3 acceptance run from npm (agent-run, report local): 35 pass / 4 fail in the CRUD suite; G-01…G-12 (none blocking); fix branches started (framework `fix/0.3.2-acceptance`, app-side `fix/0.3.x-acceptance`) | agent-reported; fixes not verified |
| 2026-12-05 | Hub: plan "Road to 1.0" + decisions #139–#142 merged (hub#15, 6ab2983); RFC-0009 draft open (hub#16); framework#18 open, CI 9/9 green, held for RFC-0009 | checked with `gh pr view` |
| 2026-12-05 | GitHub Releases at the npm gitHead: framework v0.3.1 (edbfe6b), auth v0.3.0 (346b1d2), ui v0.3.0 (8655abb), design-crisp v0.3.0 (b56bc32), design-vivid v0.3.0 (28bfa8b), create-strutvane v0.3.0 (fec8d96). framework 0.3.0 (gitHead 36da329): no `v0.3.0` tag or Release | checked with `gh api` (tag → commit) |
| 2026-12-05 | `npm view … dist-tags.latest` after the lead's approval: framework **0.3.1** (0.3.0 published 14:45 UTC, 0.3.1 16:49 UTC), auth **0.3.0**, ui **0.3.0**, design-crisp **0.3.0**, design-vivid **0.3.0**, create-strutvane **0.3.0**; queue-dashboard, files, search, charts, import-export, log-viewer still `0.0.0-reserved.0` | **LIVE** (coordinator checked) |
| 2026-11-25 | Released and approved by the lead: **auth 0.2.0-next.2** (features default off, tenant `owner` separate from platform roles; 883 tests 3× verified by the coordinator), **redis 0.2.0-next.1** (two-part prefix #135, production TLS/password checks, reserved areas; 80 + 154 tests 3× verified), **health 0.2.0-next.1** (token checked first, IP buckets, wider redaction; 190 tests 3× verified). All three include the copyright change (#136). `npm-latest-check` OK | **LIVE** |
| 2026-11-25 | Decision #136 (copyright holder Vishwajit Mall, TRADEMARKS.md). Hub `main` f5de05b. `chore/copyright-holder` is pushed in all 19 active repos; fast-forwarded to `main` in agent-tools, charts, docs, files, import-export, search, skeleton and tooling. The 11 published packages merge it with their next version (a changed tarball under an existing version would fail the integrity check). The 4 archived repos are unchanged | done |
| 2026-11-25 | redis `fix/hardening-2026-11-20` ec8cd18: the 2 integration failures were out-of-date test setups (one-part prefix; no `APP_ENV`); no source change. 80 + 154 tests 3× *(agent-reported)*. The laptop went into Modern Standby 16:39–18:46 IST and caused timeouts; keep-awake is now requested | coordinator re-run pending |
| 2026-11-21 | Private backup repo `vishwajit-vm/strutvane-private` created (the lead's choice). `scripts/backup-private.mjs` pushes the 6 local-only security branches, the private findings, the Claude memory and the demo app + acceptance suite there; all public repos are already pushed | done |
| 2026-11-21 | tooling `feat/release-hygiene` ecdd069: plain `npm ci`, `npm run ci` 3× (212 passed each run) | verified; local until the lead creates the `npm-release` environments |
| 2026-11-21 | `@strutvane/framework` 0.2.0-next.2 approved by the lead; the registry has `latest` = 0.2.0-next.2 (coordinator checked) | **LIVE** |
| 2026-11-20 | `@strutvane/redis` 0.2.0-next.0 and `strutvane` 0.2.0-next.0 staged as `latest` by CI and approved by the lead; `npm i` of each installs 0.2.0-next.0 (coordinator checked) | **LIVE** |
| 2026-11-20 | redis `v2/redis` b1d0388: plain `npm ci`, `npm run ci` 3× (56 passed) + `test:integration` 3× (127 passed, real Redis); fast-forwarded to `main`; tooling sync 5a42a8a | merged |
| 2026-11-20 | npx `fix/macos` 78e8a97: plain `npm ci`, gate 3× (116 passed, 3 skipped); `npm ci --os=darwin` dry run OK; fast-forwarded to `main` | merged |
| 2026-11-19 | social-login `v2/social-login` (verified 3×, 247) fast-forwarded to `main` 1306a62 + tooling sync; release not enabled yet (needs trusted publisher + `RELEASE_ENABLED`) | merged |
| 2026-11-19 | Decision #131: pre-1.0 releases go to `latest`. The lead moved `latest` to 0.2.0-next.1 for framework, ui, auth, design-crisp, design-vivid (`npm view` confirmed); tooling 14c0922 makes future releases stage as `latest` (148 tests 3×) | done |
| 2026-11-19 | `npm view` design-crisp / design-vivid after the lead's approval | both **0.2.0-next.1** live |
| 2026-11-19 | create-strutvane `fix/ci-linux` 548044a: plain npm ci, gate 3×, prod audit; versioned 0.2.0-next.2 and merged (5fc1185) | 524 passed, 3 skipped each run |
| 2026-11-19 | design-crisp/vivid first release attempts | CI all green; staging E401 because the npm trusted publishers were saved a few minutes later; re-run requested |
| 2026-11-19 | `npm view @strutvane/auth dist-tags` after the lead's approval | `next` = **0.2.0-next.1** |
| 2026-11-19 | auth `v2/native-engine` fe4b5ef: plain npm ci, gate 3×, integration 3× on PostgreSQL 18, prod audit | 864 + 64 passed each run; audit 0; merged as 0.2.0-next.1 |
| 2026-11-19 | design-crisp ed05b5f / design-vivid 3d6dfc6: plain npm ci, gate 3×, prod audit, check-deps | 106 / 233 passed each run; audit 0; merged to `main` |
| 2026-11-18 | tooling `main` 100985b (6 new targets) 3× | 146/146 each run; pushed |
| 2026-11-18 | `npm view @strutvane/ui dist-tags` after the lead's approval | `next` = **0.2.0-next.1** |
| 2026-11-18 | social-login `v2/social-login` (allowScripts fix added by the coordinator) against published framework 0.2.0-next.1 | npm ci OK; 247 passed 3× + 1 after the fix |
| 2026-11-18 | ui `main` f747c8b (0.2.0-next.1) against published framework | npm ci OK; 499 passed 3×; prod audit 0; release workflow running |
| 2026-11-18 | create-strutvane `v2/installer` full gate (first run caught 2 real bugs: Docker-mode TLS, SIGTERM in the prod image; fixed), then 3× | 513 passed, 3 skipped, 0 failed each run; merged as 0.2.0-next.1 |
| 2026-11-18 | `npm view @strutvane/framework dist-tags` after the lead's approval | `next` = **0.2.0-next.1** (first v2 release live) |
| 2026-11-18 | framework `main` 8b896f0 (macOS test fixed to compare real paths), release run 44325605819 | all CI green (one macOS job re-run after GitHub never assigned a runner); **0.2.0-next.1 staged** with provenance |
| 2026-11-18 | framework `fix/release-0.2` f658430, full gate 3× + publint + prod audit; versioned 0.2.0-next.1; merged to `main` (d7efea4) and pushed | 3,121 passed, 17 skipped, 0 failed each run |
| 2026-11-18 | log-viewer `v2/log-viewer` 8d85229 | 163 tests 3× *(agent-reported)*; pushed |
| 2026-11-18 | tooling `feat/npx-and-app-template` d91e087 3×; merged to `main` | 144/144 each run |
| 2026-11-18 | npx `chore/tooling-sync` 10aa9b1 3×; merged to `main` | 107 passed, 3 skipped each run |
| 2026-11-18 | ui `v2/behaviour` c375f7b, full gate 3× against a framework 0.2.0-next.0 tarball (`npm install --no-save`) | 499 passed, 0 failed each run |
| 2026-11-18 | npx guard `strutvane` 1e58faf, full gate re-run by the coordinator 3×; merged to `main` | 107 passed, 3 skipped, 0 failed each run |
| 2026-11-18 | ui a9e8751, coordinator gate run 1 | 1 failed (timing-flaky debounce test under load), 495 passed; fixed in c375f7b, re-run pending |
| 2026-11-17 | framework `v2/merge-0.2` b9a23ab (both v2 branches merged, 0.2.0-next.0), full gate re-run by the coordinator 3× in a row; then fast-forwarded to `main` and pushed | 2,981 passed, 16 skipped, 0 failed each run |
| 2026-11-17 | framework release re-run (run 43790797498, `main` 1fd4885) | CI security job failed (TruffleHog flags fake test DSNs); release skipped; npm account shows no lock |
| 2026-11-17 | framework `v2/data-layer` at d8d373a (4 critical/high fixed + 5 review mediums/lows), full gate re-run by the coordinator 3× in a row with real MySQL/MariaDB/Postgres | 2,458 passed, 16 skipped, 0 failed each run; coverage 96.1/90.0/97.4/97.1 |
| 2026-11-17 | framework `v2/app-core` at 23c496e (all NEXT.md items done), full gate re-run by the coordinator 3× in a row | 1,987 passed, 14 skipped, 0 failed each run; coverage 97.0/91.8/97.0/97.9; build OK |
| 2026-11-17 | hub `main` rewritten to remove commits made with the work identity (HANDOFF §5); force-push protection restored | contributors API lists only `vishwajitvm`; state-check and identity-check OK |
| 2026-11-17 | paused for the weekly usage limit (85%) | framework `v2/data-layer` f9e505a and `v2/app-core` ef3ab03 unchanged; nothing uncommitted |
| 2026-11-16 (pause) | framework `v2/app-core` ef3ab03 and the hub pushed | pushed |
| 2026-11-16 (pause) | `scripts/state-check.mjs` before stopping | every repo committed; see the hub commit for the pause |
| 2026-11-16 | framework `v2/data-layer` pushed (f9e505a); notes scrubbed of unfixed security details before the first push | pushed |
| 2026-11-16 | ui `v2/behaviour` at 3ca9c57, full gate | 488 passed, 0 failed |
| 2026-11-16 | framework `main` 1fd4885 (fix pass), full gate with strict unhandled rejections | 1,466 passed, code rules 0 |
| 2026-11-16 | spike 20 (auth prototype) | 279 passed |
| 2026-11-15 | docs site (deployed) | 522 pages, 0 broken links, 173 tests |
