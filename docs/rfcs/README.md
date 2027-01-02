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
| [0012](0012-inspector.md) | `@strutvane/inspector` 0.1: a request inspector (requests, queries, jobs, notifications, exceptions) | Accepted (2026-12-12) |
| [0013](0013-dashboards.md) | `@strutvane/dashboards` 0.1: declared admin dashboards computed on the server | Accepted (2026-12-12) |
| [0014](0014-query-aggregates.md) | Query aggregates, group by, time buckets, row selection and `AbortSignal` (framework#41) | Accepted (2026-12-12) |
| [0015](0015-observability.md) | `@strutvane/observability` 0.1: OpenTelemetry traces and metrics, and a Prometheus endpoint | Accepted (2026-12-28) |
| [0016](0016-admin-screens-from-manifest.md) | Admin screens from the manifest: generic `table-timeline` and `widget-grid` screens for add-ons (decision #144, framework#42) | Accepted (2026-12-12) |
| [0017](0017-activity-log.md) | `@strutvane/activity-log` 0.1: per-record change history and an activity feed | Accepted (2026-12-28) |
| [0018](0018-settings.md) | `@strutvane/settings` 0.1: typed, database-backed app, tenant and user settings | Accepted (2026-12-28) |
| [0019](0019-agent-tools.md) | `@strutvane/agent-tools` 0.1: AGENTS.md for the app and a read-only local MCP server | Accepted (2026-12-28) |
| [0020](0020-relations-to-users.md) | Relations to users through a user directory: author pickers and `?include=author` (acceptance J-06) | Accepted (2026-12-28) |
| [0021](0021-comments.md) | `@strutvane/comments` 0.1: threaded comments, mentions and reactions on any record | Accepted (2026-12-28) |
| [0022](0022-tags.md) | `@strutvane/tags` 0.1: tenant-scoped typed tags on any model | Accepted (2026-12-28) |
| [0023](0023-privacy.md) | `@strutvane/privacy` 0.1: personal-data export, erasure, consent and retention | Accepted (2026-12-28) |
| [0024](0024-api-explorer.md) | `@strutvane/api-explorer` 0.1: an interactive API explorer with same-origin try-it-out | Accepted (2026-12-28) |
| [0025](0025-social-accounts-binding.md) | Social accounts binding: `SocialAccounts` in the framework, bound by `@strutvane/auth` (acceptance D-12) | Accepted (2026-12-28) |
| [0026](0026-dev-tool-access-tokens.md) | Access tokens for developer tools: `INSPECTOR_TOKEN`, aligned with `LOG_VIEWER_TOKEN` (acceptance D-07; amends 0004 and 0012) | Accepted (2026-12-28) |
| [0027](0027-framework-0.5.5-0.5.7-surface.md) | New public surface in framework 0.5.5–0.5.7 (a record of what shipped): migration error codes, `ResourceCatalog` + `ResourceCatalogToken`, the `generatedResources` opt-in, teams generators, `APP_REQUIRE_HTTPS`, browser 404s (amends 0003) | Accepted (2026-12-28); Amendment 1 accepted (2026-12-29, decision #173): the 0.6 surface (`generatedResources` in `config/api.ts`, `GeneratedResourcesToken`, `roleNames()`, `ambiguous_resource_type`, `schema.table` global, public-API check) |
| [0028](0028-design-strata-and-default-switch.md) | `@strutvane/design-strata` (Strata, the official design) and the switch of the default design | Accepted (2026-12-28) |
| [0029](0029-framework-extension-points.md) | Framework extension points for add-ons: tenancy reads, one tenant error, redaction profiles, model catalog, database settings, process trees, private disks, tenant directory, package-table models | Accepted (2026-12-28) |
| [0030](0030-auth-kits-optional-auth-and-recovery.md) | Auth kits (`none`/`api`/`headless`/`basic`/`full`), optional auth at install, and `node strut auth:recover` | Accepted |
| [0031](0031-oauth-server.md) | OAuth server: OAuth 2.1 / OpenID Connect provider (`@strutvane/oauth-server`) | Accepted (2026-12-28) |
| [0032](0032-pdf.md) | `@strutvane/pdf` 0.1: PDFs (invoices, reports) from React templates, no headless browser | Accepted (2026-12-29) |
| [0033](0033-media-library.md) | `@strutvane/media-library` 0.1: media attached to any record (collections, conversions, responsive images, signed links) | Accepted (2026-12-28) |
| [0034](0034-feature-flags.md) | `@strutvane/feature-flags` 0.1: typed flags per user, tenant or plan, deterministic rollouts, overrides and an admin API | Accepted (2026-12-28) |
| [0035](0035-webhooks.md) | `@strutvane/webhooks` 0.1: signed outgoing webhooks with retries (Standard Webhooks), and incoming verification | Accepted (2026-12-29) |
| [0036](0036-mail-templates.md) | `@strutvane/mail-templates` 0.1: editable, per-tenant transactional mail templates (versions, preview, send-test) | Accepted (2026-12-29) |
| [0037](0037-resource-views.md) | `@strutvane/resource-views` 0.1: Kanban boards and calendars over any resource, moves through the resource's own CRUD API | Accepted (2026-12-28) |
| [0038](0038-notification-channels.md) | `@strutvane/notification-channels` 0.1: Slack, Teams, SMS and web push channels with a preference centre | Accepted (2026-12-29) |
| [0039](0039-translations.md) | `@strutvane/translations` 0.1: database-backed UI strings and translatable model content | Accepted (2026-12-29) |
| [0040](0040-form-builder.md) | `@strutvane/form-builder` 0.1: admin-designed forms, server-side validation, versioned definitions, submissions with CSV export | Accepted (2026-12-29) |
| [0041](0041-workflows.md) | `@strutvane/workflows` 0.1: state machines, durable workflows and approvals | Accepted (2026-12-29) |
| [0042](0042-addon-seams-0-7.md) | Add-on seams for framework 0.7: a vetted fetch for user-supplied URLs, tenancy context reads, safe writes (`update()`, `lockForUpdate()`), a configurable locale list, secret helpers, the event tenant, one clock, query timing, small exports; later batches sketched | Accepted (2026-12-29) |
| [0046](0046-resource-api-extras.md) | Resource API extras: `/options`, `/count`, `/export`, bulk create/update/delete, trash (`/trashed`, force delete, bulk restore), and related data (`include=*`, nested includes, related list routes, `withCount`) | Accepted 2027-01-01 (#177) |
| [0048](0048-storage-parity.md) | Storage parity with Laravel's File Storage: disk operations (copy, move, cross-disk copies, append, directories, visibility, downloads), scoped / read-only / read-through disks, `Storage.build`, storage drivers from packages (framework#204), `Storage.fake`, `storage:unlink`, local permissions; FTP/SFTP specified for `@strutvane/storage` | Accepted 2027-01-01 (#178) |
| [0049](0049-scheduled-work-per-tenant.md) | Scheduled work once per tenant: `schedule.…().eachTenant()` runs a task inside each tenant of the `TenantDirectory` (failure, timeout and lock rules, audit logs), and auth binds the directory over its teams (framework#210) | Draft |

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
