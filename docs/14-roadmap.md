# 14 — Roadmap

**Approach:** each phase ends with a **gate**. The next phase starts only when the exit criteria are met.

**Assumed team:**
- 2–3 core engineers.
- Timings scale roughly linearly with team size.
- Community contributions are a bonus, not a plan input.

## Phase 0 — Foundations (weeks 0–4)

| Track | Deliverables |
|-------|--------------|
| Brand & legal | npm org + placeholder packages, GitHub org + repos, domains, trademark clearance started ([03 §6](03-naming-and-brand.md#6-reservation-checklist-do-immediately-names-can-be-taken-at-any-time)) |
| Governance | LICENSE (MIT), CODE_OF_CONDUCT, CONTRIBUTING, SECURITY.md, GOVERNANCE.md, RFC process (`strutvane/rfcs` or Discussions) |
| Repos & tooling | `tooling` repo (tsconfig, Biome, Vitest presets), `.github` reusable workflows (CI, release with trusted publishing, CodeQL, Scorecard), local umbrella workspace script |
| Spikes (time-boxed, 2–4 days each) | (1) Model DSL → Drizzle schema + migration diff on PG/MySQL/SQLite. (2) Registry compiler with watch mode. (3) Zod → OpenAPI 3.1 → typed client. (4) Policy predicate → SQL filter. (5) Postgres RLS with `SET LOCAL` under PgBouncer. (6) Three-way merge of templates. (7) Better Auth behind the identity adapter. (8) UI renderer from manifest with TanStack Table/Form. |
| Contracts v0 | RFCs for Actor, TenantContext, PermissionProvider, QueryFilter, ListQuery, ResourceManifest, Problem, AuditEvent, DomainEvent, Installer, FieldType |

### Phase 0 progress (updated 2026-11-13)

| Item | Status |
|---|---|
| npm org `strutvane` + 9 placeholder packages | ✅ Done |
| GitHub repos in `vishwajit-vm`: hub, 8 packages, logs, tooling, docs (12 repos; `main` protected, secret scanning + push protection, private vulnerability reporting) | ✅ Done |
| Domains, trademark clearance, social handles | ⏳ Owner action |
| Governance: LICENSE, CoC, CONTRIBUTING, SECURITY, [GOVERNANCE.md](../GOVERNANCE.md) | ✅ Done |
| RFC process + [RFC-0001 Contracts v0](rfcs/0001-contracts-v0.md) | ✅ Accepted |
| `tooling` repo: canonical configs, CI/release workflows (SHA-pinned, trusted publishing, release gated by `RELEASE_ENABLED`), sync with repo profiles + drift check, shared ecosystem memory | ✅ Done. CI green on 3 OS × Node 24/26 |
| CodeQL code scanning (extended suite) on repos with code | ✅ Enabled 2026-11-14 |
| Local workspace setup script ([scripts/setup-workspace.mjs](../scripts/setup-workspace.mjs)) | ✅ Done (clone/check/pull, never destructive) |
| Docs site (Astro Starlight, friendly; Vercel, GitHub Pages mirror) | ✅ Live at https://strutvane-docs.vercel.app/ |
| `@strutvane/contracts` v0: implemented, 18 tests incl. type tests, 100% coverage, publint clean | ✅ Done, CI green; not released (by design) |
| Spike 1: model → migration diff ([ADR-0009](adr/0009-migration-engine-owns-rename-resolution.md)) | ✅ PG + SQLite. MySQL is still to do. |
| Spike 4: policy predicate → SQL ([ADR-0008](adr/0008-policy-predicates-two-valued-semantics.md)) | ✅ |
| Spike 5: Postgres RLS under PgBouncer ([ADR-0007](adr/0007-tenancy-rls-enforcement-rules.md)) | ✅ |
| Spikes 2, 3, 6, 7, 8: registry compiler, OpenAPI client, three-way merge, Better Auth adapter, UI renderer | ✅ Done: [ADR-0010](adr/0010-registry-static-analysis-oxc.md)–[ADR-0014](adr/0014-ui-from-manifest-with-registries.md) |
| `@strutvane/logs`: RFC-0004, repo + npm name | ✅ Designed and reserved |
| Spike 9: logger throughput and non-blocking guarantees (RFC-0004) | ✅ Done: [ADR-0015](adr/0015-logs-own-pipeline-per-process-files.md). 1.3–4× faster than pino; RFC-0004 revised |

**Gate 0:**
- All spikes answer their question (or produce an ADR changing the plan).
- Contracts RFCs accepted.
- Names reserved.

**Gate 0 result (2026-11-14): passed. Phase 0 is closed.**
- ✅ All 9 spikes answered their questions (419 tests, re-run and verified), each recorded in an ADR (0007–0015).
- ✅ RFC-0001 (contracts v0) accepted and implemented.
- ✅ npm names (10 packages) and GitHub repos (12) reserved.
- **Carried over, not blocking engineering:**
  - Owner actions: domains, trademark clearance, social handles.
  - Phase 1: an OpenSSF Scorecard workflow, and the MySQL path of the migration engine (ADR-0009 follow-up).
- ✅ RFC-0002 (files), RFC-0003 (errors & messages) and RFC-0004 (logs) accepted by the project lead on 2026-11-14 ([GOVERNANCE.md §3](../GOVERNANCE.md)), before Phase 1 builds on them.

## Phase 1 — Core, CLI, Framework → `0.1.0-alpha` (months 1–3)

- **`core`:** app lifecycle, container, providers, config, env validation, context, hooks, events, logger, errors, plugin host, registry runtime.
- **`cli` / `strutvane` / `create-strutvane`:**
  - local-version delegation
  - `new` (presets `api`, `full` placeholder)
  - `make:model`, `make:resource`, `make:policy`, `make:migration`, `make:seeder`, `make:factory`, `make:test`
  - `migrate*`, `db:seed`, `routes`, `doctor`, `env:check`, `key:generate`, `up/down` (local Docker)
- **`devkit`:** installer and generator SDK, staged writes, `--dry-run --diff`, magicast-based config edits.
- **`framework`:**
  - model DSL (core field types), migrations (auto-diff + manual) for **Postgres + SQLite**
  - resource engine (full CRUD, list query protocol, hooks, actions)
  - validation, OpenAPI + `/docs`
  - **errors & messages** ([RFC-0003](rfcs/0003-errors-and-messages.md)): error classes, central error handler, `Problem.issues`, message catalogs with ICU placeholders, DB error translation, `sv lang:check`
  - **storage & uploads, core layer** ([RFC-0002](rfcs/0002-file-storage-and-uploads.md)): disk manager (`local`, `memory`), streaming upload pipeline with limits, `UploadedFile`
  - Hono host
  - `/testing` helpers
- **`@strutvane/logs`** ([RFC-0004](rfcs/0004-logs-package.md)): core default `Logger`, plus the logs package with file driver, retention, redaction, automatic request logging, the viewer at `/_strutvane/logs` and `sv logs:*`. Installed by default by `create-strutvane`. A spike (09) benchmarks throughput and non-blocking behaviour first.
- Generated `api` project complete: configs, `.env` / `.env.example`, Docker (local, git-ignored), tests, README, CI.
- Docs site skeleton + "Build your first API in 15 minutes" tutorial.

**Gate 1:**
- An external developer builds a 5-model API from the tutorial in under 30 minutes, unaided.
- The generated project passes typecheck, lint and test on Windows, macOS and Linux.

### Phase 1 progress (updated 2026-11-14)

- ✅ **Implemented locally** (`0.1.0-next.0`, unpublished): `contracts`, `core`, `devkit`, `cli` + `strutvane` launcher, `create-strutvane`, `framework`, `auth` (ahead of Phase 2: policies, tenancy, identity, audit and the app provider), `ui` (ahead of Phase 3: the manifest-driven renderer) and `@strutvane/logs`.
- ✅ **`@strutvane/files`** built locally ([RFC-0002](rfcs/0002-file-storage-and-uploads.md) layer 3), ahead of its Phase 3 slot.
- ✅ **Security review** of every implemented package, with fixes and regression tests landed. The resulting normative rules are in the specs: CLI project detection and production guard ([09 §1.1, §4](09-cli-reference.md)), tenant resolution, rate limits and policy binding ([07](07-package-auth.md), [ADR-0017](adr/0017-allow-rules-bind-fail-closed-on-null-actor-values.md)), the HTTP hook protocol ([17 §4](17-integration-map.md#4-hooks-where-packages-plug-into-each-others-pipelines)) and the log viewer and redaction rules ([RFC-0004](rfcs/0004-logs-package.md)).
- ✅ **End-to-end local journey** (`node scripts/e2e-local.mjs` in the hub): create a project from the local packages, install, generate, migrate and serve. Green.
- **Pending:** publishing the `next` pre-releases to npm ([ADR-0016](adr/0016-release-flow-version-on-main.md)); framework hardening still in progress; Gate 1 (tutorial and cross-OS check).

### Releases on npm (updated 2026-12-29)

Since the v2 redesign the phases are those of [18 §10](18-v2-blueprint.md#10-phases); the v1 phase list on this page is kept for history. Releases are plain `0.x` on npm `latest` (decisions #131, #137); 1.0 waits for gates R1–R9 ([19](19-production-readiness.md)). Versions below were checked with `npm view` on 2026-12-29; the live status, with gate evidence, is [STATE.md](../STATE.md).

| Line | On npm |
|---|---|
| Core train | `@strutvane/framework` 0.5.9 (the admin is never served without sign-in outside `local`/`testing`, [RFC-0030](rfcs/0030-auth-kits-optional-auth-and-recovery.md) §4), `@strutvane/auth` 0.5.7 (auth kits and `auth:recover`, RFC-0030), `@strutvane/ui` 0.5.2, `create-strutvane` 0.5.7, `strutvane` 0.2.1 |
| Designs | `@strutvane/design-crisp` 0.5.0 (the installer's default today), `@strutvane/design-vivid` 0.5.0, `@strutvane/design-strata` 0.5.0 (first released 2026-12-29; the installer's switch to Strata, [RFC-0028](rfcs/0028-design-strata-and-default-switch.md) §4, is still to come) |
| Add-ons released before 28 Dec | log-viewer 0.1.1, redis 0.2.2, queue-dashboard 0.1.0, inspector 0.2.1, observability 0.1.3, health 0.2.1, search 0.1.2, import-export 0.1.0, charts 0.1.3, dashboards 0.2.2, social-login 0.3.2 |
| Add-ons first released 28–29 Dec at 0.1.0 | agent-tools ([RFC-0019](rfcs/0019-agent-tools.md)), api-explorer ([RFC-0024](rfcs/0024-api-explorer.md)), comments ([RFC-0021](rfcs/0021-comments.md)), backup, oauth-server ([RFC-0031](rfcs/0031-oauth-server.md) milestone A: client credentials only), tags ([RFC-0022](rfcs/0022-tags.md)), privacy ([RFC-0023](rfcs/0023-privacy.md)), activity-log ([RFC-0017](rfcs/0017-activity-log.md)), settings ([RFC-0018](rfcs/0018-settings.md)), media-library ([RFC-0033](rfcs/0033-media-library.md)), notification-channels ([RFC-0038](rfcs/0038-notification-channels.md)), pdf ([RFC-0032](rfcs/0032-pdf.md)), webhooks ([RFC-0035](rfcs/0035-webhooks.md)), feature-flags ([RFC-0034](rfcs/0034-feature-flags.md)), mail-templates ([RFC-0036](rfcs/0036-mail-templates.md)) |
| Built, not on npm yet | files (0.1.0 built; npm refuses the publish), resource-views ([RFC-0037](rfcs/0037-resource-views.md)), translations ([RFC-0039](rfcs/0039-translations.md)), form-builder ([RFC-0040](rfcs/0040-form-builder.md)), workflows ([RFC-0041](rfcs/0041-workflows.md)) |
| In progress | framework 0.6.0: the add-on extension points of [RFC-0029](rfcs/0029-framework-extension-points.md) (`ModelCatalog`, `TenantDirectory` and more; framework#76), not released |

Every package with its phase and status: the [package checklist](research/2026-11-14-package-checklist.md). How the add-ons connect: [17](17-integration-map.md).

## Phase 2 — Auth → `0.2.0-alpha` (months 3–5)

- Identity adapter + Better Auth default:
  - email/password, magic link, Google, Microsoft, GitHub
  - sessions (DB/Valkey), JWT + refresh rotation, API keys
- Native authorization:
  - roles, permissions, policies
  - predicate → SQL compilation, field rules
  - permission auto-sync from models
  - `auth:matrix`, `auth:explain`
- Tenancy: shared strategy + Postgres RLS, resolver chain, tenant CLI, generated cross-tenant tests.
- Audit log v1 (outbox, redaction).
- `sv add auth` installer: config, migrations, routes, env, admin seed. Express/Fastify/Nest adapters for standalone use.

**Gate 2:**
- Cross-tenant and permission test suites pass on PG.
- Threat model for auth reviewed.
- No high-severity findings in the internal security review.

## Phase 3 — UI → `0.3.0-alpha` (months 5–7)

- `ui/core`: manifest/OpenAPI client, resource registry, query state, permission helpers.
- `ui/react` renderer:
  - list/table (filter, sort, search, paginate, bulk, export)
  - form (widgets per field type, relation pickers)
  - detail + relation tabs + activity tab
  - layouts, theme tokens, dark mode
- Auth screens: login, register, forgot/reset, verify, profile, MFA, users/roles admin, tenant switcher.
- shadcn-compatible registry, copy-into-project components, L1–L3 overrides, `sv eject ui`.
- `full` preset end-to-end, with one `pnpm dev` for API + UI.
- UI-only preset against arbitrary OpenAPI.
- **Form error handling** (RFC-0003 §4, all 16 categories): field and form messages, focus management, keeping the draft on 401, conflict view, offline autosave and idempotent retry.
- **`@strutvane/files`** ([RFC-0002](rfcs/0002-file-storage-and-uploads.md)): S3 and Azure Blob drivers, `file`/`image`/`files` fields, attachments, presigned uploads, image variants, signed URLs. Dropzone widgets in the UI.

**Gate 3:**
- "Build a B2B app (10 models, auth, RBAC, UI) in 2 hours" tutorial validated with 5 external developers. Median ≤ 2 h.
- WCAG 2.2 AA audit of generated UI passes.

## Phase 4 — Enterprise layer → `0.9.0-beta` (months 7–9)

| Area | Deliverables |
|------|--------------|
| Databases | MySQL 8.4 tier 2, Azure PostgreSQL / Azure MySQL with Entra passwordless, provider presets, `db:pull` introspection |
| Auth | MFA (TOTP, passkeys), SSO (OIDC + SAML) per tenant, SCIM 2.0, impersonation, schema- and database-per-tenant strategies, audit hash chain |
| Platform | Queue (BullMQ on Valkey/Postgres), schedules, cache, mail, outbox relay, OpenTelemetry, API versioning, rate limiting per tenant/key, revision history |
| Ops | `/health` + `/ready`, production deployment guides (Azure Container Apps, AWS ECS, Fly, Kubernetes), `sv docker:prod` (on-demand, never auto-committed) |
| Upgrades | `sv upgrade` with codemods + three-way merge for ejected files |

**Gate 4:**
- Performance budgets met.
- DB matrix green.
- Beta users (≥ 3 teams) running real apps.

## Phase 5 — Hardening → `1.0.0` (months 9–12)

- **External security audit** of auth, tenancy and generators. All highs and mediums fixed.
- API freeze for contracts, core, framework, auth and ui. Deprecations cleaned up.
- Docs complete: tutorials, how-to guides, reference, explanation. Versioned docs. Migration guides. Example apps (CRM, helpdesk, inventory, HR portal).
- LTS policy published: 1.x security fixes for 18 months after 2.0.
- Launch: website, blog post, conference talk, video course.

**Gate 5 (1.0):**
- Audit closed.
- Zero known high CVEs.
- Upgrade path from 0.9 tested.
- Docs coverage 100% of public API.

## Phase 6 — Ecosystem (year 2)

**Priority order, driven by user demand:**

1. **`@strutvane/notify`:** email/SMS/push/in-app/Slack/Teams notifications, templates, preferences, digests.
2. ~~`@strutvane/files`~~ **moved earlier** (see Phase 1 and Phase 3, [RFC-0002](rfcs/0002-file-storage-and-uploads.md)).
3. **`@strutvane/logs`:** log/audit shipping, retention, SIEM export, log explorer UI.
4. **`@strutvane/reports`:** saved queries, scheduled reports, PDF/XLSX export, report builder UI.
5. **`@strutvane/payments` + `billing`:** Stripe/Razorpay/Adyen adapters, subscriptions, invoices, tenant plans and limits.
6. **`@strutvane/analytics`:** product analytics events, dashboards, metric definitions.
7. **`search`, `realtime`, `i18n`, `flags`, `webhooks`, `workflows`**, and a Vue renderer for `ui`.
8. **Visual Studio (optional):** a local web UI that edits model files (it reads and writes the same TS files, never a separate DB).
9. **Marketplace:** a curated community plugin directory on the docs site.

## Milestone summary

| Version | Target | Headline |
|---------|--------|----------|
| 0.1 alpha | M3 | Declare models → API with migrations + OpenAPI |
| 0.2 alpha | M5 | + Auth, RBAC, tenancy, audit |
| 0.3 alpha | M7 | + Generated UI, full-stack in one command |
| 0.9 beta | M9 | Enterprise layer, MySQL/Azure, queues, SSO |
| 1.0 | M12 | Audited, stable, documented |
| 1.x | Y2 | notify, logs, reports, payments, analytics |
