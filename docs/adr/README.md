# Architecture Decision Records

| ADR | Title | Status |
|-----|-------|--------|
| [0001](0001-brand-strutvane-and-scoped-package-names.md) | Brand "Strutvane" with descriptive package names under `@strutvane` | Accepted (pending trademark clearance) |
| [0002](0002-one-repository-per-package.md) | One Git repository per package | Accepted |
| [0003](0003-model-first-thin-metadata-driven-generation.md) | Model-first, thin metadata-driven generation, L0–L3 control | Accepted |
| [0004](0004-drizzle-behind-internal-data-adapter.md) | Drizzle behind an internal data adapter | Accepted |
| [0005](0005-identity-adapter-better-auth-default.md) | Identity via adapter (Better Auth default) | Accepted; default engine superseded by 0023 |
| [0006](0006-docker-local-only.md) | Docker local-only, never committed | Accepted |
| [0007](0007-tenancy-rls-enforcement-rules.md) | Tenancy isolation via Postgres RLS under five mandatory rules | Accepted |
| [0008](0008-policy-predicates-two-valued-semantics.md) | Policy predicates: one AST, two-valued NULL-safe semantics | Accepted |
| [0009](0009-migration-engine-owns-rename-resolution.md) | Migration engine owns rename resolution and destructive-change gating | Accepted |
| [0010](0010-registry-static-analysis-oxc.md) | Typed registry via static analysis (oxc), storm-safe watching | Accepted |
| [0011](0011-openapi-pipeline-and-typed-client.md) | OpenAPI via @hono/zod-openapi; typed client via openapi-typescript + openapi-fetch; own list-query serializer | Accepted |
| [0012](0012-normalising-three-way-merge.md) | Normalising three-way merge for ejected files, fail-closed fallbacks | Accepted |
| [0013](0013-better-auth-hardened-adapter.md) | Better Auth behind a contract-tested IdentityEngine with mandatory hardening | Superseded by 0023 |
| [0014](0014-ui-from-manifest-with-registries.md) | UI rendered from the manifest through typed widget and cell registries | Accepted |
| [0015](0015-logs-own-pipeline-per-process-files.md) | `@strutvane/logs`: own non-blocking pipeline and writer, per-process files, bounded fail-safe delivery | Accepted |
| [0016](0016-release-flow-version-on-main.md) | Releases: version on main, CI publishes what's new; cross-repo dependencies use published `next` pre-releases | Accepted |
| [0017](0017-allow-rules-bind-fail-closed-on-null-actor-values.md) | Allow rules bind fail-closed when a referenced actor value is null | Accepted (refines 0008) |
| [0018](0018-staged-npm-publishing.md) | CI stages npm releases; a maintainer approves each version with 2FA before it goes live | Accepted (refines 0016) |
| [0019](0019-script-free-api-docs-page.md) | The framework serves its own script-free API docs page at `/docs` | Accepted under standing approval (refines 0011; supersedes the Scalar row of 11) |
| [0020](0020-versioning-branches-and-support-policy.md) | Laravel-style versioning: one release train, version branches per line, 18/24-month support (written for a monorepo) | Proposed; revised by 0025 |
| [0021](0021-generated-apps-may-commit-production-docker-files.md) | Generated apps may commit a production Dockerfile and a dev container (opt-in) | Accepted (refines 0006) |
| [0022](0022-laravel-style-log-channels.md) | Logging in the framework with Laravel-style channels from `.env`; UI in `log-viewer` | Accepted (refines 0015, RFC-0004) |
| [0023](0023-native-identity-engine-default.md) | Strutvane's own identity engine is the default; Better Auth retired as default | Accepted (supersedes 0013; refines 0005) |
| [0024](0024-strata-becomes-the-default-design.md) | Strata becomes the default design; Crisp stays as an option | Accepted (2026-12-28, delegated by the project lead; supersedes the "Crisp default" of blueprint 18 §5.1 and decision #129 once Strata is published) |
| [0025](0025-lts-and-release-lines-for-the-polyrepo.md) | LTS and release lines for the polyrepo: tiered support (core train 18/24 months, add-ons latest major), `N.x` maintenance branches per repo, backports from `main`, branch-derived dist-tags | Proposed (awaiting the project lead; supersedes the 0020 draft if accepted) |

## Adding an ADR

1. Copy [0000-template.md](0000-template.md).
2. Give it the next number.
3. Open a PR.

Accepted ADRs are never edited. To change a decision, write a new ADR that supersedes the old one.
