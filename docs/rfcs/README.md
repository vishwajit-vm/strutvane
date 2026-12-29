# RFCs (Requests for Comments)

An RFC is how a **public API or shared contract** changes in Strutvane. ADRs ([`../adr/`](../adr/)) record *internal* decisions; RFCs are for things other packages and users depend on.

## When you need an RFC

You need one for any change to:
- `@strutvane/contracts`
- a wire protocol: list query format, error format, manifest
- a public API of `core`, `framework`, `auth` or `ui`
- the installer protocol
- adding a new first-party package. That RFC must include a "why not a plugin?" section.

## Lifecycle

`Draft` → `Accepted` → `Implemented` (or `Rejected` / `Withdrawn`). Superseded RFCs link to their replacement.

1. Copy the template below to `NNNN-short-title.md` and open a PR.
2. Discuss it. The `architecture-reviewer` agent can give a first review.
3. Accept it when there is maintainer agreement. Record the date.
4. Implement it behind the `next` npm dist-tag. Then the integration repo must pass before a stable release.

## Index

Where an accepted RFC has shipped, the status names the npm package and version (checked with `npm view` on 2026-12-29). Live status: [STATE.md](../../STATE.md).

| RFC | Title | Status |
|---|---|---|
| [0001](0001-contracts-v0.md) | Contracts v0 | Accepted (draft implementation) |
| [0002](0002-file-storage-and-uploads.md) | File storage and uploads | Accepted |
| [0003](0003-errors-and-messages.md) | Errors, validation messages and form error handling | Accepted |
| [0004](0004-logs-package.md) | `@strutvane/logs`: zero-config logging with a built-in viewer | Accepted |
| [0006](0006-queues-and-background-work.md) | Queues and background work: jobs, retries, unique jobs, chains, batches, outbox | Draft |
| [0007](0007-database-connections.md) | Several database connections, and every key in the app `.env` (#132) | Draft; Amendment 1 accepted (2026-12-28, decision #152) |
| [0009](0009-model-relations-in-resources.md) | Relations come from the model: names, many-to-many, pivot tables (acceptance F-11) | Accepted (2026-12-06) |
| [0010](0010-api-versions.md) | API versions side by side, an OpenAPI document per version, `Deprecation`/`Sunset` headers (#138) | Accepted (2026-12-28) |
| [0011](0011-manifest-many-to-many.md) | Many-to-many relations in the manifest: link editing in the admin (acceptance H-02) | Accepted (2026-12-12) |
| [0012](0012-inspector.md) | `@strutvane/inspector` 0.1: a request inspector (requests, queries, jobs, notifications, exceptions) | Accepted (2026-12-12); released: `@strutvane/inspector` 0.2.1 |
| [0013](0013-dashboards.md) | `@strutvane/dashboards` 0.1: declared admin dashboards computed on the server | Accepted (2026-12-12); released: `@strutvane/dashboards` 0.2.2 |
| [0014](0014-query-aggregates.md) | Query aggregates, group by, time buckets, row selection and `AbortSignal` (framework#41) | Accepted (2026-12-12) |
| [0015](0015-observability.md) | `@strutvane/observability` 0.1: OpenTelemetry traces and metrics, and a Prometheus endpoint | Accepted (2026-12-28); released: `@strutvane/observability` 0.1.3 |
| [0016](0016-admin-screens-from-manifest.md) | Admin screens from the manifest: generic `table-timeline` and `widget-grid` screens for add-ons (decision #144, framework#42) | Accepted (2026-12-12) |
| [0017](0017-activity-log.md) | `@strutvane/activity-log` 0.1: per-record change history and an activity feed | Accepted (2026-12-28); released: `@strutvane/activity-log` 0.1.0 |
| [0018](0018-settings.md) | `@strutvane/settings` 0.1: typed, database-backed app, tenant and user settings | Accepted (2026-12-28); released: `@strutvane/settings` 0.1.0 |
| [0019](0019-agent-tools.md) | `@strutvane/agent-tools` 0.1: AGENTS.md for the app and a read-only local MCP server | Accepted (2026-12-28); released: `@strutvane/agent-tools` 0.1.0 |
| [0020](0020-relations-to-users.md) | Relations to users through a user directory: author pickers and `?include=author` (acceptance J-06) | Accepted (2026-12-28) |
| [0021](0021-comments.md) | `@strutvane/comments` 0.1: threaded comments, mentions and reactions on any record | Accepted (2026-12-28); released: `@strutvane/comments` 0.1.0 |
| [0022](0022-tags.md) | `@strutvane/tags` 0.1: tenant-scoped typed tags on any model | Accepted (2026-12-28); released: `@strutvane/tags` 0.1.0 |
| [0023](0023-privacy.md) | `@strutvane/privacy` 0.1: personal-data export, erasure, consent and retention | Accepted (2026-12-28); released: `@strutvane/privacy` 0.1.0 |
| [0024](0024-api-explorer.md) | `@strutvane/api-explorer` 0.1: an interactive API explorer with same-origin try-it-out | Accepted (2026-12-28); released: `@strutvane/api-explorer` 0.1.0 |
| [0025](0025-social-accounts-binding.md) | Social accounts binding: `SocialAccounts` in the framework, bound by `@strutvane/auth` (acceptance D-12) | Accepted (2026-12-28) |
| [0026](0026-dev-tool-access-tokens.md) | Access tokens for developer tools: `INSPECTOR_TOKEN`, aligned with `LOG_VIEWER_TOKEN` (acceptance D-07; amends 0004 and 0012) | Accepted (2026-12-28) |
| [0027](0027-framework-0.5.5-0.5.7-surface.md) | New public surface in framework 0.5.5–0.5.7 (a record of what shipped): migration error codes, `ResourceCatalog` + `ResourceCatalogToken`, the `generatedResources` opt-in, teams generators, `APP_REQUIRE_HTTPS`, browser 404s (amends 0003) | Accepted (2026-12-28); implemented (a record of framework 0.5.5–0.5.7) |
| [0028](0028-design-strata-and-default-switch.md) | `@strutvane/design-strata` (Strata, the official design) and the switch of the default design | Accepted (2026-12-28); package released (`@strutvane/design-strata` 0.5.0); the installer's default switch (§4) is still to come |
| [0029](0029-framework-extension-points.md) | Framework extension points for add-ons: tenancy reads, one tenant error, redaction profiles, model catalog, database settings, process trees, private disks, tenant directory, package-table models | Accepted (2026-12-28); in progress (framework#76, planned for framework 0.6.0; not released) |
| [0030](0030-auth-kits-optional-auth-and-recovery.md) | Auth kits (`none`/`api`/`headless`/`basic`/`full`), optional auth at install, and `node strut auth:recover` | Accepted (2026-12-28); released: auth kits and `auth:recover` in `@strutvane/auth` 0.5.7, admin sign-in outside `local`/`testing` (§4) in `@strutvane/framework` 0.5.9; the installer's optional-auth question is not in the create-strutvane 0.5.7 changelog *(unverified)* |
| [0031](0031-oauth-server.md) | OAuth server: OAuth 2.1 / OpenID Connect provider (`@strutvane/oauth-server`) | Accepted (2026-12-28); milestone A released as `@strutvane/oauth-server` 0.1.0 (client credentials only); milestone B planned for 0.2 |
| [0032](0032-pdf.md) | `@strutvane/pdf` 0.1: PDFs (invoices, reports) from React templates, no headless browser | Accepted (2026-12-29); released: `@strutvane/pdf` 0.1.0 |
| [0033](0033-media-library.md) | `@strutvane/media-library` 0.1: media attached to any record (collections, conversions, responsive images, signed links) | Accepted (2026-12-28); released: `@strutvane/media-library` 0.1.0 |
| [0034](0034-feature-flags.md) | `@strutvane/feature-flags` 0.1: typed flags per user, tenant or plan, deterministic rollouts, overrides and an admin API | Accepted (2026-12-28); released: `@strutvane/feature-flags` 0.1.0 |
| [0035](0035-webhooks.md) | `@strutvane/webhooks` 0.1: signed outgoing webhooks with retries (Standard Webhooks), and incoming verification | Accepted (2026-12-29); released: `@strutvane/webhooks` 0.1.0 |
| [0036](0036-mail-templates.md) | `@strutvane/mail-templates` 0.1: editable, per-tenant transactional mail templates (versions, preview, send-test) | Accepted (2026-12-29); released: `@strutvane/mail-templates` 0.1.0 |
| [0037](0037-resource-views.md) | `@strutvane/resource-views` 0.1: Kanban boards and calendars over any resource, moves through the resource's own CRUD API | Accepted (2026-12-28); built, not on npm yet |
| [0038](0038-notification-channels.md) | `@strutvane/notification-channels` 0.1: Slack, Teams, SMS and web push channels with a preference centre | Accepted (2026-12-29); released: `@strutvane/notification-channels` 0.1.0 |
| [0039](0039-translations.md) | `@strutvane/translations` 0.1: database-backed UI strings and translatable model content | Accepted (2026-12-29); built, not on npm yet |
| [0040](0040-form-builder.md) | `@strutvane/form-builder` 0.1: admin-designed forms, server-side validation, versioned definitions, submissions with CSV export | Accepted (2026-12-29); built, not on npm yet |
| [0041](0041-workflows.md) | `@strutvane/workflows` 0.1: state machines, durable workflows and approvals | Accepted (2026-12-29); built, not on npm yet |

## Template

```md
# RFC-NNNN: Title
- Status: Draft
- Created: YYYY-MM-DD
- Affects: <packages>

## Summary
## Motivation
## Design (with examples)
## Compatibility & migration
## Alternatives
## Open questions
```
