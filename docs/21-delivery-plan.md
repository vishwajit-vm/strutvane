# 21. Delivery plan: what gets built, in what order, and when

- **As of:** 2026-11-16 (the live status dashboard in §0 is updated at every milestone)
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

## 0. Live status dashboard (updated 2026-12-08 — framework 0.4.1 staged)

This section is updated at every milestone and before every stop, together with the PDF copy. Every number comes from `STATE.md`; anything not re-run by the coordinator is marked *(agent-reported)*.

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
- **Tested:** the full gate passes 3× in a row, re-run by the coordinator.
- **Pushed:** the work is on GitHub.
- **Merged:** it's on `main`.
- **Released:** it's on npm.
- **Docs:** the docs site describes it.
- **100% done** means all six are ✅.

### 0.1 Overall progress
| Measure | Value |
|---|---|
| Release 0.2 (full flow) | **100% — works end to end from npm** (fresh app, no hand edits) |
| Release 0.3 (queues, mail, notifications, scheduler, cache, queue-dashboard) | **Released 2026-12-05** for the core train: framework 0.3.1, auth/ui/design-crisp/design-vivid/create-strutvane 0.3.0. Left: the 0.3.2 / 0.3.x acceptance patches (in progress); queue-dashboard 0.1.0 waits for the npm setup (moved to 0.4-6) |
| Add-ons (log-viewer, files, search, import-export, charts, queue-dashboard) | **~75%.** Release PRs open with CI green (files#5, search#1, charts#2, import-export#2, log-viewer#4, queue-dashboard#1); each waits for the lead's npm trusted publisher + `RELEASE_ENABLED` (#141) |
| Released on npm (v2) | **10 packages live as `latest`** (framework, auth, ui, design-crisp, design-vivid, create-strutvane 0.4.0; social-login 0.3.0; health 0.2.0; redis 0.2.0-next.1; strutvane 0.2.0-next.0) |
| Not started | dashboards, activity-log, settings, inspector |
| Road to 1.0 (0.4 → 0.5 → 1.0) | **0.4 in progress.** Steps decided 2026-12-05 (#139, hub#15), scope in §3 "The road to 1.0". Started: acceptance fixes (0.3.2 / 0.3.x branches, agent-run), F-11 relations (framework#18, held for RFC-0009, hub#16) |

### 0.2 Package status (2026-12-05)
✅ done · 🟡 partly done · 🔧 being built · ⬜ not started. Test numbers are *(agent-reported)* unless marked (coordinator).

| Package | Branch (head) | Tests | Pushed | Released | Overall | |
|---|---|---|---|---|---|---|
| framework 0.2 core | main (framework#12, #15) | 4,446 + CI 3× all OS | ✅ | ✅ 0.2.0-next.6 | 100% | ✅ |
| framework demo fixes | merged (framework#8) | in the 4,354 | ✅ | ✅ 0.2.0-next.4 | 100% | ✅ |
| framework #132 env / databases | merged (framework#8) | in the 4,354 | ✅ | ✅ 0.2.0-next.4 | 100% | ✅ |
| framework 0.3 (queues, mail, notifications, scheduler, cache) | main (framework#14, #17) | PR CI 9/9 green | ✅ | ✅ 0.3.1 | 100% | ✅ |
| framework 0.3.2 (acceptance fixes) | `fix/0.3.2-acceptance` | not verified (agent-run) | 🟡 | ⬜ | in progress | 🔧 |
| framework relations (F-11, RFC-0009) | `feat/relations-0.4` · framework#18 | PR CI 9/9 green | ✅ | ⬜ | held for RFC-0009 | 🟡 |
| auth | main (auth#12, #13); `fix/0.3.x-acceptance` in progress | auth#13 CI 9/9 green | ✅ | ✅ 0.3.0 | 100% (0.3.x patch in progress) | ✅ |
| ui | main (ui#8); `fix/0.3.x-acceptance` in progress | ui#8 CI 9/9 green | ✅ | ✅ 0.3.0 | 100% (0.3.x patch in progress) | ✅ |
| design-crisp, design-vivid | main (crisp#7, vivid#8) | PR CI 9/9 green | ✅ | ✅ 0.3.0 | 100% | ✅ |
| redis | main | 80 + 154 ×3 (coordinator) | ✅ | ✅ 0.2.0-next.1 | 100% | ✅ |
| health | main | 190 ×3 (coordinator) | ✅ | ✅ 0.2.0-next.1 | 100% | ✅ |
| strutvane (npx) | main | 116 ×3 (coordinator) | ✅ | ✅ 0.2.0-next.0 | 100% | ✅ |
| social-login | main | 3× | ✅ | ✅ 0.2.0 | 100% | ✅ |
| create-strutvane (installer) | main (create-strutvane#8); `fix/0.3.x-acceptance` in progress | #8 CI 9/9 green | ✅ | ✅ 0.3.0 | 100% (0.3.x patch in progress) | ✅ |
| skeleton | main efc35f3 (skeleton#6, #7); `fix/0.3.x-acceptance` in progress | #6/#7 CI 8/8 green | ✅ | n/a (in create-strutvane 0.3.0) | 100% | ✅ |
| tooling | `feat/release-hygiene` ecdd069 (private) | 212 ×3 (coordinator) | 🔒 private | n/a | 90% | 🟡 |
| docs site | `docs/framework-0.2` | build not checked | ✅ | live (Pages) | 60% | 🟡 |
| log-viewer | `release/0.1.0` · log-viewer#4 (0.1.0) | PR CI green | ✅ | ⬜ waits for npm setup (#141) | 85% | 🟡 |
| files | `release/0.1.0` · files#5 (0.1.0) | PR CI green | ✅ | ⬜ waits for npm setup (#141) | 85% | 🟡 |
| search | `release/0.1.0` · search#1 (0.1.0) | PR CI green | ✅ | ⬜ waits for npm setup (#141) | 85% | 🟡 |
| import-export | `release/0.1.0` · import-export#2 (0.1.0) | PR CI green | ✅ | ⬜ waits for npm setup (#141) | 85% | 🟡 |
| charts | `release/0.1.0` · charts#2 (0.1.0) | PR CI green | ✅ | ⬜ waits for npm setup (#141) | 85% | 🟡 |
| queue-dashboard (new) | `release/0.1.0` · queue-dashboard#1 (0.1.0) | PR CI 9/9 green | ✅ | ⬜ waits for npm setup (#141) | 85% | 🟡 |
| dashboards, activity-log, settings, inspector | — | — | — | — | 0% | ⬜ |

### 0.3 ⏭ Next (in order)
| Order | Item |
|---|---|
| 1 | Finish and verify the acceptance fixes: framework **0.3.2** (`fix/0.3.2-acceptance`), then auth/ui/skeleton/create-strutvane `fix/0.3.x-acceptance`; coordinator gate 3×, PR + CI, merge in train order, your approval; then re-run the acceptance from npm |
| 2 | Your npm setup: trusted publishers + `RELEASE_ENABLED` for queue-dashboard, files, search, charts, import-export, log-viewer → merge their release PRs → your approval (0.4-6, #141) |
| 3 | Accept (or change) RFC-0009 (hub#16) → merge framework#18 (relations, F-11) |
| 4 | Release practices: `v0.3.0` tag + GitHub Release for framework 0.3.0; remove the stale `next` tags on ui, design-crisp, design-vivid (your 2FA); hub issue #10 |
| 5 | The rest of 0.4 (§3 "The road to 1.0"): 0.4-1 … 0.4-8, including the common-password check by default (#142) |

### 0.4 Release timeline
| Release | Expected | Note |
|---|---|---|
| 0.2 + demo | ✅ **done 2026-12-02** | works end to end from npm |
| 0.3.0 | ✅ **done 2026-12-05** (`latest`, checked) | framework 0.3.0 → 0.3.1 (framework#14, #17); auth, ui, design-crisp, design-vivid, create-strutvane 0.3.0 |
| 0.3.2 / 0.3.x | in progress | acceptance fixes from the 2026-12-05 run (G-01…G-12 and open F-items) |
| 0.4.0 | ✅ **core train live 2026-12-06**; 0.4.1 (H-01/H-02) in progress | road to 1.0, step 1 (#139): acceptance items F-11, F-13 to F-27; the add-on releases (#141); common-password check on by default (#142); the rest of 0.3; doc 20 check; #138 API versions RFC. Scope: §3 "The road to 1.0" |
| 0.5.0 | not dated yet | road to 1.0, step 2 (#139): dashboards, inspector, observability; R1–R9 evidence; audit prep |
| 1.0 | Feb 2027 | add-ons + external audit |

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
3. #138 API versions: in 0.4 (item 0.4-5) or 0.5?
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
| 0.4-5 | *(0.4 or 0.5 still open)* API versions side by side, OpenAPI per version, `Deprecation`/`Sunset` headers: RFC first, then build | hub RFC, framework | decision #138 |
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

### 6.2 Release dates at pace A (start: 16 Nov 2026)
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
