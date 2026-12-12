# RFC-0016: Admin screens from the manifest (generic screen types for add-ons)

- **Status:** Accepted (2026-12-12, by the project lead, with the answers in §8)
- **Created:** 2026-12-12
- **Affects:** framework (`@strutvane/framework/contracts` manifest types, a screen registry and its container token, the manifest built at `/.well-known/strutvane.json`), ui (two generic screens, the manifest parser, the sidebar), inspector and dashboards (they register screens; small additive changes to their JSON).
- **Amends:** [RFC-0001](0001-contracts-v0.md) (`ResourceManifest`, additive). Builds on decision **#144** (`spikes/CONSISTENCY-2026-11-15.md`) and **#147** ("the manifest entry shape needs its own RFC").
- **Related:** [RFC-0003](0003-errors-and-messages.md) (problems and catalogs), [RFC-0011](0011-manifest-many-to-many.md) (the last additive manifest change; same compatibility pattern), [RFC-0012](0012-inspector.md), [RFC-0013](0013-dashboards.md), framework issue vishwajit-vm/strutvane-framework#42 (add-on extension points), integration map [docs/17](../17-integration-map.md) §2 mechanisms 2 and 6.

All claims about current code were read on 2026-12-12 from these commits: framework `origin/main` 3d50dd1 (0.4.2), ui `origin/main` d4d4d88 (0.4.0), inspector `origin/main` bc79546 (0.1.0), dashboards `origin/main` a1cc513 (0.1.0). Paths below are relative to each repo.

## 1. Summary

An add-on describes each of its admin pages as a **screen entry**: an id, a title, a sidebar slot, a **generic screen type**, and the JSON endpoints the page reads. It registers the entry at boot with the framework's **screen registry** (a container token). The framework serves, in the manifest, only the entries **this actor** may see (deny by default). `@strutvane/ui` draws two screen types, with the look from the design package:

- **`table-timeline`**: a newest-first table with cursor paging, tabs, declared filters, a detail panel and drill-down links to other screens. The inspector uses it.
- **`widget-grid`**: a 12-column grid of `stat`, `line`, `bar` and `table` widgets with a period control. Dashboards use it, one screen per dashboard.

```json
{ "manifestVersion": 1, "app": { "name": "Acme", "apiVersion": "" }, "generatedAt": "…", "resources": [ … ],
  "screensVersion": 1,
  "screens": [
    { "id": "dashboards.sales", "type": "widget-grid", "typeVersion": 1, "path": "/dashboards/sales",
      "title": "Sales", "nav": { "group": "Dashboards", "icon": "layout-dashboard", "order": 100 },
      "layout": { "endpoint": "/api/_dashboards/sales" } } ] }
```

No add-on ships React code, no add-on imports another, and `ui` imports no add-on. The server stays the authority: every endpoint checks access again. The manifest only decides what the UI shows.

## 2. Motivation

Decision #144 chose option A: add-ons ship no UI of their own, and `@strutvane/ui` draws their pages from their JSON API plus manifest entries. Today nothing carries those entries:

- **The manifest has no member for non-resource pages.** `ResourceManifest` is `{ manifestVersion, app, generatedAt, resources }` (`src/contracts/manifest.ts`, framework). `buildAppManifest` builds it only from resource routes and `.strutvane/resources.json` (`src/http/app/manifest.ts`). Under the v2 runtime the manifest runs no `manifest.build` handlers (docs/17 §4, and `#manifest` in `src/foundation/application.ts` calls `buildAppManifest` directly). An add-on can't add anything to it.
- **The navigation registry is collected but never served.** `app.navigation` (`src/foundation/navigation.ts`, `NavigationRegistry`, created in `src/foundation/application.ts` line 450) has no reader in the framework: no route and no manifest member uses it (searched `src/` for `navigation`). So the sidebar entries that dashboards adds (`addNavigation`, `src/provider.ts` line 251, dashboards) never reach the browser.
- **The UI has a slot for package pages but no data for it.** `sidebarEntries(manifest, { extra, can })` (`src/core/navigation.ts`, ui) shows `extra` entries only when the app passes them and `can(permission)` says yes; the default `can` denies. `<StrutvaneApp sidebar={…}>` passes them through (`src/react/StrutvaneApp.tsx` around line 596). Nothing fills them from the server, and there is no page component for them.
- **Core providers can't reach `navigation` with types.** A core `Provider.boot(app)` is typed with the core `Application` (`src/core/application.ts`), which has no `navigation`. The v2 app passes itself at run time (`#adapt`, `src/foundation/application.ts`), so dashboards finds it with a structural check (`isNavigation`, dashboards `src/provider.ts`). Framework#42 lists this gap, and "the manifest can't list add-on endpoints or screens", as missing extension points.
- **Each add-on's JSON has its own paging shape.** The inspector answers `{ data, next_cursor }` (`src/http/handler.ts`, inspector). The framework's list contract is `ListResult` = `{ data, meta: { page: { size, hasMore, nextCursor? } } }` (`src/contracts/list-query.ts`, framework). A generic screen needs one shape.

Without a shared shape, each add-on would need its own page code, which is the rejected option B.

## 3. Design

### 3.1 The contract: served screen entries (additive)

These types go into `@strutvane/framework/contracts` (`src/contracts/manifest.ts`, next to `ResourceManifest`), so the framework and ui compile against one definition.

```ts
/** Version of the common screen-entry shape below. Independent of MANIFEST_VERSION. */
export const SCREENS_VERSION: 1 = 1

/** The generic screen types. Other strings are allowed so a newer server can send new types. */
export type ScreenType = 'table-timeline' | 'widget-grid' | (string & {})

/** Where a screen sits in the sidebar. Absent = no sidebar entry (reachable by link only). */
export interface ScreenNav {
  /** Sidebar group heading, e.g. "Developer". ≤ 40 characters. */
  readonly group?: string
  /** Icon name, `^[a-z0-9-]{1,40}$` (Tabler names, decision #57). The design draws it, or nothing. */
  readonly icon?: string
  /** Position inside its group; lower first (decision #50). */
  readonly order?: number
}

/** Fields every screen entry has. */
export interface ScreenBase {
  /**
   * Stable id, namespaced by the package: `inspector`, `dashboards.sales`.
   * `^[a-z][a-z0-9_-]*(\.[a-z0-9][a-z0-9_-]*)*$`, ≤ 64 characters.
   */
  readonly id: string
  readonly type: ScreenType
  /** Version of this type's config and data contract (§3.5, §3.6). */
  readonly typeVersion: number
  /** In-app path of the page, e.g. `/dashboards/sales`. Plain segments, no `:params`. */
  readonly path: string
  /** Page title (plain text, ≤ 80 characters, already in the request's locale). */
  readonly title: string
  /** One-line description (plain text, ≤ 200 characters). */
  readonly description?: string
  readonly nav?: ScreenNav
}

/** A value format the UI knows how to draw as text. */
export type ScreenValueFormat =
  | 'text' | 'code' | 'number' | 'duration-ms' | 'datetime' | 'badge' | 'id' | 'json'

/** A dotted path into a row: `summary`, `content.sql`. ≤ 4 segments of `[A-Za-z_][A-Za-z0-9_]*`. */
export type ScreenDataKey = string

export interface ScreenColumn {
  readonly key: ScreenDataKey
  readonly label: string
  readonly format: ScreenValueFormat
}

export interface ScreenField extends ScreenColumn {
  /** Show the field only when another field equals a value (e.g. SQL only for `type = query`). */
  readonly showIf?: { readonly key: ScreenDataKey; readonly equals: string }
}

/** A filter the screen offers. `param` is the query parameter sent to the list endpoint. */
export type ScreenFilter =
  | { readonly kind: 'enum'; readonly param: string; readonly label: string
      readonly options: readonly { readonly value: string; readonly label: string }[] }
  | { readonly kind: 'text'; readonly param: string; readonly label: string; readonly maxLength: number }

/** A preset of filters shown as a tab ("Queries" = `type=query`). */
export interface ScreenTab {
  readonly id: string
  readonly label: string
  readonly filters: Readonly<Record<string, string>>
}

/**
 * A drill-down link: open another screen (or this one) with filters taken from a row.
 * Values are literals or `{key}` placeholders read from the row. Never a URL.
 */
export interface ScreenLink {
  readonly label: string
  readonly from: 'row' | 'detail'
  /** Target screen id. Always a screen in this actor's manifest (§3.4, final pass). */
  readonly screen: string
  readonly filters: Readonly<Record<string, string>>
  /** Show the link only when this key is not null or empty. */
  readonly when?: ScreenDataKey
}

/** A `table-timeline` screen (type version 1). */
export interface TableTimelineScreen extends ScreenBase {
  readonly type: 'table-timeline'
  readonly typeVersion: 1
  readonly list: {
    /** Same-origin path (§3.2), e.g. `/_strutvane/inspector/api/entries`. */
    readonly endpoint: string
    readonly cursorParam: string
    readonly limitParam: string
    readonly pageSize: { readonly default: number; readonly max: number }
    readonly order: 'newest-first' | 'oldest-first'
  }
  /** The row member that identifies a row (and fills `{…}` in `detail.endpoint`). */
  readonly rowKey: ScreenDataKey
  /** The row member holding the time (epoch milliseconds or ISO 8601). */
  readonly timeField: ScreenDataKey
  readonly columns: readonly ScreenColumn[]
  readonly filters: readonly ScreenFilter[]
  readonly tabs?: readonly ScreenTab[]
  /** Optional time window parameters, when the endpoint supports them. */
  readonly timeRange?: { readonly fromParam: string; readonly toParam: string
                         readonly presets: readonly string[] }
  readonly detail?: { readonly endpoint: string; readonly fields: readonly ScreenField[] }
  readonly links?: readonly ScreenLink[]
  /** Poll the first page every N seconds (≥ 10) while the page is visible. Absent = no polling. */
  readonly refresh?: { readonly seconds: number }
}

/** A `widget-grid` screen (type version 1). The widgets come from the layout endpoint (§3.6). */
export interface WidgetGridScreen extends ScreenBase {
  readonly type: 'widget-grid'
  readonly typeVersion: 1
  readonly layout: { readonly endpoint: string }
  /** Re-fetch every widget every N seconds (≥ 30) while the page is visible. */
  readonly refresh?: { readonly seconds: number }
}

/** What the manifest carries. A UI ignores entries whose type or version it doesn't know. */
export type ScreenDescriptor = TableTimelineScreen | WidgetGridScreen | (ScreenBase & Readonly<Record<string, unknown>>)

export interface ResourceManifest {
  // … unchanged members …
  /** RFC-0016. Absent from older servers and when the actor may see no screen. */
  readonly screensVersion?: typeof SCREENS_VERSION
  readonly screens?: readonly ScreenDescriptor[]
}
```

**What is not served.** The permission or check that guards a screen stays on the server (§3.3). The UI has nothing to decide with it, because the list is already filtered for this actor, so the manifest doesn't tell a client which permission names exist.

**Why a top-level member and not resources.** A screen has no fields, capabilities or CRUD routes. A pseudo-resource would show up in every place that reads `resources` (tables, the command palette, relation pickers) and break them. ui 0.4.0's `parseManifest` builds a new object from the members it knows (`src/core/manifest-client.ts`, ui), so it drops `screens` silently. That makes the new member invisible to it (§5).

### 3.2 Endpoints and placeholders

Every endpoint in an entry is a **same-origin absolute path**: it starts with exactly one `/`, its segments match `[A-Za-z0-9._~-]+` or are one `{key}` placeholder, it contains no `.` or `..` segment, no `?`, `#`, `\` or `%`, and is at most 200 characters. The framework checks this at registration. The UI checks it again and resolves the path against the origin the manifest came from, never another. A placeholder must name the screen's `rowKey`. Its value is encoded per segment (`encodeURIComponent`), like record ids in `src/core/http-client.ts` (ui).

The UI adds only the parameters the entry declares (`cursorParam`, `limitParam`, filter `param`s, `timeRange` params, and `period` for widgets). Parameter names must be plain identifiers (`^[a-z][a-z0-9_]{0,39}$`).

### 3.3 The framework seam: a screen registry behind a container token

```ts
// @strutvane/framework (foundation), token in @strutvane/framework/core
export const ScreenRegistryToken: Token<ScreenRegistry>

export interface ScreenRegistration {
  readonly screen: ScreenDescriptor
  /** Checked with the bound PermissionProvider: `can(actor, permission)`. */
  readonly permission?: Permission
  /** The add-on's own check (for example the inspector's gate). Runs after `permission`. */
  readonly visible?: (context: ScreenVisibilityContext) => boolean | Promise<boolean>
  /** `platform`: only actors without a tenant; `tenant`: only actors in a tenant; `any`. */
  readonly audience: 'platform' | 'tenant' | 'any'
}

export interface ScreenVisibilityContext {
  /** The actor in the form `http.onRequest` handlers receive (`HttpRequestHookPayload.actor`). */
  readonly actor: Actor | null
  readonly tenant: TenantContext | undefined
  readonly request: Request
  readonly clientAddress: string | undefined
}

export interface ScreenRegistry {
  /** Add a screen. Call in `boot()`. Throws BootError on an invalid or duplicate entry. */
  add(registration: ScreenRegistration): void
}
```

- **Where it lives.** The registry is a framework service, bound by the v2 `Application` in its own `register` phase, so every provider's `boot()` can reach it with `app.make(ScreenRegistryToken)`. That includes core `Provider` objects, which see only the core `Application` type. It uses integration map mechanism 2 (a container token), so a provider no longer needs the structural `navigation` check (framework#42, last item). The served entries use mechanism 6 (HTTP + manifest). **No new mechanism.** docs/17 §3 gets one row (done in this PR, marked proposed).
- **Deny by default.** A registration needs `permission`, `visible`, or both, or `add` throws `BootError('screen_without_access_rule')`. At manifest time an entry is served only when **all** of these hold:
  1. its `audience` matches the actor (a `platform` screen is never served to an actor with a `tenantId`);
  2. if `permission` is set, the PermissionProvider bound to `PermissionProviderToken` allows it. **With no provider bound, a `permission` check denies in every environment.** This matches dashboards' rule (RFC-0013, Access 4). It is stricter than the CRUD API's local allow-all (`src/http/permissions.ts`), because a hidden screen costs nothing and a shown one invites a request;
  3. if `visible` is set, it returns `true`. If it throws, returns anything but `true`, or takes more than 250 ms, the screen is omitted and the failure is logged at most once a minute. It never fails the whole manifest, because the manifest powers the whole admin.
  Decisions are memoised per manifest request.
- **Validation at `add`.** The framework checks the common shape and the shape of its own known types (ids, paths, endpoints §3.2, parameter names, data keys, label lengths, `pageSize.max ≤ 100`, `refresh` minimums, filter and tab ids unique). An entry with an unknown `type` is accepted when its common shape is valid: the type contract belongs to ui and the add-on, not to the framework. Errors are `BootError`s with codes `invalid_screen`, `duplicate_screen` and `duplicate_screen_path`, and a hint that names the member and the fix, like `NavigationRegistry.add` (`src/foundation/navigation.ts`).
- **Frozen after boot.** `add` after the app has booted throws `BootError('screen_registry_frozen')`, so the set of screens can't depend on timing or on requests.

### 3.4 Determinism: install, uninstall, install order

- **Order-free output.** Served screens are sorted by `nav.group` (ungrouped first), then `nav.order`, then `id`. This is the ui sidebar's order (`groupSidebar`, ui `src/core/navigation.ts`). It is never sorted by registration order, so the order of lines in `bootstrap/providers.ts` doesn't change the manifest.
- **Collisions fail the boot, whatever the order.** Two registrations with one `id`, or one `path`, throw at the second `add`. The message names both screens, so the failure is the same whichever provider runs first. At the last boot step (where the framework checks routes), a screen `path` that equals or sits inside a resource's UI path (`/<resource.path>`) throws `BootError('screen_path_conflict')`. The hint names the add-on's path setting (`uiPath` for dashboards). The UI's own routes (`/login`, `/forgot-password`, `/reset-password/…`, `/email/verify/…`) and the app's `routes` win over screens in the UI (§3.7).
- **The final pass at manifest time** (as in RFC-0011 §2) drops every `links` entry whose target screen is not in **this actor's** manifest. A link to an uninstalled add-on, or to a screen the actor may not see, then disappears instead of leaking its id. It also drops a `link.filters` key that the target screen doesn't declare as a filter `param`.
- **Install.** An add-on's installer already adds its provider to `bootstrap/providers.ts` (`src/install/patch.ts` in inspector and dashboards; framework#42 asks for a devkit helper). Registering a screen needs no new file, migration or config key. The screen appears once the provider boots.
- **Uninstall.** The uninstaller removes the provider line, so nothing registers the screen and it is gone from the next manifest. Screens keep no stored state (no table, no file), so there is nothing to clean up. The UI keeps the manifest only in memory (a TanStack query keyed by actor and tenant, `src/react/StrutvaneApp.tsx`).
- **Navigation.** A screen's `nav` is its sidebar entry. An add-on that registers a screen no longer calls `app.navigation.add` for that page. Whether `NavigationRegistry` is served too, or deprecated, is open question 4.

### 3.5 `table-timeline`: data contract and rendering

**List endpoint.** `GET {list.endpoint}?{cursorParam}=…&{limitParam}=…&<declared filters>` answers `200` with the framework's `ListResult` (`src/contracts/list-query.ts`):

```json
{ "data": [ { "id": "0193…", "type": "query", "summary": "select …", "createdAt": 1765500000000, "…": "…" } ],
  "meta": { "page": { "size": 50, "hasMore": true, "nextCursor": "0193…" } } }
```

- `data` rows are JSON objects. Each has the `rowKey` member (a string or number) and the `timeField` member (epoch milliseconds or an ISO 8601 string).
- The cursor is opaque to the UI. The UI sends back `nextCursor` exactly as received and never builds one. "Load older" appends the next page while `hasMore` is `true`. With `refresh`, the UI polls the first page only while the document is visible and merges new rows by `rowKey` at the top. It never polls faster than every 10 s, and stops after a 429 until `Retry-After` has passed.
- `limit` is between 1 and `pageSize.max`. The UI starts at `pageSize.default`.
- Filters and the active tab are kept in the UI page's query string (`/inspector?type=query&request_id=…`), so a drill-down is a link that can be bookmarked. The UI sends only declared filter params. An `enum` filter sends only a declared option, and a `text` filter sends at most `maxLength` characters. The server validates again, so a hand-edited UI URL gets the endpoint's own 400/422.

**Detail endpoint.** `GET {detail.endpoint with {rowKey} filled}` answers `200 { "data": { … } }`, the same shape the inspector already returns (`src/http/handler.ts`, inspector). The detail panel opens beside the table (a drawer on narrow screens) and lists `detail.fields`. Fields whose `showIf` doesn't match are hidden. `links` with `from: 'detail'` show under the fields.

**Rendering rules (all formats are text).**

| Format | Drawn as |
|---|---|
| `text` | a text node, truncated in tables with the full value in the detail |
| `code` | a `<pre>` text node, monospace, wrapped, with a copy button (copies text) |
| `number`, `duration-ms` | `Intl.NumberFormat` in the UI's locale; `duration-ms` with a unit |
| `datetime` | the viewer's local time, the UTC value in the title attribute |
| `badge` | the design's `Badge` slot with the value as text. The tone comes from the value class (`2xx`/`ok` neutral, `4xx`/`slow` warning, `5xx`/`failed` danger) |
| `id` | monospace text |
| `json` | a collapsible key/value tree of text nodes. At most 6 levels and 200 keys are drawn before a "show more" |

Missing or `null` values show as an em dash. Data keys are read with own-property lookups only (`Object.hasOwn`, as in ui `src/core/registry.ts`), so `__proto__` or `constructor` can't reach the prototype. The framework already refuses such names at registration.

**Empty, loading and error states.** Strings come from the ui catalog (RFC-0003, `src/core/messages.ts` in ui), under new keys `ui.screen.*`:

| Situation | Shown |
|---|---|
| loading | `Skeleton` rows |
| no rows, no filter | the `Empty` illustration and `ui.screen.empty` ("Nothing here yet.") |
| no rows with filters | `ui.screen.emptyFiltered` with a "Clear filters" button |
| `401` | the existing "sign in again" dialog over the page (`StrutvaneApp`'s 401 handling) |
| `403` / `404` from the list endpoint | the same "not found or no access" page as an unknown path (no enumeration) |
| `404` from the detail endpoint | `ui.screen.rowGone` in the panel ("This entry no longer exists."), because entries are pruned |
| `400` / `422` | the problem's issues next to the filter they name (`issues[].path`), otherwise a banner |
| `429` | `ui.problem.code.rate_limited`, retried after `Retry-After` |
| `503` | `ui.problem.unavailable` and a Retry button |
| other `5xx`, network | `ui.problem.server` / `ui.problem.network`. A 5xx `detail` is never shown (ui `src/core/problems.ts`) |

Problems are read with ui's existing `problemFromResponse` (RFC 9457, lowercase codes). The message is looked up as `ui.problem.code.<code>`. If that key is missing, it falls back to the code's status class. For 4xx, the server's `title`/`detail` are shown as text, as ui already does. Add-on codes such as `inspector_invalid_query` therefore need no ui release to be shown sensibly. The add-on's own catalog supplies the words (§3.8).

### 3.6 `widget-grid`: data contract and rendering

**Layout endpoint.** `GET {layout.endpoint}` answers `200`:

```ts
interface WidgetGridLayout {
  readonly version: 1
  readonly widgets: readonly {
    readonly name: string                       // `^[a-z][a-z0-9_-]*$`
    readonly display: 'stat' | 'line' | 'bar' | 'table'
    readonly label: string
    readonly description: string | null
    readonly span: number                        // 1–12 columns
    readonly periods: readonly string[]          // `<n><h|d|w|m|y>`; first = default; may be empty
    readonly format: 'number' | 'currency' | 'percent'
    readonly href: string                        // same-origin path (§3.2), no query string
  }[]
}
```

This is dashboards' `DashboardView` (`src/shared/contract.ts`, dashboards), with one additive member, `display`. A UI that finds no `display` derives it from dashboards' `kind`: `stat` → `stat`, `trend` → `line`, `table` → `table`. The layout stays an endpoint instead of living in the manifest because it is computed **per actor**: a widget whose model the actor may not read is left out (RFC-0013, Access 3). Doing that for every dashboard on every manifest request would run every widget's policy checks just to draw the sidebar.

**Widget data.** `GET {href}?period=<p>` answers dashboards' `WidgetData` (`src/shared/contract.ts`, dashboards): `stat` → `{ value, previous, previousWindow, change }`, `trend` → `{ interval, points: [{ start, value }] }` (drawn as `line` or `bar` by `display`), `table` → `{ groupBy, rows: [{ key, value }], truncated }`, each with `window`, `period` and `computedAt`. The UI checks that the data's `kind` fits the widget's `display`. If it doesn't, that card shows `ui.screen.widgetError`.

**Time-range control.** The page header shows one period control. Its options are the periods that **every** widget with periods lists, in the first widget's order. The UI sends the chosen period to each such widget. A widget with other periods keeps a small control of its own. When no period is shared, there is no page control, only per-widget controls. The choice is kept in the page's query string (`?period=30d`). Whether dashboards should instead declare dashboard-level periods is open question 6.

**Fetching.** Widgets are fetched one by one (as RFC-0013 intends), at most 4 at a time from the UI (dashboards' default `maxConcurrent` is 4). Each card loads, fails and retries on its own, so one slow or forbidden widget never blanks the page.

**Drawing.** Each card uses the design's `Card` slot. `stat` shows the formatted value and the change (with an arrow and a text label, never colour alone). `line` and `bar` are inline SVG geometry drawn by ui, using design tokens for colour. `table` uses the `Table` slot, with "and more" when `truncated`. Every chart has a visually hidden table of its points for screen readers. How the look of charts is shared with the designs is open question 2.

**States.** Strings come from the catalog: whole page `401` → sign-in dialog; layout `403`/`404` → "not found or no access"; layout with no widgets → `ui.screen.noWidgets`. A widget `404` removes that card and re-reads the layout once, because the widget was hidden for this actor. `422 period_not_allowed` → the widget falls back to its default period. `422` with the row-cap message → shown on the card (the server's 4xx text). `429`/`503` → the card shows the catalog message and retries after `Retry-After`. `stat` with `value: null` → an em dash. A trend whose points are all `null` → `ui.screen.noData`.

### 3.7 How ui wires screens in

- **Parser.** `parseManifest` (ui `src/core/manifest-client.ts`) reads `screensVersion` and `screens` defensively, like RFC-0011's `relations`. With an unknown `screensVersion`, the whole member is ignored with a warning. A malformed entry, an unknown `type` or `typeVersion`, or an entry with a bad path, endpoint, id or data key is **dropped with a warning**. It never refuses the manifest, because the resources must keep working. Ids and paths must be unique after parsing; duplicates are dropped.
- **Routes.** Each kept screen gets a route at its `path`. Precedence: the app's `routes` prop, then ui's built-in pages (sign-in, password reset, email verification), then screens, then resource pages. An unknown path still shows the same "not found or no access" page.
- **Sidebar.** Each screen with `nav` becomes a `SidebarEntry` with `name: screen:<id>`. It goes into `sidebarEntries` next to resources, without `can()`, because the server already filtered the list. The existing ordering rules apply (`groupSidebar`).
- **Command palette.** Screens are listed under their titles.
- **Caching.** Screen data is cached in TanStack Query under keys that start with the actor id and tenant (as the manifest key does in `StrutvaneApp`), and is cleared on sign-out, a tenant switch and impersonation changes.
- **Requests.** Screens send only `GET`, through ui's HTTP client conventions (credentials as configured, read retries on 5xx and network errors, problems typed).

### 3.8 Messages (RFC-0003)

- **UI strings** (empty states, buttons, "Load older", "Clear filters", period names such as "Last 30 days", tab headings it adds itself) live in the ui catalog under `ui.screen.*`. Apps override or translate them through the registry `messages` override (`src/core/registry.ts`, ui).
- **Add-on strings** (titles, descriptions, column and filter labels, tab labels) are plain text that the add-on produces **from its own catalog** when it registers the screen, in the app's default locale. Dashboards already has one (`DASHBOARDS_MESSAGES_EN`, `src/shared/messages.ts`); dashboard and widget labels are the app's own text. The inspector keeps its problem titles and hints in a code table (`PROBLEMS`, `src/errors.ts`), and some `detail` strings are built in code (`src/http/query.ts`). As part of this work it moves them, and its new screen labels, into an `inspector.*` catalog. Per-request locales for add-on labels are open question 7.

## 4. The entries inspector and dashboards would declare

### 4.1 Inspector (one screen)

Registered in the inspector provider's `boot()` only when the inspector is active (RFC-0012 §3). The endpoints are built from `settings.path` (default `/_strutvane/inspector`, `src/settings.ts`). The permission is `INSPECTOR_VIEW_PERMISSION` = `inspector.view` (`src/access.ts`).

```ts
registry.add({
  audience: 'platform',                 // entries cross tenants (RFC-0012 §6)
  visible: (ctx) => admits({ gate: gate(), local: settings.local, environment, trustedProxies,
                              request: ctx.request, context: ctx }),   // the API's own rule, src/access.ts
  screen: {
    id: 'inspector', type: 'table-timeline', typeVersion: 1, path: '/inspector',
    title: 'Inspector', description: 'Requests, queries, exceptions, jobs and notifications.',
    nav: { group: 'Developer', icon: 'activity', order: 10 },
    list: { endpoint: `${settings.path}/api/entries`, cursorParam: 'cursor', limitParam: 'limit',
            pageSize: { default: 50, max: 100 }, order: 'newest-first' },  // DEFAULT_LIMIT / MAX_LIMIT, src/http/query.ts
    rowKey: 'id', timeField: 'createdAt',
    columns: [
      { key: 'createdAt', label: 'Time', format: 'datetime' },
      { key: 'type', label: 'Type', format: 'badge' },
      { key: 'summary', label: 'Summary', format: 'text' },
      { key: 'status', label: 'Status', format: 'badge' },
      { key: 'durationMs', label: 'Duration', format: 'duration-ms' },
    ],
    tabs: [
      { id: 'all', label: 'All', filters: {} },
      { id: 'requests', label: 'Requests', filters: { type: 'request' } },
      { id: 'queries', label: 'Queries', filters: { type: 'query' } },
      { id: 'exceptions', label: 'Exceptions', filters: { type: 'exception' } },
      { id: 'jobs', label: 'Jobs', filters: { type: 'job' } },
      { id: 'notifications', label: 'Notifications', filters: { type: 'notification' } },
    ],
    filters: [
      { kind: 'enum', param: 'type', label: 'Type', options: ENTRY_TYPES.map((t) => ({ value: t, label: … })) },
      { kind: 'text', param: 'status', label: 'Status', maxLength: 32 },          // STATUS, src/http/query.ts
      { kind: 'text', param: 'request_id', label: 'Request id', maxLength: 64 },  // REQUEST_ID
    ],
    detail: {
      endpoint: `${settings.path}/api/entries/{id}`,
      fields: [
        { key: 'summary', label: 'Summary', format: 'text' },
        { key: 'requestId', label: 'Request id', format: 'id' },
        { key: 'content.sql', label: 'SQL', format: 'code', showIf: { key: 'type', equals: 'query' } },
        { key: 'content.stack', label: 'Stack', format: 'code', showIf: { key: 'type', equals: 'exception' } },
        { key: 'content', label: 'Details', format: 'json' },
      ],
    },
    links: [
      { from: 'row', label: 'Same request', screen: 'inspector',
        filters: { request_id: '{requestId}' }, when: 'requestId' },
    ],
    refresh: { seconds: 10 },
  },
})
```

The row members are the stored `Entry` (`id`, `type`, `requestId`, `status`, `durationMs`, `summary`, `content`, `createdAt`; `src/entry.ts`). The `content` members named above come from the watchers (`src/watchers/query.ts`: `sql`; `src/watchers/exception.ts`: `stack`).

**Inspector changes:**
1. The list response gains `meta: { page: { size, hasMore, nextCursor } }`. `next_cursor` stays until 0.2 for 0.1 clients (additive).
2. The screen registration above, skipped with a debug log when `ScreenRegistryToken` is not bound (an older framework).
3. An `inspector.*` message catalog (§3.8).
4. `visible` reuses `admits`, so the screen shows exactly when the API would answer. With a cross-origin admin, the API refuses the browser (the `Sec-Fetch-Site` rule, RFC-0012 §6). The screen then shows "not found or no access", which is the right answer.

### 4.2 Dashboards (one screen per dashboard)

Registered in the dashboards provider's `boot()`, one per dashboard. This replaces `addNavigation` (`src/provider.ts` line 251), which stays as a fallback only when `ScreenRegistryToken` is missing.

```ts
for (const dashboard of dashboards)
  registry.add({
    audience: 'any',
    permission: dashboard.permission,                 // e.g. 'dashboards.sales' (RFC-0013, Access 2)
    screen: {
      id: `dashboards.${dashboard.name}`, type: 'widget-grid', typeVersion: 1,
      path: `${cfg.uiPath ?? '/dashboards'}/${dashboard.name}`,
      title: dashboard.label,
      ...(dashboard.description === null ? {} : { description: dashboard.description }),
      ...(cfg.navigation === false ? {} : {
        nav: { group: cfg.navigationGroup ?? 'Dashboards', icon: dashboard.icon, order: dashboard.order } }),
      layout: { endpoint: `${basePath}/${dashboard.name}` },   // GET {base}/{dashboard}; default base /api/_dashboards
      refresh: { seconds: 60 },                                // the default cache TTL
    },
  })
```

`icon` defaults to `layout-dashboard` and `order` to 100 (`src/server/define.ts`, dashboards).

**Dashboards changes:**
1. `WidgetSummary` gains `display` (additive; wire `version` stays 1). A `trend` widget gets an optional `chart: 'line' | 'bar'` definition option (default `line`).
2. The registration above.
3. `addNavigation` becomes the fallback for older frameworks.

The layout and data endpoints are unchanged. Their access rules (no actor → 401; a dashboard without permission → 404; a hidden widget → 404) already match the UI states in §3.6.

## 5. Compatibility & migration

| Combination | Result |
|---|---|
| new framework + ui 0.4.0 | `screens` is dropped by the old parser (it rebuilds the manifest from the members it knows). Nothing changes on screen |
| old framework + new ui | no `screens` member → no screens; resources work as today |
| new add-on + old framework | `app.container.has(ScreenRegistryToken)` is false → no registration (debug log); dashboards keeps its navigation fallback; the JSON APIs work as before |
| new add-on + new framework + ui 0.4.0 | the APIs work; no screens drawn (as today) |

- **Additive everywhere.** `manifestVersion` stays `1`. Dashboards' wire `version` stays `1`. The inspector's list response only gains a member.
- **Versioning the shape.** `screensVersion` versions the common entry shape (§3.1). `typeVersion` versions each type's config **and** its data contract (§3.5, §3.6). Adding an optional member keeps both. Removing a member, changing a meaning or a data shape bumps them. A UI supports a set of type versions and drops entries outside it with a warning. An add-on that needs a newer type version raises its own `@strutvane/ui` compatibility note; it never imports ui.
- **Release.** Like RFC-0011, this is a patch in the 0.4 line (0.4.N), not a minor: the add-ons' `^0.4.0` framework peers keep working (open question 3). The ui release that draws screens raises its framework peer floor to that 0.4.N.
- **RFC-0011** also extends `ResourceManifest` (`relations`; not yet on framework `main`, whose `manifest.ts` has no such member). The two changes are independent and can land in either order.

## 6. Security

### 6.1 Threat model

| Threat | Mitigation | To be tested by |
|---|---|---|
| **A screen reveals that a page or permission exists** to someone who may not use it | Per-actor manifest, deny by default (§3.3): no access rule → boot error; no PermissionProvider → `permission` denies; `visible` failure → omitted. Permission names are not served. Links to screens the actor can't see are dropped (§3.4). Hidden and unknown pages look the same in ui | framework: manifest tests per actor (guest, tenant actor, platform actor, no provider, throwing and slow `visible`); ui: unknown-path parity test |
| **The UI as authority** (a hidden button treated as security) | Every endpoint checks access itself (RFC-0012 §6, RFC-0013 Access). The manifest is a hint; no endpoint reads it | inspector and dashboards attack tests stay as they are; a ui test that a forged entry gets the server's 403/404 |
| **Cross-tenant leakage** | `audience` (inspector = `platform`, never served to tenant actors); endpoints compute inside the request tenant (dashboards `runWithTenant`); the manifest is `private, no-store` with `vary: Cookie, Authorization` (`#manifest`, `src/foundation/application.ts`); ui caches are keyed by actor and tenant and cleared on switch | framework: audience tests; ui: cache-key and tenant-switch tests |
| **A forged or tampered manifest** (a proxy, a shared cache, a buggy or hostile add-on) | Endpoints must be same-origin paths (§3.2), checked by the framework at `add` and again by ui, and resolved only against the manifest's origin. So a manifest can't send the session to another host, and the page CSP's `connect-src 'self'` (`src/security/secure-headers.ts`, framework) is a second layer. Screens are GET-only: a forged entry can at most read what the actor may already read. A hostile add-on already runs code on the server; that is a supply-chain risk handled by the `.npmrc` and allow-script controls, not by this RFC | ui: parser fuzz test (fast-check) over endpoints, paths, ids and keys (`//evil`, `https:`, `\`, `%2e%2e`, `javascript:`, `__proto__`) |
| **XSS through add-on labels or recorded data** (the inspector stores attacker-controlled paths, user agents, SQL and messages) | Everything is drawn as React text nodes: no `dangerouslySetInnerHTML`, no Markdown, no HTML in any format, and `json` is drawn as a tree of text. Links are built by ui only from validated screen paths and declared filter values (URL-encoded), never taken from data. Icons are names from an allow-pattern, drawn by the design or not at all. Labels have length caps, and Unicode bidi controls (U+202A–U+202E, U+2066–U+2069) are stripped from labels to stop text spoofing | ui: a test suite feeding `<script>`, `<img onerror>`, `javascript:` and bidi strings through every format and label, asserting no element or attribute is created from them |
| **Prototype pollution or odd keys** | Data keys are validated at `add` and read with own-property lookups (§3.5) | framework and ui unit tests |
| **Request floods from the UI** (polling, many widgets) | Polling only while the document is visible, at no less than 10 s (timeline) or 30 s (grid); ≤ 4 widget requests at once; `Retry-After` honoured. The add-ons' own rate limits stay the guard | ui timer tests |
| **CSP** | No change needed. ui draws charts as SVG elements and adds no inline script, inline `<style>`, `eval` or new origin, so the nonce-based page CSP (`src/security/secure-headers.ts`) and the static UI CSP (`PAGE_CSP`, `src/http/static-files.ts`) both hold. Styling uses design classes and tokens. Any dynamic size is set through the DOM's style object, which `style-src` does not block *(to be confirmed against the browsers in the ui implementation)* | ui e2e run under the framework's page CSP with CSP violation reports as failures |
| **A slow or failing add-on check takes the admin down** | `visible` has a 250 ms budget per manifest request, is memoised, and fails closed for that screen only | framework test with a hanging `visible` |

### 6.2 What this RFC does not open

No new endpoint, no write, no new data. Screens describe endpoints that already exist and are already guarded. Actions on screens (the inspector's clear and prune, a dashboard refresh) would need POST, XSRF and confirmation, and are left to a later RFC (open question 8).

## 7. Alternatives

- **B: each add-on ships its own UI** (its own HTML/JS, like the log viewer's own HTML page today, `src/viewer/handler.ts` in `strutvane-logs`). Rejected by #144: every add-on repeats table, filter, paging, error and empty-state code; none gets the Crisp/Vivid look; each needs its own CSP, XSS review and accessibility work, and they drift apart.
- **C: separate `-ui` packages** (`@strutvane/inspector-ui`, …) that plug React components into ui. Rejected by #144: two more repos per add-on, and a `-ui` package must import ui's component API or ui must load add-on code, which crosses the "never import each other" rule or needs a plugin loader in the browser.
- **D: screens as pseudo-resources in `resources`.** Rejected (§3.1): it breaks every consumer of `resources`.
- **E: let add-ons add screens through a `manifest.build` hook.** Rejected for now: the v2 manifest runs no handlers (docs/17 §4), and a hook would make the final set depend on handler order. A registry with boot-time validation, frozen after boot, is simpler to reason about and test.
- **F: widget definitions inline in the manifest.** Rejected (§3.6): per-actor widget visibility would make every manifest request run every widget's policy checks.

## 8. Open questions

**Answered on acceptance (2026-12-12, the project lead took the coordinator's recommendations; decision #148):**
1. Id ownership: yes, the registry is scoped per package and enforces the package's prefix. *(Implementation note, 2026-12-13: the package name passed to `for()` is claimed by the caller, because providers are listed by the app and the kernel can't tell which package a provider came from. Ids are therefore namespaced so a collision names a package; this is **not** a trust boundary between add-ons, which are trusted in-process code.)*
2. Chart look: ui draws `line`/`bar` itself as minimal SVG with design tokens in 0.x; no new design slot.
3. Release line: ships in framework **0.5.0**, together with RFC-0014 aggregates.
4. `NavigationRegistry`: served as a `navigation` manifest member for plain links (not deprecated).
5. `visible`-only registrations: allowed for `audience: 'platform'` screens only; tenant-facing screens need a `permission`.
6. Dashboard periods: ui derives the page control from the widgets' shared periods (as this RFC proposes).
7. Label locale: registrations carry catalog keys, resolved per request (no boot-time strings for new screens).
8. Screen actions: a later RFC.
9. Moving the log viewer and queue dashboard onto screens: later, after this lands.

The original questions, for the record:


1. **Id ownership.** Should the registry be scoped per package (`registry.for('@strutvane/inspector').add(…)` enforcing the `inspector` prefix), so one add-on can't take another's id or path first? Collisions fail the boot either way; scoping would make the failure name the culprit.
2. **Chart look.** Should ui draw `line`/`bar` with its own minimal SVG and design tokens (recommended for 0.x), or should the design packages get an optional `Chart` skin slot (ui `src/design/slots.ts` has none today) with a plain fallback? `@strutvane/charts` can't be used: add-ons never import each other, and ui doesn't import add-ons.
3. **Release line.** A 0.4.N patch (the RFC-0011 precedent), or wait for 0.5.0?
4. **`NavigationRegistry`.** It is collected but never served (§2). Serve its items as a `navigation` manifest member for plain links, or deprecate it in favour of screens? This RFC only stops add-ons needing it.
5. **`visible`-only registrations.** The inspector needs one (local mode admits without a permission, RFC-0012 §6). Should every registration still be required to name a `permission`, with `visible` only narrowing it? That is stricter, but it would hide the inspector in local mode without auth.
6. **Dashboard-level periods.** Derive the page control from the widgets' shared periods (this RFC), or have dashboards declare `periods` per dashboard (RFC-0013 "Later: dashboard-level filters")?
7. **Locale of add-on labels.** Labels are produced once at boot in the app's default locale. Per-request locales would need the registration to carry catalog keys (`{ key, fallback }`) that ui resolves, or a per-request label callback. Which one, and when?
8. **Screen actions.** A later RFC for `POST` actions on screens (inspector clear/prune, CSV export), with XSRF, confirmation and the problem codes they answer.
9. **Moving existing viewers.** Should the log viewer (own HTML today) and the queue dashboard *(unverified whether its 0.1 branch serves HTML)* move to `table-timeline` screens in their next minors?

## 9. Work split and rough sizes

The order is fixed by the dependencies. Each step is its own PR with tests, gated 3× by the coordinator.

| # | Repo | Work | Size |
|---|---|---|---|
| 1 | framework | Contract types (§3.1) with type-level tests; `ScreenRegistry` + `ScreenRegistryToken` (bound in v2 `register`), validation, freeze; manifest build: audience, permission, `visible` with budget and memo, sort, final link pass, path-conflict boot check; docs/17 row final; changeset (0.4.N) | 8–10 h |
| 2 | ui | Parser for `screensVersion`/`screens` (fuzzed); routes, sidebar and palette wiring; `table-timeline` (table, tabs, filters in the URL, cursor paging, polling, detail drawer, links, all states); `widget-grid` (layout, period control, stat/line/bar/table cards, a11y tables, per-card states, concurrency); `ui.screen.*` catalog; XSS and CSP tests; framework peer floor raised | 18–24 h |
| 3 | inspector | `meta.page` on the list; registration with `visible = admits`; `inspector.*` catalog; tests; changeset (0.1.N) | 3–4 h |
| 4 | dashboards | `display` + `chart` option; registration per dashboard; navigation fallback; tests; changeset (0.1.N) | 3–4 h |
| 5 | hub + docs site | docs/08 (ui) screens section, docs/17 row, RFC status; user docs for both add-ons | 2–3 h |

Total: about 34–45 h. Steps 3 and 4 can run in parallel once step 1 is merged. Step 2 can start on the contract types from step 1's branch, but merges after step 1 is released.
