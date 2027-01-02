# 21. Delivery plan: what gets built, in what order, and when

- **As of:** 2026-11-16 (the live status dashboard in §0 is updated at every milestone; **the whole plan was re-estimated on 2026-12-31 to the lead's definition of complete, see §0.1–§0.6**; §1–§6 below are the original 16 Nov plan, kept as history)
- **Owner:** project lead (decisions) · coordinator (planning, verification, merges)
- **How to read this:**
  - §1 is the one-page overview.
  - §2 explains how the work is planned and checked.
  - §3 gives the release roadmap.
  - §4 goes package by package, with hours.
  - §5 is the exact order of the next steps.
  - §6 has the timeline in hours, days, weeks and months.
  - §7 covers risks.
  - §8 lists open decisions.
- **Estimates:**
  - Hours are **agent-hours**: the time AI agents spend building, testing, auditing, documenting and having the coordinator verify a package. They are honest estimates with about **±30% uncertainty**.
  - Calendar dates depend mainly on usage limits (§6), not on how fast the work itself goes.

---

## 0. Live status dashboard (updated 2026-12-31 — whole plan re-estimated to "complete": every package at 1.0 on npm, gates R1–R9 passed with evidence, zero known failures, LTS policy in force)

> **31 Dec re-estimate (facts checked by the coordinator on 31 Dec with `npm view`, `gh repo list`, `gh issue/pr list` and each repo's `RELEASE-READINESS.md`; tables in §0.1–§0.6):**
> - **The finish line moved.** The 13 Dec estimate (~546 h, ~50% done) measured "first 0.x release of every package". The lead's definition of complete (31 Dec) is **every package stable at 1.0, released, R1–R9 passed with evidence, zero known failures, with LTS support**. On that definition the plan is **~1,410 agent-hours, about 40% done (~570 h done, ~840 h left, ±30%)**.
> - **Live on npm today:** 34 of the 50 packages (47 catalogue + 3 designs; skeleton has no npm package). New since 30 Dec: auth **0.5.8**; activity-log, backup, feature-flags, mail-templates, media-library, notification-channels, oauth-server, pdf, privacy, settings, tags, webhooks **0.1.1**. Not on npm: files (npm 403), form-builder, workflows, translations (trusted publishers), resource-views (needs framework 0.6.0), and 11 packages not started.
> - **R1–R9 evidence is the biggest gap:** no package has all nine gates recorded. The most any live version has is 3 of 9 (tags; design-strata 0.5.0 with local/agent evidence). The framework's file is still the blank template; auth, ui, the installer and both older designs last recorded gates for 0.2.0-next (Nov). Every package still lacks R4 soak tests, and R6 needs a hub nightly ecosystem job that does not exist yet (the hub has no CI workflows).
> - **LTS is not in force:** ADR-0020 is still *Proposed*, and it was written for a monorepo, so it has to be revised for the polyrepo before it can be accepted (§0.5).
> - **Calendar (central case: 50% of the weekly allowance a week, ~50 agent-hours):** core 1.0 with LTS **~11 Mar 2027**; every built add-on at 1.0 **~23 Mar 2027**; everything at 1.0 **~29 Apr 2027**. With +30% buffer: 1 Apr / 16 Apr / 3 Jun 2027. These dates **assume the external audit is booked and starts at core code freeze (~14 Feb)**. The audit's start, length and cost are unknown.
> - **Open work today:** 106 open issues (62 titled as acceptance defects, 18 of them high or blocker) and 107 open PRs of ours across the package repos, plus 82 Dependabot PRs.

> **30 Dec ~03:30 IST snapshot (details in STATE.md, top entry):**
> - **Done (live on npm, the lead approved 29 Dec):** framework 0.5.9; oauth-server, tags, privacy, activity-log, media-library, notification-channels, pdf, webhooks, settings, feature-flags, mail-templates 0.1.0; design-strata 0.5.0. form-builder and workflows 0.1.0 merged (staging waits for the lead's npm trusted publishers, translations too).
> - **Now:** framework 0.6.0 (framework#115) → 0.6.1 acceptance fixes (#146, #149, #152, #156) → 0.7 add-on seams (RFC-0042: #121, #122, #147, #120, #123 → #150); auth 0.5.8 (auth#48); create-strutvane 0.5.8 with the MySQL fix (skeleton#28 → create-strutvane#43 → #44); add-on 0.1.1 acceptance fixes (backup, activity-log, privacy, tags, api-explorer, mail-templates, pdf, media-library, notification-channels, oauth-server).
> - **Next:** Strata as the installer default (create-strutvane#38 → skeleton#22 → #33, after the lead approves the look); add-on peer ranges and skeleton/installer on framework 0.6; resource-views 0.1.0; charts/dashboards SQL aggregates.
> - **Waiting on the lead:** npm approvals and trusted publishers; macOS CI change (tooling#18 + ruleset); Dependabot rules (`@types/node`, Fontsource 6, fast-check 5); RFC-0043/0044 (hub#112) and RFC-0045 web pages (hub#115); files npm 403.
> - **Acceptance from npm (29 Dec, agent-run):** core 96 checks, 73 pass / 19 fail (1 blocker, fixed on the A-01 PRs); add-ons 105 checks, 56 pass / 31 fail. All defects filed as issues.
>
> **29 Dec snapshot (details in STATE.md, top entry):** live since 21 Dec: framework 0.5.8, auth 0.5.6/0.5.7, ui 0.5.2, create-strutvane 0.5.6/0.5.7, redis 0.2.2, comments/backup/agent-tools/api-explorer 0.1.0. Staged or staging for the lead: oauth-server, tags, privacy, activity-log, settings, media-library, feature-flags, notification-channels, pdf 0.1.0. Built and in RFC follow-ups: webhooks, translations, form-builder, workflows, mail-templates; resource-views waits for framework 0.6.0. **Now:** framework 0.5.9 (#78 #80 #88 #103 #104 → version PR) → 0.6.0 (#76 #81 #100 #105) → add-on ranges and skeleton/installer 0.6. **Waiting on the lead:** npm approvals; trusted publishers for translations, form-builder, workflows; the files npm 403. Sections 0.1–0.4 below are as of 20–21 Dec.

This section is updated at every milestone and before every stop, together with the PDF copy. Every number comes from `STATE.md`; anything not re-run by the coordinator is marked *(agent-reported)*.

> **2026-12-28 ~12:30 IST (mid-run save; run extended to 29 Dec 04:00):** ui **0.5.2** and create-strutvane **0.5.6/0.5.7** are live. auth **0.5.7** (auth kits, `auth:recover`) is merged and staging. First releases staging as their CI finishes: design-strata **0.5.0**; api-explorer, comments, privacy, tags, backup, oauth-server, agent-tools **0.1.0**. framework **0.5.9** has three PRs left, then its version PR. Details: STATE.md.
>
> **2026-12-21 ~03:45 IST (stopped by the lead at 57% weekly):** auth **0.5.6** is live (Release v0.5.6). Framework **0.5.8** is merged and its release run was staging at the stop. **Strata**, the new official design from the lead's portfolio (decision #156 (first recorded as #150)), is started: repo created, spec + plan (≈84 agent-hours ±30%) + RFC-0028 + ADR-0024 on draft hub#67, and the package (phase B) built on design-strata#1 (gate 3× 220 tests, CI 10/10), held for the lead's visual look. Next: 0.5.8 approval, Strata release, framework#65.
> **2026-12-20 ~23:30 IST (run to the lead's 60% weekly cap):** the acceptance fixes from the 15 Dec runs are **all live on npm** (each checked with `npm view` gitHead = merge commit, each with a GitHub Release):
> - framework **0.5.5, 0.5.6, 0.5.7** (migration error messages, interrupted MySQL migrations, teams-aware generators, GRANT hints, permissions columns);
> - auth **0.5.3, 0.5.4, 0.5.5** (teams and API tokens end to end, the role map reads the framework's resource catalog, a passkey removal always leaves a way to sign in);
> - create-strutvane **0.5.3, 0.5.4, 0.5.5** (several projects on one computer in Docker mode, the 15 Dec acceptance fixes, framework `^0.5.6` / auth `^0.5.3`);
> - dashboards **0.2.1** (19 Dec) and charts **0.1.2** (15 Dec).
> - Skeleton: skeleton#19 and #21 merged (setup in a fresh clone on release day; API comment per stack). Docs: the 0.5.x pages for these versions are live (hub#65, strutvane-docs#24).
> - **Checked by the coordinator:** framework 0.5.7 7,335 passed (3 clean runs of 4; one load-related 503); auth 0.5.4 1,289 ×3 + 125 integration; auth 0.5.5 1,357 ×3 + 162 integration; create-strutvane 0.5.5 789 ×3 with Docker e2e; skeleton#21 183 ×3 + 21 integration; docs 181/181.
> - **In flight (not done):** framework 0.5.8 (CLI error codes, #59/#60/#62), auth 0.5.6 (MySQL/MariaDB deadlock retry, #38), docs#25 and create-strutvane#26 fixes.
> - **Waiting for you:** RFC-0027 (hub#64, revised), RFC-0025/0026 (hub#60), files (npm support), the add-on RFC drafts.
>
> **2026-12-14 ~00:30 (overnight, cap 65% weekly):** your Docker + MySQL app failed at `auth:migration`: fixed and live as framework **0.5.2** and launcher **0.2.1**. Two full acceptance runs (with and without Docker) then found 2 blockers and ~35 smaller defects.
> - **Staged, waiting for your approval:** framework **0.5.3**, auth **0.5.1** (MySQL/MariaDB sign-in, `.env` DB password), log-viewer **0.1.1**, charts **0.1.1**. Each passed the gate 3× and CI.
> - **Held until proven in a real app:** create-strutvane **0.5.1** (PR #18) and the skeleton Docker fixes (agent working).
>
> **2026-12-13 (stopped by the lead at 54% weekly):** **the 0.5 core train is live on npm**: framework **0.5.0 → 0.5.1**, auth, ui, design-crisp, design-vivid **0.5.0** (RFC-0011 many-to-many in the admin, RFC-0014 query aggregates, RFC-0016 admin screens, query cancel, CSRF Origin check). Also live today: inspector and dashboards **0.2.0**; the first releases of search, charts, import-export, log-viewer and queue-dashboard **0.1.0**; observability 0.1.2, health 0.2.1, redis 0.2.1, social-login 0.3.1 (all add-ons accept framework 0.4 or 0.5). Every package README was brought up to date; the framework README went from 119 KB (cut off by npm) to 23 KB.
> - **Staged, waiting for your approval:** create-strutvane **0.5.0** (skeleton and installer on the 0.5 core).
> - **Blocked:** files 0.1.0: npm answers 403 to the stage request; settings checked identical to the packages that work; npm support ticket sent 2026-12-13.
> - **Built and gated 3×, not released yet:** agent-tools, activity-log, settings, comments, tags, privacy, api-explorer, backup (each needs a PR, its RFC in the hub, and your npm setup).
>
> **2026-12-08 (stopped at 84% weekly, cap 88%):** **framework 0.4.1 is live** (approved, GitHub Release v0.4.1): it closes six acceptance issues (H-01, H-03, H-04, H-05, H-06, H-08), was reviewed on GitHub and fixed, and passed the gate 3x with real Postgres, MySQL and MariaDB (6,100 tests each). Next: the installer 0.4.1, then H-02 (RFC-0011).
>
> **2026-12-07 (stopped at 80% weekly, cap 85%):** **@strutvane/redis 0.2.0 is live** (works with framework 0.3 and 0.4). WIP, pushed, not yet gated or reviewed: framework 0.4.1 (H-01, H-03, H-04, H-05, H-08), H-06 `queue:work --max-time`, H-02 manifest (RFC-0011 reviewed, waits for acceptance), installer 0.4.1 (H-07, catalogue). Every review is now posted on GitHub and every defect has an issue.
>
> **2026-12-06 evening (stopped by the lead at 57% weekly):** **the 0.4 core train is live on npm**: framework, auth, ui, design-crisp, design-vivid and create-strutvane **0.4.0**, plus social-login **0.3.0** and health **0.2.0** (now `^0.3.0 || ^0.4.0`). Earlier today: framework 0.3.2–0.3.4 and auth/ui/installer 0.3.1. Every one has a GitHub Release.
> - **0.4 acceptance from npm:** 0 blockers; 55/0 CRUD, includes and CSRF; the pivot rules pass. Defects:
>   - H-01 (M): `migrate` writes only `belongsTo`;
>   - H-02 (M): the admin can't manage many-to-many;
>   - H-03..H-08 (low).
> - **In progress (WIP, pushed, gate not run):**
>   - framework `fix/0.4.1-acceptance` (H-01, H-03, H-05);
>   - framework `feat/manifest-belongs-to-many` (H-02);
>   - hub draft RFC-0011 (hub#22).
> - **Held:**
>   - redis#8: integration tests on a real Redis server (Docker hung);
>   - the six add-on releases (the lead's npm setup);
>   - RFC-0010;
>   - the installer catalogue rebuild.
>
> **2026-12-05 evening:** **the 0.3 train is live on npm** (approved by the lead): framework **0.3.0** then **0.3.1** (the dev server serves only the UI, per-user `Cache-Control: no-store`, slow-request limits, https `APP_URL`, `make:controller`), auth, ui, design-crisp, design-vivid and create-strutvane **0.3.0** (the installer carries skeleton `main` efc35f3, API under `/api`). GitHub Releases exist for each, except framework 0.3.0 (no tag yet). The road to 1.0 (0.4 → 0.5 → 1.0) and decisions #139–#142 are merged (hub#15); RFC-0009 relations is a draft (hub#16), and framework#18 (relations, CI green) waits for its acceptance. The **0.3 acceptance run from npm** found no blockers: 35 pass / 4 fail in the CRUD suite, 12 new non-blocking defects (G-01…G-12: relations on the parent model, the landing page after sign-in, queue commands in a fresh app, `--max-time`, typecheck and help-text items) and 8 open items from 0.2. Fixes are in progress (agent-run, not verified): framework 0.3.2 on `fix/0.3.2-acceptance`, and `fix/0.3.x-acceptance` in auth, ui, skeleton and create-strutvane. queue-dashboard#1 and the five add-on release PRs (all CI green) wait for the lead's npm trusted publishers + `RELEASE_ENABLED`. Weekly usage ~35% (cap for this run: 50%).
>
> **2026-12-02:** **0.2 works end to end from npm**: a fresh `npm create strutvane@latest` app, `node strut auth:user:password`, two migrations with a relation, `node strut migrate` (models filled automatically), admin sign-in, create/include/422/409 and CSRF 419 all pass with no hand edits. Live: framework **0.2.0-next.6**, auth **0.2.0-next.5**, ui **0.2.0-next.3**, create-strutvane **0.2.0-next.6**. Decided: **plain 0.x versioning** from now on (framework 0.3 = **0.3.0**). Framework 0.3.0 (queues, mail, notifications, scheduler, cache): version set, gate runs 1–2 green (5,742 tests, agent-reported), run 3 cut off by an app restart; uncommitted in `packages/_work/fw-03`. A professional-practices audit (~50 findings) is tracked in hub issue #10.
>
> **2026-12-01 ~19:40 IST:** live today: framework 0.2.0-next.5, auth 0.2.0-next.5, ui 0.2.0-next.3, create-strutvane 0.2.0-next.6; framework 0.2.0-next.6 staged (generated models usable end to end). 0.3 ships as 0.3.0-next.0 next (draft PR #14).
>
> **2026-11-30 ~20:45 IST, stopped:** create-strutvane 0.2.0-next.5 is live too, so the whole 0.2 core train is on npm. Next: the demo acceptance from npm, then finishing `release/0.3` (WIP, pushed, untested).
>
> **~19:45 IST:** released today: framework 0.2.0-next.4, auth 0.2.0-next.3 + next.4, ui 0.2.0-next.2; create-strutvane 0.2.0-next.5 staged (the last step before `npm create strutvane` works end to end). Skeleton v2 merged. `main` protected in 53 repos.
>
> **Earlier, ~13:30 IST:** the personal identity is back (identity-check exit 0). All the work from 25–29 Nov is now **committed and pushed**: 11 public branches on GitHub, 9 security branches in the private repo. Next: coordinator 3× gates, then merges and releases, until 80% weekly usage.
> - **Live as `latest`:** framework 0.2.0-next.2 · auth 0.2.0-next.2 · redis 0.2.0-next.1 · health 0.2.0-next.1 · ui, design-crisp, design-vivid 0.2.0-next.1 · social-login, strutvane 0.2.0-next.0.
> - **Copyright** is Vishwajit Mall (#136).

**Definitions:**
- **Built:** the code is written.
- **Tested:** the full gate passes 3× in a row (since decision #175, 31 Dec: GitHub CI on the PR is the evidence).
- **Pushed:** the work is on GitHub.
- **Merged:** it's on `main`.
- **Released:** it's on npm.
- **Docs:** the docs site describes it.
- **100% done** used to mean all six are ✅ for a 0.x release.
- **Complete (the lead's definition, 31 Dec; used from §0.1 on):** the package is **1.0 or later on npm `latest`**, all nine gates R1–R9 (doc 19) are **pass with evidence** in its `RELEASE-READINESS.md`, it has **no known failures** (no open defect issues, the acceptance runs green), and its line is covered by the **LTS support policy** (ADR-0020, once accepted).

### 0.1 Overall progress (2026-12-31 re-estimate to "complete")
| Measure | Value |
|---|---|
| **Whole plan, to "complete"** (50 packages: 47 catalogue + 3 designs; plus skeleton, LTS, the ecosystem job and the audit) | **~1,410 agent-hours: ~570 h done, ~840 h left (±30%, so ~590–1,100 h left) → about 40% done.** Day 46 of the plan (started 16 Nov 2026) |
| Why it went down from 50% | The 13 Dec estimate (~546 h) stopped at "first 0.x release". "Complete" adds 1.0 hardening for every package (R1–R9 evidence, soak tests, closing every defect), the LTS machinery, a hub ecosystem job for R6, the external audit and its fixes. The work done grew too (~275 h → ~570 h) |
| Hours done (~570 h, estimate) | ~366 h of the original plan's scope (all of 0.2 and 0.3, the 1.0 packages, the back-office set, oauth-server, feature-flags, webhooks, notification-channels, resource-views, mail-templates, workflows, form-builder, translations) + ~58 h of Strata (phases A and B of `docs/designs/strata-plan.md`) + ~150 h of work the plan never estimated (patch trains framework 0.5.1–0.5.9, auth 0.5.1–0.5.8, installer 0.5.1–0.5.7; ~25 RFCs; acceptance runs; the 0.6.0/0.7 PRs; CI fixes) *(estimate)* |
| Live on npm (checked 2026-12-31) | **34 of 50**: framework 0.5.9, auth 0.5.8, ui 0.5.2, create-strutvane 0.5.7, strutvane 0.2.1, three designs 0.5.0, 26 add-ons at 0.1.0–0.3.2. Highest version anywhere: 0.5.9; **no package is at 1.0** |
| Built, not on npm | files (npm 403), form-builder, workflows (trusted publishers), translations (trusted publisher; version PR #2 open), resource-views (needs framework 0.6.0) |
| Not started | 11: sso, mcp-server, graphql, billing, invoicing, realtime, ai, cms, browser-testing, payments, geo (repos exist, npm names hold `0.0.0-reserved.0`) |
| R1–R9 evidence | **0 of 50 packages have all nine gates.** Recorded for the live version: tags 3/9 (R1, R2, R5); activity-log, oauth-server, privacy 2/9 (R1, R5); design-strata 3/9 (R1–R3, local or agent evidence, not re-run). Everything else 0/9 for its live version. CI checks the machine-checkable parts of R1, R2, R3 and R5 on every release, but nobody has recorded them |
| Known failures | 106 open issues in the package repos (62 titled as acceptance defects, 18 high or blocker); 107 open PRs of ours; acceptance from npm on 29 Dec: core 73/96 pass, add-ons 56/105 pass *(agent-run)* |
| LTS | **Not in force.** ADR-0020 is *Proposed* (since 2026-11-14) and assumes a monorepo |
| External security audit | **Not started**; no auditor, date or budget yet |

### 0.2 Package status to 1.0 (2026-12-31)
Hours are agent-hours to "complete" (±30%). **Gates** = R1–R9 recorded as pass for the **live** version in the repo's `RELEASE-READINESS.md` (T = the file is still the blank template; S = last filled for 0.2.0-next in Nov, so stale; — = no file). "% to 1.0" is work done ÷ (done + left) for that package, rounded.

**Core train (1.0 together, with LTS)**

| Package | Live | Gates | % to 1.0 | Hours left | What's left / blocker |
|---|---|---|---|---|---|
| framework | 0.5.9 | 0/9 (T) | 70% | 95 | 0.6.0 (merge #115; stages it) → 0.6.1 (#146, #149, #152, #156) → 0.7 seams (RFC-0042: #120–#123, #147, #150); 24 acceptance issues open, 7 high (#124–#127, #129, #130, #151); ~17 add-on seam issues; parity gaps (#142: file columns, hasOne, polymorphic, nested includes; doc 20 refresh); RFC-0010 Phase B (v2 OpenAPI) before 1.0; a 1.0 API review; R1–R9 evidence (threat model, fuzzing, soak for server, queue worker and scheduler, resilience suites) |
| auth | 0.5.8 | 0/9 (S) | 75% | 25 | #51 (high: team roles and global tables), #57, #50 (framework 0.6), #32 (PR #54), #29 (PR #49), #52, #53; R1–R9 evidence; part of the external audit's scope |
| ui | 0.5.2 | 0/9 (S) | 70% | 25 | #28, #29 (add-on and platform screens unreachable), #25–#27, #30; pivot-with-columns screens (framework#129); soft-delete restore (framework#137); browser and accessibility checks; R1–R9 evidence |
| create-strutvane | 0.5.7 | 0/9 (S) | 70% | 18 | 0.5.8 MySQL fix (#43 → #44; #39 blocker); catalogue (#38), auth kits (#34), Strata default (#33); #40–#42, #45, #46, #31; R6 end-to-end as the acceptance test |
| skeleton (no npm package) | main 5df9f92 | — | 75% | 6 | #29 (high: tenancy config format), #25 (0.6), #27; PRs #24 (0.6 notes), #30 (design fonts); a readiness file |
| strutvane (npx launcher) | 0.2.1 | 0/9 (T) | 80% | 3 | R1–R9 evidence; 1.0 |
| design-crisp | 0.5.0 | 0/9 (S) | 80% | 5 | Fontsource 6 (held for a look check); conformance kit re-run; R1–R9 evidence |
| design-vivid | 0.5.0 | 0/9 (S) | 80% | 5 | #26 (layout at 1024 px); release of 0.5.1 (#25); R1–R9 evidence |
| design-strata | 0.5.0 | 3/9 (local) | 65% | 28 | Phase C (installer default: create-strutvane#38 → skeleton#22 → #33, after the lead's look), phase D (docs site in Strata, 13 h), phase E; #12; evidence PRs #11, #14, #15 |
| **Core subtotal** | | | | **210** | |

**Ecosystem work the 1.0 date needs (not one package)**

| Item | Hours left | What |
|---|---|---|
| LTS (ADR-0020) | 35 | Revise ADR-0020 for the polyrepo; once accepted: `1.x` line branches and release-from-branch in tooling, the support table (`versions.json`) and one docs build per line, the backport/forward-port flow, EOL notices in `about`/`doctor` |
| Hub ecosystem job (R6) | 20 | A nightly hub workflow that installs every package alone and all together in any order, checks that re-install is a no-op, and runs the Northwind acceptance app. *2027-01-01: the "all together, seeded order, re-install no-op" part is built (hub `ci/ecosystem-nightly`, PR open; docs/19 § "The ecosystem nightly (R6)"); still to do: each package alone, Windows/macOS, Northwind* |
| Tooling for 1.0 evidence | 10 | A canonical `test:soak` harness, `security:check`, and a script that fills `RELEASE-READINESS.md` from CI runs |
| Zero-failure acceptance runs | 20 | Fresh apps from npm (core + add-ons) at each milestone until every check passes (10 h for core, 5 + 5 for the add-on waves) |
| Docs site to 1.0 | 20 | The 1.x line, the 0.x → 1.0 upgrade guide, tested examples (12 h core, 4 + 4 add-ons) |
| External audit prep | 10 | Threat models gathered, evidence pack, scope letter |
| External audit fixes | 30 | **Unknown**; a placeholder until the audit report exists |
| Release coordination and npm hygiene | 10 | 1.0 version PRs, staging, GitHub Releases, deprecating the 50 undeprecated `0.0.0-stage` versions and the absorbed packages |
| **Ecosystem subtotal** | **155** | |

**Add-ons released as 0.x (1.0 after core 1.0, because they need `@strutvane/framework@^1.0.0` published)**

| Package | Live | Gates | % to 1.0 | Hours left | What's left / blocker |
|---|---|---|---|---|---|
| log-viewer | 0.1.1 | 0/9 (S) | 65% | 6 | #16 (Docker app: viewer can't be opened), #15; R1–R9 |
| redis | 0.2.2 | 0/9 (S) | 65% | 7 | #22 (Redis queue driver not registered); soak against a real Redis; R1–R9 |
| queue-dashboard | 0.1.0 | 0/9 | 60% | 7 | #10 (high: teams apps answer 500); R1–R9 |
| search | 0.1.2 | 0/9 (S) | 60% | 8 | #13 (high: `.for(user)` empty for a team owner), #14; R1–R9 |
| import-export | 0.1.0 | 0/9 (T) | 60% | 7 | #11 (no installer or commands); R1–R9 |
| inspector | 0.2.1 | 0/9 | 60% | 7 | #19 (high: teams apps record nothing); access token (RFC-0026); R1–R9 |
| observability | 0.1.3 | 0/9 | 60% | 8 | tracing seams (framework#43); soak; R1–R9 |
| health | 0.2.1 | 0/9 (S) | 70% | 5 | R1–R9 |
| agent-tools | 0.1.0 | 0/9 | 65% | 6 | #8 (Docker stdin); R1–R9 |
| charts | 0.1.3 | 0/9 (T) | 60% | 8 | permission naming with dashboards (#18, charts#19 on hold), #10, #20; R1–R9 |
| dashboards | 0.2.2 | 0/9 (T) | 60% | 7 | #13 (permission naming), #20, #21; R1–R9 |
| activity-log | 0.1.1 | 2/9 | 65% | 6 | #14 (high: teams apps record nothing), #15; R2–R4, R6–R9 |
| settings | 0.1.1 | 0/9 | 65% | 6 | #13; R1–R9 |
| media-library | 0.1.1 | 0/9 | 60% | 8 | #14 (high: thumbnails stay pending), #15, #16; R1–R9 |
| tags | 0.1.1 | 3/9 | 70% | 4 | #17 (table clash check); R3, R4, R6–R9 |
| comments | 0.1.0 | 0/9 | 60% | 6 | #10 (high: teams apps answer 503), #11; R1–R9 |
| pdf | 0.1.1 | 0/9 | 65% | 6 | R1–R9 |
| privacy | 0.1.1 | 2/9 | 65% | 6 | #15, #16; R2–R4, R6–R9 |
| backup | 0.1.1 | 0/9 | 60% | 7 | restore-drill soak; R1–R9 |
| api-explorer | 0.1.0 (0.1.1 merged, not live) | 0/9 | 65% | 5 | 0.1.1 staging; #11 (high: 404 for a permitted admin), #12; R1–R9 |
| social-login | 0.3.2 | 0/9 (S) | 70% | 6 | #18; social accounts binding (RFC-0025); R1–R9 |
| oauth-server | 0.1.1 | 2/9 | 55% | 12 | security-heavy surface (threat model, fuzzing, audit scope); R2–R4, R6–R9 |
| feature-flags | 0.1.1 | 0/9 | 65% | 5 | R1–R9 |
| webhooks | 0.1.1 | 0/9 | 65% | 7 | #13; outgoing-request soak; R1–R9 |
| notification-channels | 0.1.1 | 0/9 | 50% | 12 | WhatsApp (in the catalogue, deferred from 0.1); R1–R9 |
| mail-templates | 0.1.1 | 0/9 | 65% | 6 | R1–R9 |
| **Subtotal (26)** | | | | **178** | Teams-app failures in 8 add-ons share one framework fix (framework#151, skeleton#29) |

**Add-ons built, not on npm**

| Package | Live | Gates | % to 1.0 | Hours left | What's left / blocker |
|---|---|---|---|---|---|
| files | — (`0.0.0-reserved.0`) | 0/9 (T) | 60% | 6 | **npm answers 403 to staging** (support ticket since 13 Dec); then R1–R9 |
| form-builder | — | 0/9 | 45% | 14 | **the lead's npm trusted publisher** (0.1.0 merged); tenant custom fields (in the catalogue, not in 0.1); R1–R9 |
| workflows | — | 0/9 | 45% | 14 | **trusted publisher** (0.1.0 merged); durable runner still `@experimental`; R1–R9 |
| translations | — | 0/9 (T) | 55% | 6 | **trusted publisher**; version PR #2; R1–R9 |
| resource-views | — | — | 50% | 7 | **needs framework 0.6.0 on npm**; package PR #1; R1–R9 |
| **Subtotal (5)** | | | | **47** | |

**Add-ons not started** (build hours = the 16 Nov estimate ×1.3, because every 0.1 add-on in December needed RFC follow-ups and a 0.1.1 fix round; plus 4–8 h of 1.0 hardening each)

| Package | Hours left | Note |
|---|---|---|
| sso | 31 | RFC-0044 draft (hub#112); needs auth changes; security-heavy |
| billing | 34 | |
| cms | 32 | |
| realtime | 24 | RFC-0043 draft (hub#112); soak-heavy |
| payments | 24 | |
| graphql | 22 | |
| invoicing | 22 | |
| ai | 22 | |
| mcp-server | 15 | |
| geo | 14 | |
| browser-testing | 13 | |
| **Subtotal (11)** | **253** | |

**Totals:** core 210 + ecosystem 155 + released add-ons 178 + built add-ons 47 + new add-ons 253 = **843 h left** (±30%: ~590–1,100 h). With ~570 h done, the plan is **~1,410 h, about 40% done**.

### 0.3 ⏭ Next (in order; updated 2026-12-31)
| Order | Item |
|---|---|
| 1 | Your npm approvals (api-explorer 0.1.1 and any other staged ids); trusted publishers for form-builder, workflows, translations, then re-run their release runs |
| 2 | framework 0.6.0 (merge #115) → you approve → Release; then 0.6.1 (#146, #149, #152, #156); then resource-views 0.1.0, add-on peer ranges, skeleton/installer on 0.6 |
| 3 | The 18 high/blocker acceptance issues first: create-strutvane 0.5.8 (#43 → #44), framework#151 + skeleton#29 (fixes the teams-app failures in 8 add-ons), framework #124–#127, #129, #130, auth#51 |
| 4 | Start the 1.0 machinery in parallel: revised ADR-0020 draft, tooling soak harness + readiness script, the hub nightly ecosystem job |
| 5 | Strata as the installer default (create-strutvane#38 → skeleton#22 → #33, after your look) |
| 6 | framework 0.7 (RFC-0042 PRs), then the rest of the core issues and parity gaps; core R1–R9 evidence → **core code freeze → external audit** |
| 7 | During the audit: add-on 1.0 hardening; after core 1.0: add-on 1.0 releases; then the 11 new add-ons in the order of §2.1 (sso, billing first) |

### 0.4 Release timeline (re-estimated 2026-12-31)
Dates count from 1 Jan 2027. **Pace** = agent-hours a week, set by the share of the weekly allowance the lead allows (planning rate: ~1 agent-hour per 1% of the weekly allowance; §0.6). The audit is assumed to start the day the core code freezes and to take 3 weeks (4 weeks in the buffer columns); its fixes are the 30 h placeholder.

| Milestone | Hours (cumulative) | 30%/week (~30 h) | **50%/week (~50 h)** | 70%/week (~70 h) | 50% with +30% buffer |
|---|---|---|---|---|---|
| ✅ 0.2 / 0.3 / 0.4 / 0.5 trains | done | 2 Dec / 5 Dec / 6 Dec / 13 Dec 2026 | | | |
| framework 0.6.0 | in the queue | early Jan 2027 | early Jan 2027 | early Jan 2027 | — |
| Core code freeze (audit starts) | 313 | 15 Mar 2027 | **14 Feb 2027** | 1 Feb 2027 | 27 Feb 2027 |
| **Core 1.0 with LTS in force** (framework, auth, ui, installer, skeleton, npx, three designs) | 343 + audit | 12 Apr 2027 | **11 Mar 2027** | 25 Feb 2027 | 1 Apr 2027 |
| **Every built add-on at 1.0** (26 released + files, form-builder, workflows, translations, resource-views) | 579 | 16 May 2027 | **23 Mar 2027** | 4 Mar 2027 | 16 Apr 2027 |
| **Everything at 1.0** (the 11 new add-ons built and at 1.0) | 843 | 17 Jul 2027 | **29 Apr 2027** | 26 Mar 2027 | 3 Jun 2027 |
| Everything, +30% buffer | 1,096 | 14 Sep 2027 | 3 Jun 2027 | 21 Apr 2027 | — |

**Planning pace (the lead, 1 Jan 2027: "more than 30%, probably less than 50%, sometimes 50%"): plan at ~40%/week (~40 h).** At that pace: core code freeze **~24 Feb**, core 1.0 with LTS **~23 Mar**, every built add-on at 1.0 **~11 Apr**, everything at 1.0 **~28 May 2027** (same ±30% and audit assumptions; a week at 50% pulls these in, a week at 30% pushes them out).

**The external audit is the one real unknown.** If the auditor can't start at core freeze, core 1.0 and every add-on 1.0 move by the same delay (add-ons wait for the published framework 1.0); the add-on hardening itself keeps going. A longer audit or a large fix list moves them further.

### 0.5 What the lead must do, and by when (for the 40% planning dates to hold)
| By | What | Why |
|---|---|---|
| **2 Jan** | Approve the staged npm versions (api-explorer 0.1.1 and any others); set the npm trusted publishers for form-builder, workflows, translations | 4 packages can't release without them |
| **3 Jan** | Choose the weekly pace for Jan–Apr (30%, 50% or 70% of the weekly allowance) | Every date in §0.4 depends on it |
| **7 Jan** | Look at Strata (screenshots) and say yes or what to change | The installer default chain waits for it |
| **7 Jan** | Follow up the npm support ticket for files (403 since 13 Dec) | files can't release; no workaround on our side |
| **10 Jan** | **LTS:** accept a revised ADR-0020: support lengths (the plan says Laravel's 18 months of bug fixes and 24 months of security fixes from 1.0), which packages get LTS (proposal: everything on the 1.x train), `1.x` line branches. **Revised draft: [ADR-0025](adr/0025-lts-and-release-lines-for-the-polyrepo.md) (Proposed, 1 Jan 2027), awaiting your decision** | LTS is part of "complete"; the machinery takes ~35 h and must exist before core 1.0. The current text assumes a monorepo, which the ecosystem never moved to |
| **15 Jan** | **Book the external security auditor**: scope (framework incl. tenancy/RLS, auth, installer, ui), budget, start date ≈ 14 Feb (≈ 1 Feb at 70%, ≈ 15 Mar at 30%) | Auditors usually need weeks of notice *(unverified)*; a late booking moves every 1.0 date |
| **15 Jan** | **Freeze the 1.0 scope:** which doc 20 parity rows (P1–P3) and catalogue features must be in 1.0 (e.g. framework#142 polymorphic relations, notification-channels WhatsApp, form-builder custom fields, the workflows durable runner); whether RFC-0045 `pages` (not one of the 47) counts — this estimate leaves it out | Without a freeze, "complete" keeps moving |
| **31 Jan** | Accept or change RFC-0043 realtime and RFC-0044 SSO (hub#112) | The new add-on wave starts in February |
| Daily | Approve staged versions in one batch (2FA): ~50 1.0 releases plus patches by May | Releases wait for your 2FA |
| Before core 1.0 | npm clean-up with 2FA: deprecate the 50 undeprecated `0.0.0-stage` versions and the absorbed packages (commands prepared by the coordinator); decide on the trademark clearance (doc 03, pending) before a public 1.0 | R8 release hygiene; a 1.0 launch draws attention to the name |
| If release runs keep waiting for macOS | Decide on a paid larger macOS runner or a self-hosted Mac | Release runs still need a macOS job (bottlenecks note §2) |

### 0.6 How this estimate was made
- **Facts checked on 2026-12-31:** `npm view` for all 50 packages (versions and publish dates), `gh repo list` (all 50 package repos plus skeleton exist), each repo's open issues and PRs, and each repo's `RELEASE-READINESS.md` through the GitHub API.
- **Pace, measured from npm publish dates and STATE/HANDOFF:** 16 Nov–13 Dec, ~275 plan-hours in ~3.9 weeks (~70 h a week). 13–31 Dec, 84 versions published (21 of them first releases), 12 new add-ons built to 0.1 and Strata built to 0.5: ~255–305 plan-hours in ~2.6 weeks (~100–115 h a week). Both periods ran at roughly 85% of the weekly allowance *(approximate, from the caps and stop notes in HANDOFF §5; usage was not measured per week)*. That is ~0.8 h and ~1.3 h per 1% of the weekly allowance. **Planning rate: ~1 agent-hour per 1%** (30% → ~30 h a week, 50% → ~50 h, 70% → ~70 h), because 1.0 hardening waits more on CI, reviews and 2FA than building did.
- **Per-package hours:** open issues × ~0.5–1 h, plus R3 (threat model, attack tests, fuzzing) 1.5–3 h, R4 (resilience suite, soak) 1–3 h, R7 (docs with tested examples) 1–2 h, R8/R9 ~1 h, plus the catalogue features still missing. New add-ons: the 16 Nov build estimate ×1.3, plus 4–8 h of hardening.
- **Not verified:** the staging ids waiting on npm (`npm stage list` not run); whether the absorbed packages (core, contracts, cli, devkit, logs) are already deprecated; weekly usage per week; the "done" hours (an estimate, not a measurement); whether oauth-server's "milestone A" (28 Dec) leaves a milestone B; any auditor's lead time, length or cost.
- **The 16 Nov plan (§1, §4, §6) is kept below as history.** Its dates (1.0 in Feb 2027, everything in Mar–Apr 2027 at ~35 h a week) measured first 0.x releases, not "complete".

---

## 1. Overview

**Strutvane** is an MIT TypeScript framework that works like Laravel: `npm create strutvane@latest my-app` asks what you need, sets everything up (database, auth, admin UI), and `node strut migrate` turns a migration file into a working, secured API and admin screens.

| Release | What users get | Agent-hours | Earliest date | Date with buffer |
|---|---|---|---|---|
| **0.2: the full flow** | installer → migrate → API + admin UI, auth with every sign-in method, Crisp and Vivid designs | ~84 | **3 Dec 2026** | **8 Dec 2026** |
| **0.3: background work** | queues, mail, notifications, scheduler, cache, Redis, social login, AI-assistant setup | ~60 | 15 Dec 2026 | 24 Dec 2026 |
| **1.0: production-ready** | files (S3), search, import/export, inspector, monitoring, health, charts, dashboards, plus an external security audit | ~82 + audit | 1 Jan 2027 (audit +2–4 weeks) | **Feb 2027** |
| 1.x: back-office | activity log, settings, media library, tags, comments, PDF, GDPR tools, backups, API explorer | ~62 | 13 Jan 2027 | Feb 2027 |
| 1.x: identity and integrations | SSO, OAuth server, MCP server, feature flags, webhooks, GraphQL | ~67 | 26 Jan 2027 | Feb–Mar 2027 |
| 1.x: money and realtime | billing, invoicing, realtime, notification channels, boards/calendar, mail templates | ~73 | 10 Feb 2027 | Mar 2027 |
| 1.x: content, AI and automation | AI, workflows, translations, form builder, CMS, browser testing | ~96 | 1 Mar 2027 | Mar–Apr 2027 |
| 1.x: on demand | payments, maps (geo) | ~22 | 6 Mar 2027 | **Apr 2027** |
| **Everything (47 packages + 2 designs)** | | **~546** | **6 Mar 2027 (110 days)** | **8 Apr 2027 (~143 days)** |

The dates assume the current plan: about **35 agent-hours a week**, using the weekly limit fully each week. See §6 for other paces.

> **Superseded on 2026-12-31** by §0.4: this table measured first 0.x releases. To "complete" (every package 1.0, R1–R9 with evidence, LTS) the plan is ~1,410 agent-hours, and everything reaches 1.0 around 29 Apr 2027 at 50% of the weekly allowance a week (3 Jun 2027 with buffer).

---

## 2. How the plan works

### 2.1 Order of work: the priority rule (doc 18 §10)
1. What **every app needs on day one**: framework, auth, ui, the installer.
2. What the **installer asks about**: designs, Redis, social login, agent tools.
3. What a **B2B back office needs in its first week**: files, search, import/export, activity log, settings.
4. What the **first enterprise customer asks for**: SSO, audit, billing.

### 2.2 How each package is built
1. **Design first:**
   - the blueprint (doc 18);
   - the Laravel parity matrix (doc 20);
   - the decisions file (`spikes/CONSISTENCY-2026-11-15.md`, 129 decisions);
   - accepted ADRs.
2. **Prototype (spike)** for anything risky, then an **adversarial audit** that attacks it, fixes it and adds a regression test for each class of bug.
3. **Port into the real package** on a branch. Every package must pass the **production gates R1–R9** (doc 19):
   - strict TypeScript;
   - tests green 3 times in a row under load;
   - coverage ≥ 90/90/85/90;
   - attack tests and fuzzing;
   - no leaks;
   - package checks (publint, attw, contents);
   - docs;
   - staged npm release.
4. **The coordinator re-runs every check itself.** An agent's report is never accepted on its own.
5. **Merge into `main` in release order**, framework first. The release workflow then **stages** the version on npm. The project lead approves it with 2FA, and only then does it go live.
6. **Docs are the spec.** The live docs (https://strutvane-docs.vercel.app/) describe what the code must do. Any difference is a bug, fixed either in the code or through a recorded decision.

### 2.3 How the work is run
- Several AI agents work **in parallel**, each on its own package and branch, so they never edit the same files.
- They **commit in small green steps** and **push their branch** after each one, so nothing lives only on one computer.
- **Usage limits are watched:** work runs until about 85% of the 5-hour limit, then every agent commits, every repo is pushed, and a resume point is saved.

---

## 3. Release roadmap

### 0.2: the full flow (target: December 2026)
**Goal:**
- `npm create strutvane@latest my-app`, then `cd my-app`, then `npm run dev` works;
- `node strut make:migration create_posts_table --seeder`, then `node strut migrate`, gives a working, secured CRUD API and admin screens with a sidebar entry;
- sign-in uses Strutvane's own engine.

**Exit criteria:**
- every core package passes R1–R9;
- the Northwind demo app is rebuilt with the installer as the acceptance test;
- the live docs have no "Coming in 0.2" labels left for shipped features;
- the core train is released together as `0.2.0-next.N`, then `0.2.0`.

### 0.3: background work (target: late December 2026)
Queues, mail drivers, notifications (with an in-app bell), scheduler, cache, Redis, queue dashboard, social login, agent tools.

### The road to 1.0: 0.4 and 0.5 (2026-12-05; steps and four points decided, decisions #139–#142)

This plan was written with 0.2 → 0.3 → 1.0. Plain 0.x versions (decision #137: "the next feature set 0.4.0, 1.0.0 when production-ready") leave room for steps between 0.3 and 1.0. The lead: "0.4 or 1.0, whatever". So **1.0 stays the target**, and 0.4 (and 0.5 if needed) are the steps on the way. Everything below is taken from this plan or the documents it points to; nothing is new scope.

**Decided by the lead on 2026-12-05:**
- **#139:** the road is 0.4 → 0.5 → 1.0; 0.5 stays a separate release.
- **#140:** every approved 0.x release goes to npm `latest`; R1–R9 are the bar for 1.0 and stay binding for it (doc 19 "The rule" amended).
- **#141:** the add-ons already built release during 0.4: files, search, charts, import-export, log-viewer, queue-dashboard (item 0.4-6).
- **#142:** new apps check for common passwords by default, and an app can turn it off (item 0.4-8).

**Still open (for the lead):**
1. agent-tools: build it in 0.4, or later (item 0.4-3)?
2. F-27: do accounts made with `auth:user:create` count as verified, or must password sign-in wait for the email proof when `emailVerification: true` (item 0.4-2)?
3. #138 API versions: *(answered 2026-12-28, #161: Phase A in 0.6)*
4. Refresh doc 20 against the code (item 0.4-4)?
5. Is Feb 2027 (§1, §6.2) still the 1.0 date?

**Where we start (checked 2026-12-05):** framework **0.3.0** is `latest` on npm (queues, mail, notifications, scheduler, cache; PR framework#14). The add-ons queue-dashboard, agent-tools, files, search, charts, import-export and log-viewer still show the `0.0.0-reserved.0` placeholder as `latest`; release PRs files#5, search#1, charts#2, import-export#2 and log-viewer#4 are open.

**What 1.0 needs (the finish line):**

| # | Requirement | Source |
|---|---|---|
| 1 | Files, search, import/export, inspector, observability, health, charts, dashboards | §3 "1.0", §4.3, doc 18 §10 phase 3 |
| 2 | An external security audit by people (2–4 weeks, in parallel), with its prep: threat models and an evidence pack | §3 "1.0", §4.3 order 4 |
| 3 | Every published package passes R1–R9 with evidence in its `RELEASE-READINESS.md` | doc 19 "The rule" and "Gates"; decision #140 |
| 4 | Every Laravel parity row for P1, P2 and P3 is ✅ in a package, not only in a spike | doc 20 "How this is used" (the matrix still shows its 2026-11-15 statuses) |
| 5 | Nothing left from 0.3: queue-dashboard, agent-tools, integration + docs | §4.2 orders 3–4 |
| 6 | The acceptance run passes with no defects: F-11 and F-13 to F-27 are still open (F-01 to F-10 are fixed) | `packages/_work/_acceptance/ACCEPTANCE-2026-12-01.md` (local); §3 "0.2" exit criteria (demo app as the acceptance test) |
| 7 | The docs describe what ships; no "Coming in" markers | doc 19 R7; §2.2 item 6 |
| 8 | Laravel's support policy starts: 18 months of bug fixes, 24 months of security fixes | §3 "1.0" |

**The split** (steps decided, #139; the order follows §2.1's priority rule: day-one needs first, then what the installer asks about, then the B2B back office):

**0.4: the core works without surprises.** It finishes what an app needs on day one and what the installer asks about.

| Item | What | Package | Source |
|---|---|---|---|
| 0.4-1 | Acceptance items owned by the framework: **F-11** relations from model methods (named hasMany, belongsToMany in `resources.json` and `?include=`, no sidebar entry for pivot tables), F-13 `migrate:status` drift, F-14 factory `sequence`/`recycle()`, F-15 32-bit `integer` bounds, F-16 `filter[field]=` shorthand, F-18 slug binding, F-20/F-21 policy templates, F-22 stale CLI wording and missing `make:controller`/`make:request`, F-23 factory template typecheck, F-24 v1 `make:test`/`make:resource`, F-25 a way to migrate the testing database | framework | acceptance report §F-11 to §F-25 |
| 0.4-2 | Acceptance items in the other packages: F-17 full app opens on a placeholder page, F-25 test setup (skeleton/installer), F-19 related records on detail pages (ui), F-26 `auth:user:create` flags and `sv` usage line, F-27 unverified sign-in (auth; intent still open) | skeleton, create-strutvane, ui, auth | acceptance report §F-17, §F-19, §F-25 to §F-27 |
| 0.4-3 | The rest of 0.3: agent-tools (the installer asks about it; timing still open), 0.3 integration + docs. The queue-dashboard release is in 0.4-6 | agent-tools, docs | §4.2 orders 3–4; §0.3 item 3; doc 18 §10 phase 2 |
| 0.4-4 | *(still open)* Check doc 20 against the code: tick every P1/P2 row that is done in a package, and schedule the rest into 0.4 or 0.5 (for example observers, `replicate()`, strict mode, API resources, polymorphic and through relations are still marked 🆕/🟡 there) | hub doc 20, framework | doc 20 "How this is used" |
| 0.4-5 | *(moved, decision #161)* API versions side by side, OpenAPI per version, `Deprecation`/`Sunset` headers: RFC-0010 accepted 2026-12-28; Phase A in 0.6, Phase B (v2 OpenAPI, own RFC + ADR) before 1.0, Phase C in 0.6 if capacity allows | hub RFC, framework | decisions #138, #161 |
| 0.4-6 | **Decided (#141):** first releases of the add-ons that are already built: files, search, charts, import-export, log-viewer, queue-dashboard (it needed framework 0.3.0, now live). PRs open for the first five; each needs its npm trusted publisher + `RELEASE_ENABLED` from the lead | each add-on | decision #141; §0.3 item 3; §4.2 order 3; §4.3 orders 1–2; hub issue #10 |
| 0.4-7 | Release practices: plain 0.x in every repo, deprecate placeholders and the absorbed packages, tags + GitHub Releases | all repos | §0.3 items 2 and 4; hub issue #10 |
| 0.4-8 | **Decided (#142):** new apps check for common passwords by default; an app can turn it off in its auth config | auth, skeleton | decision #142; #61 |

**0.5: data and ops** (a separate release, #139; the rest of §4.3, then the audit):

| Item | What | Source |
|---|---|---|
| 0.5-1 | dashboards (7 h), inspector (10 h), observability (10 h) | §4.3 orders 2–3 |
| 0.5-2 | Doc 20 rows that 0.4-4 schedules here | doc 20 |
| 0.5-3 | R1–R9 evidence for every package in the 1.0 set; security audit prep (6 h); integration + docs (8 h) | doc 19; §4.3 order 4 |
| 0.5-4 | External security audit, then fixes | §3 "1.0" |

**1.0.0** is released when every row of "What 1.0 needs" is done, with R1–R9 evidence for each package (#140). The 1.x releases (§4.4) follow unchanged.

**Hours:** the plan estimates only part of this: queue-dashboard 7 and agent-tools 6 (§4.2; queue-dashboard is partly built), and 82 + the audit for the 1.0 packages (§4.3; files, search, charts, import-export and health are already built). The acceptance items, the doc 20 check and the #138 RFC have no estimate in the plan yet.

### 1.0: production-ready (target: Q1 2027)
Files, search, import/export, inspector, observability, health, charts, dashboards. Before 1.0 there is an **external security audit by people**, which takes 2–4 weeks in parallel. 1.0 starts Laravel's support policy: 18 months of bug fixes and 24 months of security fixes.

### 1.x releases (Q1–Q2 2027)
Back-office, identity, money, content/AI and on-demand packages, each released when ready.

---

## 4. Package by package

The **Order** column is the order the coordinator takes packages in. **Depends on** shows what must be ready first.

### 4.1 Release 0.2 (~84 agent-hours)
| Order | Package | What it does | Status (16 Nov) | Hours left | Depends on |
|---|---|---|---|---|---|
| 1 | framework: core consolidation + audits | kernel, CLI, devkit, contracts in one package; 4 audits, fix pass | ✅ **done**, on `main` as 0.1.0-next.1 (1,466 tests) | 0 | — |
| 2 | auth v2 | Strutvane's own sign-in engine: password, email link, 2FA, passkeys, tokens, teams, impersonation | 🔄 finishing | 4 | framework |
| 2 | ui v2 | behaviour-only admin UI, plus the Design contract and conformance kit | 🔄 finishing | 4 | framework |
| 2 | create-strutvane v2 | the installer: questions, own DB server, Docker mode, catalogue | 🔄 finishing | 3 | — |
| 3 | framework: database layer | own ORM (MySQL default, MariaDB, PostgreSQL, SQLite), migration-first schema, `migrate`, seeding, the migration sandbox | 🔄 building | 18 | framework |
| 3 | framework: app core | `Application.configure()`, routing, controllers, the security kit, every Laravel-style command, facades | 🔄 building | 14 | framework |
| 3 | design-crisp (default) | the clean, business-first design | 🔄 building | 5 | ui v2 |
| 3 | design-vivid | the colourful dashboard design | 🔄 building | 4 | ui v2 |
| 4 | framework: logging fold-in | Laravel-style log channels (ADR-0022) moved into the framework | ⏳ ready to move (573 tests) | 4 | app core |
| 4 | log-viewer | the logs screen, split out of `@strutvane/logs` | ⏳ next | 4 | logging fold-in |
| 4 | framework: package installers | `node strut install:<x>` sets up config, `.env`, migrations, routes and screens | ⏳ next | 8 | app core + database |
| 5 | strutvane-skeleton | the app template repo (like `laravel/laravel`) | ⏳ next | 4 | app core |
| 5 | package catalogue | the format for 100+ packages, plus the index builder and CI | ✅ prototype done | 3 | — |
| 5 | `strutvane` (npx guard) | safe `npx strutvane` outside a project | ⏳ next | 1 | — |
| 6 | acceptance + release | demo app end to end, security review, docs, versions, npm staging | ⏳ last | 8 | all of the above |

### 4.2 Release 0.3 (~60 agent-hours)
| Order | Package | What it does | Hours |
|---|---|---|---|
| 1 | framework: queues | jobs, chains, batches, unique jobs, retries, outbox | 10 |
| 2 | framework: notifications | mail, database, broadcast channels, plus the ui bell | 6 |
| 2 | framework: mail drivers | SMTP, Resend, Postmark, SES, failover, preview | 5 |
| 2 | framework: scheduler | cron, no overlap, one server | 4 |
| 2 | framework: cache | stores, locks, `flexible`, `memo` | 4 |
| 3 | redis | Redis/Valkey for cache, queue, locks, sessions, limits | 6 |
| 3 | queue-dashboard | jobs, failures, throughput, schedule view | 7 |
| 3 | social-login | Google, Microsoft, GitHub, Apple | 6 |
| 3 | agent-tools | AGENTS.md, skills, local MCP docs server | 6 |
| 4 | integration + docs | | 6 |

### 4.3 Release 1.0 (~82 agent-hours + external audit)
| Order | Package | What it does | Hours |
|---|---|---|---|
| 1 | files | S3/Azure disks, resumable uploads, virus scan, quotas | 10 |
| 1 | charts | KPI and chart widgets with privacy-safe aggregates (prototype done) | 8 |
| 2 | dashboards | home page and per-user dashboards | 7 |
| 2 | search | Meilisearch/Typesense, queued indexing | 9 |
| 2 | import-export | CSV/XLSX import with mapping and dry run | 10 |
| 3 | inspector | dev recorder (requests, queries, jobs, mail) | 10 |
| 3 | observability | OpenTelemetry + metrics dashboard | 10 |
| 3 | health | scheduled checks, history, alerts | 4 |
| 4 | security audit prep | threat models, evidence pack | 6 |
| 4 | integration + docs | | 8 |

### 4.4 1.x releases (~320 agent-hours)
| Release | Package | Hours |
|---|---|---|
| **Back-office (~62)** | media-library | 10 |
| | activity-log | 7 |
| | settings | 7 |
| | pdf | 7 |
| | privacy (GDPR) | 7 |
| | backup | 7 |
| | comments | 6 |
| | tags | 3 |
| | api-explorer | 3 |
| | docs | 5 |
| **Identity and integrations (~67)** | sso (SAML/OIDC + SCIM) | 18 |
| | oauth-server | 12 |
| | graphql | 12 |
| | mcp-server | 7 |
| | feature-flags | 6 |
| | webhooks | 6 |
| | docs | 6 |
| **Money and realtime (~73)** | billing | 20 |
| | invoicing | 12 |
| | realtime | 12 |
| | notification-channels | 10 |
| | resource-views (boards/calendar) | 7 |
| | mail-templates | 6 |
| | docs | 6 |
| **Content, AI and automation (~96)** | workflows | 20 |
| | form-builder | 20 |
| | cms | 20 |
| | ai | 12 |
| | translations | 10 |
| | browser-testing | 7 |
| | docs | 7 |
| **On demand (~22)** | payments | 12 |
| | geo | 7 |
| | docs | 3 |

---

## 5. What gets taken next, in order

1. **Now:** finish auth v2, ui v2 and create-strutvane v2, then verify them and merge into `main` in this order: auth, ui, installer.
2. **Now:** framework database layer and app core (in parallel). Merge both once verified, and run a combined check.
3. **Now:** design-crisp and design-vivid. Create their GitHub repos, verify, and merge.
4. **Next:** fold logging into the framework, then split out log-viewer.
5. **Next:** package installers (`node strut install:<x>`), the skeleton repo, the catalogue index and CI, the npx guard.
6. **Then:** apply the `release/0.2/patches` (one framework copy everywhere), version everything at `0.2.0-next.0`, and stage it on npm for the project lead's approval.
7. **Then:** rebuild the demo app with the installer as the acceptance test, remove the "Coming in 0.2" labels, and release **0.2.0**.
8. **After 0.2:** 0.3 in the order of §4.2, then 1.0 in §4.3, then the 1.x releases.

---

## 6. Timeline

### 6.1 Converting hours to calendar time
| Pace | Agent-hours per week | Agent-hours per day |
|---|---|---|
| **A. Current plan, weekly limit fully used** | ~35 | ~5 |
| B. Weekends only (about 2 usage windows a week) | ~10 | ~1.4 |
| C. More capacity (higher plan or extra usage) | ~120 | ~17 |

### 6.2 Release dates at pace A (start: 16 Nov 2026; superseded by §0.4 on 2026-12-31)
| Milestone | Cumulative hours | Days from start | Date (no buffer) | Date (+30% buffer) |
|---|---|---|---|---|
| 0.2 | 84 | 17 | 3 Dec 2026 | 8 Dec 2026 |
| 0.3 | 144 | 29 | 15 Dec 2026 | 24 Dec 2026 |
| 1.0 build complete | 226 | 46 | 1 Jan 2027 | 15 Jan 2027 |
| 1.0 release (after the audit) | — | 60–75 | late Jan 2027 | **Feb 2027** |
| Back-office | 288 | 58 | 13 Jan 2027 | 31 Jan 2027 |
| Identity and integrations | 355 | 71 | 26 Jan 2027 | 17 Feb 2027 |
| Money and realtime | 428 | 86 | 10 Feb 2027 | 9 Mar 2027 |
| Content, AI and automation | 524 | 105 | 1 Mar 2027 | 2 Apr 2027 |
| On demand (all done) | 546 | 110 | **6 Mar 2027** | **8 Apr 2027** |

### 6.3 The same plan at the other paces
| Milestone | A (~35 h/week) | B (weekends, ~10 h/week) | C (~120 h/week) |
|---|---|---|---|
| 0.2 | ~2.5 weeks (Dec 2026) | ~8.5 weeks (mid-Jan 2027) | ~5 days (late Nov 2026) |
| 0.3 | ~4 weeks (Dec 2026) | ~14 weeks (Feb 2027) | ~9 days |
| 1.0 | ~2–2.5 months (Feb 2027) | ~6 months (May 2027) | ~3 weeks + audit (Jan 2027) |
| Everything | **~3.5–5 months (Mar–Apr 2027)** | **~13 months (Dec 2027)** | **~1.5 months (Jan 2027)** |

### 6.4 Month by month (pace A)
| Month | Focus |
|---|---|
| **Nov 2026** | framework v2 on `main` ✅; auth v2, ui v2, installer v2, designs, database layer, app core |
| **Dec 2026** | **0.2 release** (full flow); 0.3 background work; **0.3 release** |
| **Jan 2027** | 1.0 packages (files, search, import/export, inspector, observability, health, charts, dashboards); external audit starts; back-office packages |
| **Feb 2027** | **1.0 release** after the audit; identity and integrations; money and realtime |
| **Mar 2027** | content, AI and automation; on-demand packages |
| **Apr 2027** | buffer; everything released |

```mermaid
gantt
  title Strutvane delivery plan (pace A, no buffer)
  dateFormat YYYY-MM-DD
  section Core
  0.2 full flow            :a1, 2026-11-16, 17d
  0.3 background work      :a2, after a1, 12d
  1.0 build                :a3, after a2, 17d
  External security audit  :crit, a4, after a3, 21d
  section 1.x
  Back-office              :b1, after a3, 12d
  Identity & integrations  :b2, after b1, 13d
  Money & realtime         :b3, after b2, 15d
  Content, AI, automation  :b4, after b3, 19d
  On demand                :b5, after b4, 5d
```

---

## 7. Risks and what reduces them
| Risk | Effect | How we reduce it |
|---|---|---|
| Usage limits (5-hour and weekly) | they set the calendar pace | work in parallel inside each window; push at 85%; more capacity speeds things up a lot (§6.3) |
| npm account locked until 17 Nov 2026 08:35 UTC | nothing can be published before then | releases are staged and ready; publishing starts on unlock |
| Two copies of the framework in apps | packages fail to connect | fixed by the `release/0.2/patches`, applied in order (framework first) |
| Security of auth and the database layer | serious if wrong | attack tests, fuzzing, two audit rounds per package, an external audit before 1.0 |
| Flaky tests | false confidence | gate R2: green 3 times in a row under load, real root-cause fixes |
| Scope growth (100+ packages) | dates slip | phases release on their own; only 0.2 and 1.0 dates are announced publicly |

---

## 8. Decisions still open
| Decision | Recommendation |
|---|---|
| Manifest fields the UI needs (`maxPerPage`, `routeKey`, sidebar order and badge) | add them to the framework contract (RFC-0005, being drafted) |
| Crisp's input borders and accents | strengthen them to pass the conformance checks (being done in design-crisp) |
| Which dates to announce publicly | announce **0.2 in December 2026** and **1.0 in Q1 2027**; present the rest as a public roadmap without dates |

---

## 9. Where to look
- Live docs: https://strutvane-docs.vercel.app/ (mirror: https://vishwajit-vm.github.io/strutvane-docs/)
- Blueprint: `docs/18-v2-blueprint.md`
- Production rules: `docs/19-production-readiness.md`
- Laravel parity: `docs/20-laravel-parity.md`
- Decisions: `spikes/CONSISTENCY-2026-11-15.md`
- Release patches and order: `release/0.2/patches/README.md`
