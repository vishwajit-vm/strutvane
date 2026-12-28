# RFC-0037: `@strutvane/resource-views` 0.1, Kanban boards and calendars over any resource

- **Status:** Draft
- **Created:** 2026-12-28
- **Affects:** new add-on `@strutvane/resource-views` (repo `vishwajit-vm/strutvane-resource-views`, branch `feat/resource-views-0.1`). It needs no framework change. Two generic screen types are added to the RFC-0016 family, and `@strutvane/ui` has to learn to draw them (§12, work item 2).
- **Blueprint:** hub package checklist item 38 (phase 6, "Kanban board and calendar views over any resource"); `docs/research/2026-11-14-package-catalogue-v2.md` §38 and §1.3 ("Kanban *and* calendar as two packages → one `resource-views`"); extension points F1, F2, U5, U8, U9 of the same file.
- **Related:** [RFC-0016](0016-admin-screens-from-manifest.md) (screens from the manifest, decision #144: no add-on ships React), [RFC-0013](0013-dashboards.md) (the closest add-on: declared views over models, screens per definition), [RFC-0003](0003-errors-and-messages.md) (problems and catalogs), [RFC-0029](0029-framework-extension-points.md) (model catalog, accepted, not yet implemented), ADR-0007 (tenancy and RLS), ADR-0008 (policy semantics), integration map [docs/17](../17-integration-map.md) §2 mechanisms 2 and 6.

Every claim about current code was read on 2026-12-28 from: framework `origin/main` 6db8bac (published 0.5.8), ui `origin/main` b90b41a, dashboards `origin/main` 5ca0ca4. Paths are relative to each repo.

## 1. Summary

relaticle/flowforge and saade/filament-fullcalendar for Strutvane: "show my deals as a pipeline by stage, and my site visits on a calendar, and let me drag them."

```ts
// app/views/index.ts (the installer writes the empty list)
import { defineBoard, defineCalendar, type ResourceView } from '@strutvane/resource-views'
import { Deal } from '../models/deal.ts'
import { Visit } from '../models/visit.ts'

export const views: readonly ResourceView[] = [
  defineBoard({ name: 'pipeline', label: 'Pipeline', model: Deal, groupBy: 'stage', position: 'position',
                fields: ['amount', 'owner_id'] }),
  defineCalendar({ name: 'visits', label: 'Site visits', model: Visit, start: 'starts_at', end: 'ends_at' }),
]
```

At boot the add-on checks every view against its model's metadata (`Model.metadata()`: column kinds, enum values, fillable, sortable, filter operators, hidden). It then registers one admin screen per view in the framework's screen registry (RFC-0016): type `resource-board` or `resource-calendar`, type version 1. The framework serves each screen in the manifest only to actors who hold the view's permission, which defaults to the model's `<model>.viewAny`.

**The add-on has no endpoints of its own.** The UI reads cards and events with the resource's own list API (`GET /api/deals?filter[stage][eq]=won&sort=position,id&page[size]=25`). It saves a drag with the resource's own update API (`PATCH /api/deals/12 {"stage":"won","position":3072}`). So authorization (policy, `viewScope`, readable fields), validation (form request, enum values, fillable), tenancy (ORM scope, RLS), CSRF and throttling are exactly the resource's. Nothing can be done through a board that the API refuses, and the add-on adds no attack surface on the server.

The add-on also ships `@strutvane/resource-views/client`: a small framework-free reference implementation of the two screen types' behaviour (request builders, position planning, optimistic state with rollback, a keyboard drag model and calendar arithmetic), fully tested. It sets the behaviour that `@strutvane/ui`'s renderer must match (§5).

## 2. Scope

**In 0.1:**
- `defineBoard`: a board over one model, with one lane per value of an `enum` column (all values, or a chosen subset in a chosen order). Cards are ordered by an optional numeric `position` column, else by a declared sort. Dragging a card to another lane changes the enum column, and dragging within or across lanes changes `position`. Each lane pages on its own.
- `defineCalendar`: a month and a week calendar over a `date` or `timestamp` column, with an optional end column of the same kind. Dragging an event moves it by whole days (month view) or by slots (week view), keeping its duration.
- Boot-time checks against the model, with an invalid view switched off and reported, not a failed boot (as dashboards does for widgets, RFC-0013).
- One screen per view, deny by default; `node strut install:resource-views` / uninstall.
- The `client` reference module and its English message catalog.

**Not in 0.1 (later or never):**
- `make:board` / `make:calendar` generators. A view is a few lines in `app/views/index.ts`, whose installed comment shows how; generators come once the framework has a public generator seam for add-ons.
- A view switcher on the resource's own list page (`views: ['table','board','calendar']` in `*.ui.ts`, catalogue U5): ui has no view-mode registry yet (§10, gap U5).
- Agenda and day views, recurring events, resource/timeline calendars, swimlanes, WIP limits, a lane for empty (`NULL`) values, grouping by a relation or a boolean.
- Bulk moves and atomic re-numbering of a whole lane (needs framework F1, §10).
- Allowed transitions between lanes (a state machine). Until then an app enforces transitions in its policy's `update` or its form request, and the board shows the refusal (§5.3).
- Live updates from other users (needs `@strutvane/realtime`, checklist item 36).

## 3. Laravel and ecosystem equivalents

| Strutvane | Laravel world | Difference |
|---|---|---|
| `defineBoard` | relaticle/flowforge (Filament Kanban) | Flowforge saves through its own Livewire action; here a move is the resource's own `PATCH`, so the policy and validation can't be skipped |
| `defineCalendar` | saade/filament-fullcalendar, guava/calendar | No FullCalendar dependency (its timeline/resource plugins are commercial *(unverified)*, catalogue §38); the month/week grid is in-house arithmetic (§5.5) |
| screens drawn by `@strutvane/ui` | Filament pages | Decision #144: add-ons describe screens; ui draws them with the active design (Crisp, Vivid, Strata) |

## 4. Server side

### 4.1 Public API

```ts
/** A framework model class (checked at runtime against `ModelBase`). */
export interface ViewModel { readonly name: string; readonly prototype: object }

export interface ViewCommon {
  /** `^[a-z][a-z0-9_-]{0,48}$`. The screen id is `resource-views.<name>`, its path `<uiPath>/<name>`. */
  readonly name: string
  /** Page title, at most 80 characters (catalog key `resource-views.view.<name>.title`, this as fallback). */
  readonly label: string
  readonly description?: string        // at most 200 characters
  readonly model: ViewModel
  /** The card or event title column. Default: the model's title field. */
  readonly title?: string
  /** Extra columns shown on a card or event, at most 6. */
  readonly fields?: readonly string[]
  /** Default `<model>.viewAny`, in lowerCamel (`Deal` → `deal.viewAny`), the CRUD API's own permission. */
  readonly permission?: string
  readonly icon?: string               // Tabler name, `^[a-z0-9-]{1,40}$`; default `layout-kanban` / `calendar`
  readonly order?: number              // sidebar order inside the group; default 100
}

export interface BoardOptions extends ViewCommon {
  /** An `enum` column. */
  readonly groupBy: string
  /** The lanes in order: a subset of the enum values, or values mapped to labels. Default: every value. At most 20. */
  readonly lanes?: readonly string[] | Readonly<Record<string, string>>
  /** An `integer` or `double` column holding the order inside a lane. */
  readonly position?: string
  /** Order without a position: at most 3 sortable columns, `-` for descending. Default: the model's default sort. */
  readonly sort?: readonly string[]
  /** Cards per lane request, 1–100. Default 25. */
  readonly pageSize?: number
}

export interface CalendarOptions extends ViewCommon {
  /** A `date` or `timestamp` column. */
  readonly start: string
  /** A column of the same kind as `start`, for events that last longer than one point. */
  readonly end?: string
  /** Default `['month', 'week']`; the first is the default view. */
  readonly views?: readonly ('month' | 'week')[]
  readonly weekStartsOn?: 0 | 1        // Sunday or Monday; default 1
  readonly slotMinutes?: 15 | 30 | 60  // week view; default 30
  readonly pageSize?: number           // events per request, 1–100; default 100
  readonly maxEvents?: number          // events per visible range, 1–1000; default 500
}

export function defineBoard(options: BoardOptions): BoardView
export function defineCalendar(options: CalendarOptions): CalendarView
export type ResourceView = BoardView | CalendarView

// Provider (`@strutvane/resource-views/provider`)
export const ResourceViewsToken: Token<readonly ResourceView[]>
export function createResourceViewsProvider(options?: { readonly views?: readonly ResourceView[] }): Provider
```

A mistake in a definition's **shape** (a bad name, `pageSize: 500`, an empty `lanes`, a label with control characters) throws a `ResourceViewsDefinitionError` where `defineBoard`/`defineCalendar` runs, like a type error, because it shows on the first run. A mistake that depends on the **schema** (§4.2) switches that view off at boot.

### 4.2 Boot-time checks against the model (decided)

Facts come from `Model.metadata()`, the same metadata the CRUD API enforces. So a view can't drift from what the API accepts.

| Column | Must be |
|---|---|
| `groupBy` | present, not hidden, kind `enum` with at least one value, filterable with `eq`, fillable. Not the primary key or the tenant column. Every value must be inert text of at most 64 characters (it is served as a lane value) |
| `lanes` | each one of the enum's values, no repeats, at most 20 (an enum with more than 20 values needs an explicit `lanes`) |
| `position` | present, not hidden, kind `integer` or `double`, sortable, fillable. `decimal` and `bigInteger` are refused in 0.1, because the API sends them as strings |
| `sort` | each present, not hidden, sortable; at most 3 |
| `start` / `end` | present, not hidden, kind `date` or `timestamp` (both the same kind), filterable with `gte` and `lt`, sortable. `end` may be nullable |
| `title`, `fields` | present, not hidden; not the tenant column |

**Fillable through the API** is the framework's verdict, not only the model's `fillable` list: a column named like a privilege (`*_at`, `*_by`, `is_*`, `owner_id`, `user_id`) is also needed in `allowSensitive`. So a calendar over `starts_at` is movable only when the model lists it in both. The "not fillable" report says so.

**Movability** is decided here once: a board is `movable` when `groupBy` (and `position`, when set) are fillable, and a calendar when `start` (and `end`) are. Because `groupBy` must be fillable, a board is always movable. A calendar over a read-only column is allowed and simply can't be dragged. Per actor, the UI also needs the manifest's `capabilities.update` for the resource. The server still decides each row (§5.3).

**An invalid view is switched off, and the app boots.** The view gets no screen, and the reason is logged once as `resource_views.view_invalid` (error level), naming the view and the file and line it was defined at. With `APP_ENV=local` it is also printed to the terminal with how to fix it. Columns change with every migration, so a view must never take the app down (dashboards' 0.2 rule). The same applies to two views with one name (both off), and to a model whose schema isn't registered (off, with a hint to run `node strut migrate`).

### 4.3 Screens (RFC-0016 registry, decided)

One registration per usable view, in the provider's `boot()`, while `config('resourceViews').enabled` is true:

```ts
{ audience: 'any', permission: view.permission,
  screen: { id: 'resource-views.pipeline', type: 'resource-board', typeVersion: 1, path: '/views/pipeline',
            title: { key: 'resource-views.view.pipeline.title', fallback: 'Pipeline' },
            nav: { group: { key: 'resource-views.nav.group', fallback: 'Views' }, icon: 'layout-kanban', order: 100 },
            ...members below } }
```

- **Who sees it:** the view's permission, checked by the framework with the bound `PermissionProvider` (none bound: nobody, in every environment, RFC-0016 §3.3). The default is the CRUD API's own `<model>.viewAny`, so the screen appears exactly for people who may list the resource. In addition, a manifest only lists resources the actor may list, and the UI shows "not found" when the screen's `resource` is missing from it.
- **Without a screen registry** (a framework older than 0.5) nothing is registered. A debug log says to upgrade. There is no navigation fallback: there is nothing to draw without the screen types.
- **Path conflicts** (`screen_path_conflict`) stop the boot as RFC-0016 §3.4 says; the hint names `uiPath`.

**`resource-board` v1 members** (besides the common ones):

| Member | Type | Meaning |
|---|---|---|
| `resource` | string | The `ResourceDescriptor.name` in the same manifest (`Deal`); the UI calls its list and update API |
| `groupBy` | string | The enum field |
| `lanes` | `{ value: string, label: string }[]` | In order; labels are plain text in the app's default locale (gap G5) |
| `position` | string? | The order field, when there is one |
| `sort` | string[] | The `sort=` keys, already including `position` and the primary key as a tie-breaker |
| `titleField` | string | |
| `cardFields` | string[] | |
| `pageSize` | number | Per lane request |
| `positionKind` | `'integer' \| 'double'`? | With `position` |
| `movable` | boolean | The boot-time verdict above |

Both types also carry `primaryKey` (the resource's key field, for `PATCH {api}/{path}/{id}`).

**`resource-calendar` v1 members:** `resource`, `start`, `end?`, `endNullable?` (with `end`: whether events without an end exist, §5.1), `allDay` (true for `date` columns), `titleField`, `cardFields`, `views`, `weekStartsOn`, `slotMinutes`, `pageSize`, `maxEvents`, `movable`.

The framework validates unknown screen types as plain JSON with inert strings (`screen-validation.ts`: no `scheme:` or `//` start, no backslash or control character). That is why the add-on checks lane labels for the same things in `defineBoard`, so a label can't fail the boot later.

### 4.4 Storage, migrations, HTTP API, problems

- **No table, no migration, no route, no problem codes of its own.** Every request the screens cause is answered by the resource's API, with the framework's problems (RFC-0003). The add-on's catalog holds its screen labels, its boot/report texts and the client's messages (§5.4).
- **Config:** `config/resource-views.ts` (key `resourceViews` in `config/index.ts`, an identifier like every skeleton config key):
  ```ts
  enabled: true,            // register the screens at all
  uiPath: '/views',         // screens at <uiPath>/<name>
  navigation: true,         // sidebar entries
  navigationGroup: 'Views', // sidebar heading (at most 40 characters)
  ```
  An unknown or invalid key stops the boot, naming it. **No `.env` keys** (`installs.env: []`).

### 4.5 `node strut install:resource-views` (and uninstall)

Like dashboards: one devkit transaction (`--dry-run --diff` works), idempotent, never guesses at a file that doesn't look like the skeleton's.
1. `config/resource-views.ts` (kept if it exists); `config/index.ts` lists it under `resourceViews`.
2. `app/views/index.ts`: an empty `views` list with a commented example on one of the app's own models (kept if it exists). Nothing is registered on `User`, because the skeleton's `UserPolicy` lets nobody list users.
3. `app/providers/resource-views.provider.ts` and its line in `bootstrap/providers.ts`.
4. Prints the permission a view needs (`<model>.viewAny`) and that the model's own policy decides every card.

Uninstall reverses the patches and deletes the files while they are unchanged. A changed file is kept, and the uninstaller names it when it still imports the package.


## 5. The screen types' behaviour (normative for any renderer; reference: `/client`)

### 5.1 Reading

- **Board lane:** `GET {api}/{resource.path}?filter[<groupBy>][eq]=<lane>&sort=<sort>&page[size]=<pageSize>&page[number]=<n>&page[total]=true&fields=<title,groupBy,position,cardFields>`. Lanes load independently, at most 4 at a time. Each lane has "Load more" (the next `page[number]`) and shows `meta.total` when present. The framework caps paging depth at 10,000 rows; past that a lane says "narrow the board".
- **Calendar range** `[from, to)` (the visible grid, in the UI's time zone): an event overlaps the range when `start < to` and `end ≥ from`. The list API has no OR, so:
  - no `end`: `filter[start][gte]=from&filter[start][lt]=to`;
  - `end` not nullable: `filter[start][lt]=to&filter[end][gte]=from`;
  - `end` nullable: both of those (the second with `filter[end][null]=true`). The two result sets are merged by primary key.
  Each query pages `page[size]=pageSize` until a short page arrives or `maxEvents` is reached; with two queries (a nullable end) `maxEvents` is one budget shared by both, not one each. Then the calendar shows "More events than shown: narrow the range". Dates are sent as `YYYY-MM-DD` for `date` columns and as ISO 8601 UTC for `timestamp` columns.
- **Lanes and days come from the definition and the grid, never from data.** There is no `DISTINCT`, so a board can't enumerate values, and its lanes are the enum values the manifest already publishes. Totals are what the list API already discloses to that actor.

### 5.2 Writing: a move is the resource's own update

- Body: **only** the view's own fields. A board sends `{ <groupBy>: lane }` and/or `{ <position>: n }`. A calendar sends `{ <start>: s }` and, with an end, `{ <end>: e }`. The client builder refuses any other key, so a renderer can't turn a drag into a wider update. The server's `fillable`, form request and policy remain the authority: the add-on adds no write path.
- `PATCH {api}/{resource.path}/{id}`, with the app's CSRF/XSRF handling as for any other ui write.
- **Positions** (planned by `planBoardMove`): with `STEP = 1024`, a card dropped between neighbours `p` and `n` gets the midpoint (floored for `integer`). It gets `n − STEP` at the top, `p + STEP` at the bottom and `STEP` in an empty lane. When there is no room, the cards below the drop point are shifted one by one (`prev + 1`, then `prev + STEP` once there is room) until a gap appears. The plan lists every update, at most 100. If the shift reaches the end of the loaded cards while the lane has more, the plan asks the renderer to load the next page and plan again. Updates are sent one after another; the first failure stops the rest and rolls all of them back. Ties (concurrent writers) are ordered by the primary key.
- **Calendar moves** keep the duration. Month view moves by whole days and keeps the wall-clock time in the UI's time zone (correct across DST changes). Week view moves by `slotMinutes` slots, and Left/Right moves by whole days. A `date` column moves by days only.

### 5.3 Optimistic UI with rollback

The card moves at once, and its request runs. Then:
- `2xx`: the card is replaced with the row the server returned (it may have normalised values);
- `401`: rolled back; the app's sign-in flow takes over;
- `403`, `422`: rolled back. The problem's `detail` (or first issue message) is shown and announced, as text, never as HTML;
- `404`: the row is gone or no longer visible to this actor. The card is removed and its lane reloaded;
- `409`, `412`: rolled back, and the lane (or range) is reloaded;
- network failure, `5xx`: rolled back, with a retry action.

Only one move per card is in flight at a time; a second drag of the same card waits. Lanes and ranges reload after any rollback that may have left them stale.

### 5.4 Accessibility (WCAG 2.2 AA)

- **Keyboard drag (2.1.1).** Every card or event is focusable (a roving `tabindex` per lane or day). Space or Enter **lifts** it. Arrow keys move the target (Left/Right: lane or day; Up/Down: position or week/slot), and Home/End jump to the first or last position. Space or Enter **drops** it, which performs the move. Escape **cancels**: the item returns and focus stays on it.
- **A single-pointer alternative (2.5.7):** each card has a "Move to…" menu listing the lanes (board), or a "Reschedule…" date input (calendar).
- **Status messages (4.1.3):** a polite live region announces lifted, moved over (lane, position N of M / date and time), dropped, cancelled and failed (with the server's reason). The texts are catalog keys `resource-views.client.*`.
- Focus is visible, and lanes and days are labelled regions with counts. `prefers-reduced-motion` turns drag animations off. No state is shown by colour alone.

### 5.5 Look

No look of its own. A renderer uses only the active design's tokens (Crisp, Vivid, Strata: surface, border, radius, spacing, focus ring and text roles). Lane accent colours wait for semantic status tokens (gap U8). Nothing is drawn from data as HTML: titles and fields are text nodes, and links are built only from the manifest.

## 6. Connections (integration map §2)

| Mechanism | Use |
|---|---|
| 2 container tokens | `ScreenRegistryToken` (register screens), `LoggerToken`, `DatabaseManagerToken` (is tenancy on), `ResourceViewsToken` (the app's views, this package's own token) |
| 6 HTTP + manifest | the screens in `/.well-known/strutvane.json`; the UI's calls to the resource's own CRUD API |
| 1 contracts | `ScreenRegistration`, `ScreenText`, `Logger` from `@strutvane/framework/contracts` |

No hook, no event, no import of another add-on. It depends on `@strutvane/framework` `^0.5.0` as a peer and dev dependency, through its subpaths only.

## 7. Threat model

| Threat | Defence | Test |
|---|---|---|
| **Mass assignment through a drag** (a forged body with `owner_id`, `tenant_id`, `role`) | No add-on write path. A move is the resource's own `PATCH`: unknown or non-fillable fields are refused by the controller, and the client builder sends only `groupBy`/`position`/`start`/`end` | integration: the builder's body, then a forged wider body, through the real CRUD API (fillable refusal); unit: the builder refuses extra keys |
| **Authorization per row** | The resource's policy decides every read (`viewAny`, `viewScope`, `view` per row, readable fields) and every write (`update`, re-read after write) | integration: a row the actor may not view is absent from the lane and its PATCH is 404; a read-only actor's PATCH is 403 and rolls back (client) |
| **Tenant isolation** | The ORM tenant scope and RLS of the resource's API; the screen holds no data; the manifest is `private, no-store` per actor | integration: another tenant's row is never listed, and its PATCH is 404 |
| **Enumeration via board columns** | Lanes are the declared enum values (already public in the manifest), never `DISTINCT` over data; counts are the list API's own totals; screens are served per permission | unit: a screen entry has no data; integration: lane queries are plain list requests |
| **Large datasets** | Per-lane paging (≤ 100 per request, framework depth cap 10,000); calendar `maxEvents` ≤ 1000 per range; at most 4 concurrent lane loads; `fields=` keeps rows small | unit: page-size and cap bounds; client plan caps (≤ 100 updates per move) |
| **XSS / spoofing through labels or data** | Labels are checked at define time (inert strings, length caps). The framework re-validates unknown screen members, and ui draws text nodes only (RFC-0016 §6.1) | unit: hostile labels refused; framework validation accepts every entry we build |
| **A view that loosens access by configuration** | A screen always has a permission; the add-on reads no request; an invalid view is off, never half-on | unit: deny by default (no PermissionProvider → no screen); invalid view → no screen |
| **Lost updates** (two people drag the same card) | Last write wins (no ETag in the CRUD API yet, gap F1). Ties are ordered by primary key, and a `409/412` from a future framework rolls back and reloads | documented residual risk |

**Renderer duties.** The read bounds above (at most 4 concurrent lane loads, the shared `maxEvents` budget, stopping at the depth cap) are the renderer's to keep; `/client` gives the queries and `canLoadPage`, not a pager. The server's own caps (100 rows per page, 10,000 rows deep, the API rate limit) bound every request either way, so a renderer that ignores them costs requests, not safety.

**A custom `permission`** (`permission: 'boards.view'`) shows the screen, and so the resource name, column names and lane values, to actors with that permission even when they may not list the resource; rows stay protected by the API. The provider logs `resource_views.custom_permission` (warn) for every such view. Gap G9 would close it in the framework.

**A derived default permission is confirmed** against the framework's resource catalog (`ResourceCatalogToken.describe(type).table === table`). When it names another table or none (a table such as `external_ids`, whose label loses the `_id`), the view is switched off and reported, never gated by another resource's permission.

**Fields a policy hides** (`readableFields`) from some actors make that actor's lane requests answer 422 `unknown_field` when the view's title, card fields, grouping or position column is among them: fail closed, nothing leaks, but the board is unusable for that actor. Keep a view's columns to fields every viewer may read.

**Text in announcements:** placeholder values (a card's title) and problem texts pass through `plainText` (control and bidirectional characters removed, capped) before they reach a live region.

**Residual risks (documented, not fixed in 0.1):** lost updates without ETags. Non-atomic lane re-numbering: a failure midway leaves a valid order with gaps, and the client rolls back what it can. Totals counted by SQL scope before the per-row `view` re-check, a framework behaviour the list API already has.

## 8. Failure scenarios

| Scenario | Behaviour |
|---|---|
| No `config/resource-views.ts` | Defaults |
| Invalid or unknown setting | Boot fails naming it |
| A view whose columns don't fit (§4.2), a duplicate name, an unregistered schema | That view is off, logged once with file and line, printed in local; the app boots |
| No screen registry (framework < 0.5) | No screens, debug log |
| No `PermissionProvider` bound | Screens are hidden for everyone (framework rule); a warning is logged once at boot |
| Screen path taken | Boot error `screen_path_conflict`, hint `uiPath` |
| A drag refused (`403/422`), row gone (`404`), conflict, network | §5.3 |
| A move plan that needs more than 100 updates | Refused before any request: "This lane is too crowded to reorder here; renumber it" (catalog) |

## 9. Test plan

- **Unit:** definitions (every shape rule, hostile labels, caps); model checks on real schemas (every row of §4.2, switch-off reporting with file and line); screen entries (built entries pass the framework's own registry validation); config parsing; installer and uninstaller on skeleton files (idempotence, kept files).
- **Client:** query builders (every calendar variant), position planning (property-based with fast-check: the planned order always matches the intended order, at most 100 updates, never touches other lanes), optimistic reducer (apply, confirm, rollback for each status class), keyboard model (every key in every state), calendar arithmetic (month grids for every month of a 400-year cycle, DST shifts in two zones, date-only arithmetic).
- **Integration (real engines, SQLite and PGlite in process):** a booted v2 `Application` with a `deals` resource, its policy and tenancy. The manifest serves the screens per permission. Lane queries built by the client return the right cards through the real list API. Calendar queries work for `date` and `timestamp`. A move body built by the client is accepted by the real `PATCH`. Attack-style requests are refused by the resource: a forged wider body, a row of another tenant, a hidden row, a read-only actor, a value outside the enum.
- **Type-level:** `defineBoard` and `defineCalendar` refuse wrong option shapes; `ResourceView` is a closed union.
- Coverage 90/90/85/90; the gate 3× in a row.

## 10. Framework and ui gaps found

| # | Gap | Effect in 0.1 | Wanted |
|---|---|---|---|
| G1 (F1) | No `ResourceService` and no ETag/`If-Match` on the CRUD API | Moves are last-write-wins; lane re-numbering is one PATCH per card, not atomic | `ResourceService.update` with ETag; a bulk reorder for positions |
| G2 (F2) | Metadata is read through `Model.metadata()` on each model class; no public metadata token | Views take model classes (like dashboards), not resource names | RFC-0029 item D (model catalog) or a `MetadataToken` |
| G3 (U5) | ui has no list view-mode registry | Boards and calendars are separate screens, not modes of the resource's list page | U5 in ui |
| G4 | ui drops screen types it doesn't know (`parseManifest`) | Until ui draws `resource-board`/`resource-calendar` v1, the screens are served but not drawn | ui work item 2 (§12) |
| G5 | Members of unknown screen types are not resolved per request locale (only the common `title`/`description`/`nav.group` are) | Lane labels are in the app's default locale | RFC-0016 open question 7 extended to type members |
| G6 (U8) | No semantic status colour tokens in the designs | Lanes have no accent colours | U8 |
| G7 | The CRUD list API has no OR filter | A nullable `end` needs two range queries | `filter[or]` or a range-overlap operator |
| G8 | The CRUD permission type (`camelCase(singularize(table))`) comes from an internal inflector | The default permission is derived from `metadata().label.singular`; at boot the catalog must confirm it (`describe(type).table`), else the view is switched off | Export the resource type (in `metadata()` or the catalog) |
| G9 | The manifest serves an add-on screen whose `resource` the actor may not list | A view with a custom permission shows the resource's column names and lane values to such actors (rows stay protected) | Drop screens whose `resource` is missing from that actor's resource list, or let a registration name the resource it depends on |

## 11. Open questions (with the recommended default)

1. **Where does the renderer live?** *Default:* in `@strutvane/ui`, as two more generic screen types (decision #144; ui imports no add-on). ui ports the reference behaviour of `/client` and its tests. Alternative: a lazy-loaded add-on chunk (U9). That is rejected for now for the reasons of RFC-0016 §7 B/C.
2. **Should the default screen permission be `<model>.viewAny` or a view permission (`resource-views.<name>`)?** *Default:* `<model>.viewAny`, so the screen appears exactly when the list API would answer. Apps that want a narrower audience set `permission`.
3. **Positions: `integer` and `double` only?** *Default:* yes in 0.1; `decimal` after the API sends exact decimals the same way everywhere.
4. **A lane for `NULL` group values?** *Default:* not in 0.1 (rows without a value aren't shown, documented); later `emptyLane: 'No stage'`.
5. **Agenda view?** *Default:* 0.2, as a list grouped by day over the same range queries.
6. **Time zone for calendars over `timestamp` columns:** the browser's or the app's? *Default:* the browser's (`Intl`), with a renderer option to pin the app's `app.timezone`.
7. **Should a move also be allowed from a card's detail page?** *Default:* no: that is the resource's own edit form.

## 12. Work split and rough sizes

| # | Repo | Work | Size |
|---|---|---|---|
| 1 | resource-views | 0.1 as above (definitions, checks, screens, installer, `/client`, tests, docs) | 2–3 days |
| 2 | ui | Renderers for `resource-board` and `resource-calendar` v1 with the behaviour of §5, design tokens only, keyboard and screen-reader tests; `parseManifest` keeps the two types | 3–4 days |
| 3 | hub | This RFC; package checklist item 38 status; integration map row when accepted | 1 h |
| 4 | framework (later) | G1 (ETag, bulk reorder), G7 (range overlap filter) | separate RFCs |
