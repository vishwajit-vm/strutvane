<div align="center">

# Strutvane

**Declare the model. Ship the app.**

A TypeScript framework and package ecosystem for enterprise B2B applications.
Write a migration, run one command, and get the model types, a secured CRUD API, authentication with RBAC and multi-tenancy, and a complete UI. Every line stays owned, overridable TypeScript.

[![Status: early 0.x](https://img.shields.io/badge/status-early%200.x-orange)](STATE.md)
[![npm](https://img.shields.io/npm/v/@strutvane/framework?label=%40strutvane%2Fframework)](https://www.npmjs.com/package/@strutvane/framework)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Node](https://img.shields.io/badge/node-%E2%89%A524-339933?logo=node.js&logoColor=white)](https://nodejs.org/)

</div>

> [!NOTE]
> **Early 0.x releases are on npm (as of 2026-12-29).** The core packages work end to end from `npm create strutvane@latest`, but the APIs can still change between `0.N` lines and the project is not production-ready yet: 1.0 waits for the production readiness gates R1–R9 ([docs/19](docs/19-production-readiness.md)). This repository is the hub: the blueprint, the decision records (ADRs 0001–0024), the RFCs, the roadmap and the Phase 0 [spikes](spikes/). Live status: [STATE.md](STATE.md). How the project is run: [GOVERNANCE.md](GOVERNANCE.md).

## Try it

```bash
npm create strutvane@latest my-app    # asks a few questions, then installs, migrates and seeds
cd my-app
npm run dev                           # API + admin UI on one port

node strut make:migration create_posts_table --seeder
                                      # writes the migration, the model, a factory and a seeder
node strut migrate                    # migrates, then generates types, the CRUD API under /api and the UI pages
```

`node strut` is the project CLI (our `php artisan`). Columns live in migrations, written with a Laravel-style Schema builder:

```ts
// database/migrations/…_create_posts_table.ts
export default migration({
  up(schema) {
    schema.create('posts', (t) => {
      t.id()
      t.string('title', 200)
      t.enum('status', ['draft', 'published']).default('draft')
      t.foreignId('author_id').constrained('users')
      t.timestamps()
    })
  },
  down(schema) {
    schema.drop('posts')
  },
})
```

**Goal:** a realistic B2B app (10–20 models, auth, RBAC, UI) running in **1–2 hours**. It should work like Laravel's ecosystem, built natively for TypeScript. The full flow is in the [v2 blueprint](docs/18-v2-blueprint.md).

## The ecosystem

Released versions follow plain semver (`0.5.0`, `0.5.1`, …; decision #137). The tables show npm `latest` on 2026-12-29 (checked with `npm view`); [STATE.md](STATE.md) has the live status.

**Core**

| Package | Repository | Role | On npm |
|---------|------------|------|--------|
| `@strutvane/framework` | [strutvane-framework](https://github.com/vishwajit-vm/strutvane-framework) | Routing, ORM, migrations, CRUD API, validation, authorization, tenancy, queues, mail, cache, scheduler, logging and the `strut` CLI. Absorbs the former contracts, core, cli and devkit packages as subpaths | 0.5.9 |
| `@strutvane/auth` | [strutvane-auth](https://github.com/vishwajit-vm/strutvane-auth) | Sign-in features, sessions and tokens, 2FA, passkeys, teams, auth kits, `auth:recover` (Laravel's Fortify + Sanctum) | 0.5.7 |
| `@strutvane/ui` | [strutvane-ui](https://github.com/vishwajit-vm/strutvane-ui) | React admin: CRUD screens from your models, sidebar, auth screens. Behaviour only | 0.5.2 |
| `@strutvane/design-crisp` · `@strutvane/design-vivid` · `@strutvane/design-strata` | [design-crisp](https://github.com/vishwajit-vm/strutvane-design-crisp) · [design-vivid](https://github.com/vishwajit-vm/strutvane-design-vivid) · [design-strata](https://github.com/vishwajit-vm/strutvane-design-strata) | The look of the UI. Crisp is the installer's default today; Strata, the official design, becomes the default in a later installer release ([ADR-0024](docs/adr/0024-strata-becomes-the-default-design.md)) | 0.5.0 · 0.5.0 · 0.5.0 |
| `create-strutvane` | [create-strutvane](https://github.com/vishwajit-vm/create-strutvane) | The installer: `npm create strutvane@latest` | 0.5.7 |
| `strutvane` | [strutvane-npx](https://github.com/vishwajit-vm/strutvane-npx) | `npx strutvane`: runs the project's own `strut` CLI; never installs anything | 0.2.1 |
| *(app template)* | [strutvane-skeleton](https://github.com/vishwajit-vm/strutvane-skeleton) | The app the installer creates (`laravel/laravel`) | — |
| *(docs site)* | [strutvane-docs](https://github.com/vishwajit-vm/strutvane-docs) | Public documentation ([live site](https://strutvane-docs.vercel.app/), mirror on [GitHub Pages](https://vishwajit-vm.github.io/strutvane-docs/)) | — |
| *(internal)* | [strutvane-tooling](https://github.com/vishwajit-vm/strutvane-tooling) | Shared configs, CI/release workflows, config sync | — |

**Add-ons** (each installs itself with `node strut install:<name>`; repository `vishwajit-vm/strutvane-<name>`)

| Package | Role (Laravel ecosystem equivalent) | On npm |
|---------|-------------------------------------|--------|
| [`@strutvane/log-viewer`](https://github.com/vishwajit-vm/strutvane-log-viewer) | Log viewer at `/_strutvane/logs` | 0.1.1 |
| [`@strutvane/redis`](https://github.com/vishwajit-vm/strutvane-redis) | Redis and Valkey: cache, locks, rate limits, sessions | 0.2.2 |
| [`@strutvane/queue-dashboard`](https://github.com/vishwajit-vm/strutvane-queue-dashboard) | Jobs, failures and retries (Horizon) | 0.1.0 |
| [`@strutvane/inspector`](https://github.com/vishwajit-vm/strutvane-inspector) | Request inspector (Telescope) | 0.2.1 |
| [`@strutvane/observability`](https://github.com/vishwajit-vm/strutvane-observability) | OpenTelemetry traces and metrics, Prometheus endpoint | 0.1.3 |
| [`@strutvane/health`](https://github.com/vishwajit-vm/strutvane-health) | Health checks with history and alerts | 0.2.1 |
| [`@strutvane/search`](https://github.com/vishwajit-vm/strutvane-search) | Search engines (Scout) | 0.1.2 |
| [`@strutvane/import-export`](https://github.com/vishwajit-vm/strutvane-import-export) | CSV/XLSX import and export | 0.1.0 |
| [`@strutvane/charts`](https://github.com/vishwajit-vm/strutvane-charts) · [`@strutvane/dashboards`](https://github.com/vishwajit-vm/strutvane-dashboards) | Charts and admin dashboards | 0.1.3 · 0.2.2 |
| [`@strutvane/social-login`](https://github.com/vishwajit-vm/strutvane-social-login) | Sign in with Google, Microsoft, GitHub and Apple (Socialite) | 0.3.2 |
| [`@strutvane/oauth-server`](https://github.com/vishwajit-vm/strutvane-oauth-server) | OAuth 2.1 authorization server; 0.1 is client credentials only (Passport) | 0.1.0 |
| [`@strutvane/feature-flags`](https://github.com/vishwajit-vm/strutvane-feature-flags) | Typed feature flags per user, tenant or plan (Pennant) | 0.1.0 |
| [`@strutvane/agent-tools`](https://github.com/vishwajit-vm/strutvane-agent-tools) | `AGENTS.md` and a read-only local MCP server (Boost) | 0.1.0 |
| [`@strutvane/api-explorer`](https://github.com/vishwajit-vm/strutvane-api-explorer) | Interactive API explorer with same-origin try-it-out | 0.1.0 |
| [`@strutvane/activity-log`](https://github.com/vishwajit-vm/strutvane-activity-log) | Per-record change history (spatie/laravel-activitylog) | 0.1.0 |
| [`@strutvane/settings`](https://github.com/vishwajit-vm/strutvane-settings) | Typed app, tenant and user settings (spatie/laravel-settings) | 0.1.0 |
| [`@strutvane/media-library`](https://github.com/vishwajit-vm/strutvane-media-library) | Media on any record, conversions, signed links (spatie/laravel-medialibrary) | 0.1.0 |
| [`@strutvane/tags`](https://github.com/vishwajit-vm/strutvane-tags) | Tenant-scoped typed tags (spatie/laravel-tags) | 0.1.0 |
| [`@strutvane/comments`](https://github.com/vishwajit-vm/strutvane-comments) | Threaded comments, mentions and reactions | 0.1.0 |
| [`@strutvane/privacy`](https://github.com/vishwajit-vm/strutvane-privacy) | Personal-data export, erasure, consent and retention | 0.1.0 |
| [`@strutvane/backup`](https://github.com/vishwajit-vm/strutvane-backup) | Encrypted backups with restore drills (spatie/laravel-backup) | 0.1.0 |
| [`@strutvane/pdf`](https://github.com/vishwajit-vm/strutvane-pdf) | PDFs from React templates, no headless browser (laravel-dompdf) | 0.1.0 |
| [`@strutvane/webhooks`](https://github.com/vishwajit-vm/strutvane-webhooks) | Signed outgoing webhooks with retries (Standard Webhooks), incoming verification | 0.1.0 |
| [`@strutvane/notification-channels`](https://github.com/vishwajit-vm/strutvane-notification-channels) | Slack, Teams, SMS and web push channels with a preference centre | 0.1.0 |
| [`@strutvane/mail-templates`](https://github.com/vishwajit-vm/strutvane-mail-templates) | Editable per-tenant transactional mail templates (spatie/laravel-database-mail-templates) | 0.1.0 |

**In progress (not on npm yet):** `files` (built; npm refuses the publish), `resource-views`, `translations`, `form-builder` and `workflows` (built, RFCs accepted), then the rest of the [package catalogue](docs/research/2026-11-14-package-checklist.md). The old `contracts`, `core`, `cli` and `devkit` repositories are superseded by the framework and are being archived.

## What makes it different

- **Owned code, not a black box.** Four levels of control: declare → configure → override → eject. Adding a field never requires regenerating code.
- **Enterprise features in the open-source core.** RBAC, audit logs, multi-tenancy and SSO hooks are MIT, forever. Competitors paywall them.
- **Independent packages that integrate seamlessly.** Each package installs itself completely: config, `.env` + `.env.example`, migrations, routes and screens. Packages cooperate only through shared contracts.
- **Database tiers that are honest.** Postgres first (incl. Azure, Neon, Supabase, RDS), then MySQL and SQLite, then MSSQL.

## The blueprint

Start with the [executive summary](docs/00-executive-summary.md), then the [developer experience](docs/05-developer-experience.md). The full index is in [docs/README.md](docs/README.md).

| | |
|---|---|
| [Vision & principles](docs/01-vision-principles-assumptions.md) | [Competitive analysis](docs/02-competitive-analysis.md) |
| [Naming & brand](docs/03-naming-and-brand.md) | [Architecture](docs/04-architecture.md) |
| [Framework spec](docs/06-package-framework.md) | [Auth spec](docs/07-package-auth.md) |
| [UI spec](docs/08-package-ui.md) | [CLI reference](docs/09-cli-reference.md) |
| [Repos, publishing, versioning](docs/10-repositories-publishing-versioning.md) | [Technology decisions](docs/11-technology-decisions.md) |
| [Security model](docs/12-security-model.md) | [Testing strategy](docs/13-testing-strategy.md) |
| [Roadmap](docs/14-roadmap.md) | [Risks & trade-offs](docs/15-risks-and-tradeoffs.md) |
| [Docs & ecosystem strategy](docs/16-docs-and-ecosystem-strategy.md) | [Decision records](docs/adr/README.md) |
| [Integration map](docs/17-integration-map.md) | [RFCs](docs/rfcs/README.md) |
| [v2 blueprint](docs/18-v2-blueprint.md) | [Production readiness](docs/19-production-readiness.md) |

## Local development layout

Each package is its own Git repository. Locally they sit side by side inside this hub folder:

```
strutvane/                 ← this repo (blueprint, docs, ADRs; ignores packages/)
└─ packages/
   ├─ framework/           ← github.com/vishwajit-vm/strutvane-framework
   ├─ auth/                ← github.com/vishwajit-vm/strutvane-auth
   ├─ ui/                  ← github.com/vishwajit-vm/strutvane-ui
   ├─ skeleton/  create-strutvane/  design-crisp/  design-vivid/  …add-ons
   ├─ tooling/             ← github.com/vishwajit-vm/strutvane-tooling
   └─ docs/                ← github.com/vishwajit-vm/strutvane-docs
```

To recreate this layout from scratch (clones every missing repo, checks the existing ones, and never deletes or overwrites anything):

```bash
git clone https://github.com/vishwajit-vm/strutvane.git && cd strutvane
node scripts/setup-workspace.mjs          # add --pull to fast-forward clean repos, --dry-run to preview
```

## Contributing

Bug reports from real apps and design feedback are the most valuable contributions right now. See [CONTRIBUTING.md](CONTRIBUTING.md). Report security issues privately: see [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) © 2026 Vishwajit Mall. The name Strutvane™ is covered by [TRADEMARKS.md](TRADEMARKS.md).
