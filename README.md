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
> **Early 0.x releases are on npm (as of 2026-12-05).** The core packages work end to end from `npm create strutvane@latest`, but the APIs can still change between `0.N` lines and the project is not production-ready yet: 1.0 waits for the production readiness gates R1–R9 ([docs/19](docs/19-production-readiness.md)). This repository is the hub: the blueprint, the decision records (ADRs 0001–0023), the RFCs, the roadmap and the Phase 0 [spikes](spikes/). Live status: [STATE.md](STATE.md). How the project is run: [GOVERNANCE.md](GOVERNANCE.md).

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

Released versions follow plain semver from now on (`0.2.0`, `0.3.0`, …; decision #137); the `-next.N` versions below were published before that decision. The table shows npm `latest` on 2026-12-05.

| Package | Repository | Role | On npm |
|---------|------------|------|--------|
| `@strutvane/framework` | [strutvane-framework](https://github.com/vishwajit-vm/strutvane-framework) | Routing, ORM, migrations, CRUD API, validation, authorization, tenancy, queues, mail, cache, scheduler, logging and the `strut` CLI. Absorbs the former contracts, core, cli and devkit packages as subpaths | 0.2.0-next.6; **0.3.0 is being released** |
| `@strutvane/auth` | [strutvane-auth](https://github.com/vishwajit-vm/strutvane-auth) | Sign-in features, sessions and tokens, 2FA, passkeys, teams (Laravel's Fortify + Sanctum) | 0.2.0-next.5 |
| `@strutvane/ui` | [strutvane-ui](https://github.com/vishwajit-vm/strutvane-ui) | React admin: CRUD screens from your models, sidebar, auth screens. Behaviour only | 0.2.0-next.3 |
| `@strutvane/design-crisp` · `@strutvane/design-vivid` | [design-crisp](https://github.com/vishwajit-vm/strutvane-design-crisp) · [design-vivid](https://github.com/vishwajit-vm/strutvane-design-vivid) | The look of the UI (Crisp is the default) | 0.2.0-next.1 |
| `create-strutvane` | [create-strutvane](https://github.com/vishwajit-vm/create-strutvane) | The installer: `npm create strutvane@latest` | 0.2.0-next.6 |
| `strutvane` | [strutvane-npx](https://github.com/vishwajit-vm/strutvane-npx) | `npx strutvane`: runs the project's own `strut` CLI; never installs anything | 0.2.0-next.0 |
| `@strutvane/redis` | [strutvane-redis](https://github.com/vishwajit-vm/strutvane-redis) | Redis and Valkey: cache, locks, rate limits, sessions | 0.2.0-next.1 |
| `@strutvane/health` | [strutvane-health](https://github.com/vishwajit-vm/strutvane-health) | Health checks with history and alerts, a token-protected endpoint and `node strut health:check` | 0.2.0-next.1 |
| `@strutvane/social-login` | [strutvane-social-login](https://github.com/vishwajit-vm/strutvane-social-login) | Sign in with Google, Microsoft, GitHub and Apple (Laravel's Socialite) | 0.2.0 |
| *(app template)* | [strutvane-skeleton](https://github.com/vishwajit-vm/strutvane-skeleton) | The app the installer creates (`laravel/laravel`) | — |
| *(docs site)* | [strutvane-docs](https://github.com/vishwajit-vm/strutvane-docs) | Public documentation ([live site](https://strutvane-docs.vercel.app/), mirror on [GitHub Pages](https://vishwajit-vm.github.io/strutvane-docs/)) | — |
| *(internal)* | [strutvane-tooling](https://github.com/vishwajit-vm/strutvane-tooling) | Shared configs, CI/release workflows, config sync | — |

**In progress (not on npm yet):** `files`, `search`, `charts`, `import-export` and `log-viewer`, then the rest of the [package catalogue](docs/research/2026-11-14-package-checklist.md). The old `contracts`, `core`, `cli` and `devkit` repositories are superseded by the framework and are being archived.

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

## Author

Strutvane is created and maintained by **Vishwajit Mall** — [@vishwajitvm](https://github.com/vishwajitvm) · vishwajitmall50@gmail.com

Trademarks: see [TRADEMARKS.md](TRADEMARKS.md).

## License

[MIT](LICENSE) © 2026 Vishwajit Mall. The name Strutvane™ is covered by [TRADEMARKS.md](TRADEMARKS.md).
