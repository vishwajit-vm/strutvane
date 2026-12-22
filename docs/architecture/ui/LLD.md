# @strutvane/ui: Low-Level Design

> - **npm:** `@strutvane/ui`
> - **Version read:** 0.5.0
> - **Code read from:** repo `strutvane-ui`, `main` (read-only snapshot)
> - **Laravel equivalent:** Filament / Nova
> - **Status:** released (0.5.0 core train)
> - **Other file:** [HLD](HLD.md). Index: [architecture README](../README.md)

## 1. Source layout

```text
src/
  index.ts                  # root entry: re-exports ./core only (no React)
  core/
    index.ts                # public list of everything in core
    endpoints.ts            # apiUrl -> API, auth and manifest URLs
    manifest-client.ts      # fetch and strictly parse the manifest
    screens.ts              # parse RFC-0016 screens and navigation links
    screen-client.ts        # GET-only client for screen endpoints + response readers
    screen-data.ts          # timeline filters, tabs, links, row merging
    screen-format.ts        # safe formatting of screen values
    many-to-many.ts         # parse relations (RFC-0011), link keys, error keys
    resource-extensions.ts  # maxPerPage, routeKey, sidebar order and badge
    http-client.ts          # CRUD REST client (retries, idempotency)
    session-client.ts       # auth endpoints
    xsrf.ts                 # CSRF cookie to header
    problems.ts             # RFC 9457 Problem handling
    step-up.ts              # password confirmation retry
    ids.ts                  # createIdempotencyKey()
    form-values.ts          # form value <-> API value (the one place)
    validation.ts           # client validation from the manifest
    issues.ts               # route 422 issues to fields
    list-state.ts           # list reducer: filters, sort, search, page
    list-query-url.ts       # list state <-> URL query string
    filter-builder.ts       # build and check one filter
    navigation.ts           # sidebar model
    registry.ts             # widget and cell resolution
    record-batcher.ts       # batch relation title lookups
    shortcuts.ts            # which key events may fire shortcuts
    view-prefs.ts           # hidden columns and density in localStorage
    messages.ts             # English catalog and ICU-subset formatter
    types.ts                # ApiRecord, ResourceApi, MutationOptions
  design/
    index.ts                # public design contract
    define-design.ts        # defineDesign() and runtime validation
    tokens.ts               # colour roles, size roles, public overrides, contrast pairs
    slots.ts                # props of every shell, skin and illustration slot
    stylesheet.ts           # design -> CSS custom properties
    color.ts                # colour parsing and WCAG contrast
    DesignProvider.tsx      # theme, stylesheet injection, context
    plain/index.ts          # the plain design
    plain/components.tsx    # plain slots
    plain/styles.ts         # plain CSS
    plain/tokens.ts         # plain colours (the only literals there)
  react/
    index.ts                # public React exports
    StrutvaneApp.tsx        # the whole admin shell and route table
    router.tsx              # History API router, blockers, <Link>
    StrutvaneProvider.tsx   # api, manifest, registry, locale context
    context.ts              # useStrutvane(), useResource()
    session-context.ts      # useSession() for app screens
    ResourceList.tsx        # list page
    ResourceForm.tsx        # create and edit page
    ResourceDetail.tsx      # record page, related lists
    ManyToManyLinks.tsx     # many-to-many sections
    useListQuery.ts         # list state hook
    useDeleteRecord.tsx     # confirm, delete, Undo
    relations.ts            # picker options, labels, lookups
    widgets.tsx             # input widgets and defaultWidgets
    cells.tsx               # value cells and defaultCells
    FieldShell.tsx          # label, help, error wiring
    FilterBar.tsx           # filter form and chips
    CommandPalette.tsx      # Ctrl/Cmd+K
    shortcuts.tsx           # global key handlers and help dialog
    toasts.tsx              # toast provider
    Dialog.tsx              # focus-trapped modal
    PageHeading.tsx         # breadcrumbs, title, Back
    RenderBoundary.tsx      # error boundary around widgets and cells
    design-hooks.ts         # useSkins(), useShellSlots(), useIllustrations()
    defaults.ts             # defaultRegistry
    types.ts                # WidgetProps, CellProps, UiRegistry
    SignIn.tsx              # sign-in screen and "sign in again"
    ForgotPassword.tsx      # request a reset link
    ResetPassword.tsx       # set a new password
    VerifyEmail.tsx         # confirm an email address by POST
    PasswordConfirmation.tsx# step-up dialog and hook
    ScreenPage.tsx          # pick the screen type
    TableTimeline.tsx       # table-timeline screen
    WidgetGrid.tsx          # widget-grid screen
    charts.tsx              # SVG line and bar charts
    screen-values.tsx       # draw screen values as text
    screen-hooks.ts         # polling, back-off, query keys
  testing/
    index.ts                # public kit
    conformance.tsx         # designConformance()
    checks.ts               # the individual checks
    colours.ts              # find hard-coded colours
    axe.ts                  # axe-core wrapper
    reference-api.ts        # in-memory API and manifest
    screens.tsx             # reference screens renderer
docs/
  design-contract.md        # guide for design authors
  migrating-from-v1.md      # upgrade notes
  rfcs/0005-manifest-ui-fields.md  # manifest fields the UI reads
```

## 2. Public API

The build (`tsdown.config.ts`) emits six ESM entries. The main exports by subpath follow; the full lists are `src/core/index.ts`, `src/react/index.ts`, `src/design/index.ts` and `src/testing/index.ts`.

### 2.1 `@strutvane/ui` and `/core`

| Group | Exports |
|---|---|
| URLs | `resolveEndpoints`, `DEFAULT_API_URL`, types `Endpoints`, `EndpointOptions` |
| Manifest | `fetchManifest`, `parseManifest`, `ManifestError` |
| HTTP | `createHttpClient`, `isRetryableRead`, `createIdempotencyKey`, types `ResourceApi`, `ApiRecord`, `MutationOptions` |
| Session | `createSessionClient`, type `SessionClient` and its data types |
| CSRF | `xsrfHeaders`, `readCookie`, `isUnsafeMethod`, `XSRF_COOKIE`, `XSRF_HEADER` |
| Problems | `ApiProblemError`, `problemFromResponse`, `sanitizeProblem`, `problemBannerText`, `catalogKey`, `isUnknownOutcome`, `networkProblem`, `syntheticProblem`, `pathToField`, `fieldToPath` |
| Step-up | `withPasswordConfirmation`, `needsPasswordConfirmation`, `PasswordConfirmationCancelledError` |
| Forms | `toApiValue`, `buildPayload`, `fieldDefault`, `initialFieldValue`, `emptyFieldValue`, `effectiveRequired`, `isBlank`, `isIntegerField` |
| Validation | `validateField`, `validateArrayItems`, `itemProperties`, `itemFieldDescriptor`, `isEmptyValue`, `isIsoDate`, `InvalidJsonText`, `NUMERIC_TYPES`, `INTEGER_TYPES`, `TEMPORAL_TYPES` |
| Issues | `routeIssues`, `issuePathToFieldName`, `firstInvalidField`, `fieldDomId`, `uniqueMessages`, `candidateFieldNames` |
| Lists | `listReducer`, `toListQuery`, `initialListState`, `clampPage`, `clampPageSize`, `pageSizeChoices`, `pageWindow`, `PAGE_SIZES`, `MAX_PAGE`, `toSearchString`, `parseSearchString`, `listQueryToSearchString` |
| Filters | `buildFilter`, `coerceFilterValue`, `filterToRawValues`, `filtersToQueryFilter`, `simpleFilterToQueryFilter`, `isFilterOperator`, `isTextOperator`, `FIELD_NAME_PATTERN` |
| Many-to-many | `parseManyToManyRelations`, `manyToManyRelationsOf`, `linkSections`, `linkKeyValue`, `linkProblemKey`, `isSafeApiPath` |
| Screens | `parseManifestScreens`, `screensOf`, `navigationOf`, `screenAt`, `createScreenClient`, `ScreenProblemError`, `fillEndpoint`, `readTimelinePage`, `readDetailRow`, `readGridLayout`, `readWidgetValue`, `createLimiter`, `sharedPeriods`, format helpers |
| Sidebar | `sidebarEntries`, `screenSidebarEntries`, `screenPaletteEntries`, `groupSidebar`, `isCurrentPath` |
| Registry | `mergeRegistry`, `resolveWidget`, `resolveCell`, `fieldKey`, `RegistryError` |
| Messages | `defaultMessages`, `formatMessage`, `formatTemplate`, `isValidTemplate` |
| Extensions | `withUiExtensions`, `extrasOf`, `recordKey`, `maxPerPage` |
| Shortcuts / prefs | `createSequenceMatcher`, `isPaletteChord`, `isTypingTarget`, `documentHasModal`, `shortcutBlocked`, `loadViewPrefs`, `saveViewPrefs`, `parseViewPrefs`, `createRecordBatcher` |

Key signatures (from the source):

```ts
resolveEndpoints(options: EndpointOptions): Endpoints          // { api, auth, manifest }
fetchManifest(options: FetchManifestOptions): Promise<ResourceManifest>
parseManifest(value: unknown): ManifestParseResult             // never throws
createHttpClient(options: HttpClientOptions): ResourceApi
createSessionClient(options: SessionClientOptions): SessionClient
buildPayload(fields, values, initial, mode): Record<string, unknown>
withPasswordConfirmation<T>(action, confirm): Promise<T>
createScreenClient(options: ScreenClientOptions): ScreenClient // { origin, get() }
```

### 2.2 `@strutvane/ui/react`

| Export | Purpose |
|---|---|
| `StrutvaneApp` | the whole admin |
| `StrutvaneProvider`, `useStrutvane`, `useResource`, `createContextValue`, `StrutvaneContext` | context for custom shells |
| `ResourceList`, `ResourceForm`, `ResourceDetail` | generic screens |
| `ManyToManyLinks`, `RecordLinks` | link sections |
| `ScreenPage`, `TableTimeline`, `WidgetGrid`, `TrendChart`, `ScreenValue` | add-on screens |
| `Router`, `Link`, `useRouter`, `useOptionalRouter`, `useNavigationBlocker`, `matchPath` | routing |
| `SignIn`, `SignInForm`, `SignInDialog`, `ForgotPassword`, `ResetPassword`, `VerifyEmail` | account screens |
| `PasswordConfirmDialog`, `usePasswordConfirmation`, `useSession`, `SessionContext` | step-up |
| `CommandPalette`, `ShortcutsHelp`, `useGlobalShortcuts`, `ToastProvider`, `useToasts`, `ModalDialog` | conveniences |
| `defaultRegistry`, `defaultWidgets`, `defaultCells`, the widget and cell components | registry (L1/L2 overrides) |
| `FieldShell`, `FilterBar`, `PageHeading`, `BackButton`, `RenderBoundary` | building blocks |
| `useListQuery`, `useDeleteRecord`, `useRelationOptions`, `useTargetOptions`, `useRelationLabel`, `useRecordLookup` | hooks |

### 2.3 `@strutvane/ui/design`, `/design/plain`, `/testing`

| Subpath | Exports |
|---|---|
| `/design` | `defineDesign`, `validateDesign`, `DesignError`, `overrideProblems`, `safeOverrides`, `isSafeCssValue`, `isColorValue`, `isLengthValue`, `DesignProvider`, `useDesign`, `DesignContext`, `THEME_SCRIPT`, `THEME_SCRIPT_HASH`, `THEME_STORAGE_KEY`, `COLOR_TOKENS`, `SCALE_TOKENS`, `CONTRAST_PAIRS`, `PUBLIC_OVERRIDE_TOKENS`, `cssVar`, `chartVar`, `EXTRA_VARS`, `designStylesheet`, `designSelector`, `resolveDesignTokens`, `declaredAt`, `customPropertiesFor`, `resolveDeclarations`, `COMPACT_STEP`, `parseColor`, `contrastRatio`, `luminance`, `resolveVars`, slot types and `SHELL_SLOTS`, `SKIN_SLOTS`, `ILLUSTRATION_SLOTS` |
| `/design/plain` | `plain` |
| `/testing` | `designConformance`, `checkSlots`, `checkContrast`, `checkOverrides`, `checkSourceColours`, `checkInjectedOverrides`, `checkOverflowStylesheet`, `checkOverflowDom`, `HUE_STEPS`, `PHONE_WIDTH`, `OVERRIDE_SAMPLES`, `axeViolations`, `findHardCodedColours`, `createReferenceApi`, `referenceManifest`, `mount`, `renderReferenceScreen`, `REFERENCE_SCREENS` |

Peer dependencies (`package.json`): `@strutvane/framework ^0.5.0`, `react`, `react-dom`, the four TanStack libraries, `axe-core`, `vitest` (all optional). Node `>=24.3`.

## 3. Module by module

### 3.1 The app shell (`react/StrutvaneApp.tsx`)

```mermaid
%% The components of the shell and who renders whom.
classDiagram
  class StrutvaneApp {
    +StrutvaneApp(props StrutvaneAppProps) ReactElement
  }
  class AppRoot {
    -state SessionState
    -queryClient QueryClient
  }
  class SignedIn {
    -signOut() Promise
    -switchTo(tenantId string) Promise
    -leaveImpersonation(who string) Promise
  }
  class Pages {
    +matchResource() result
  }
  class Router {
    +navigate(to string) void
    +back() void
    +block(blocker NavigationBlocker) function
  }
  StrutvaneApp *-- Router
  Router *-- AppRoot
  AppRoot *-- SignedIn
  SignedIn *-- Pages
```

1. `StrutvaneApp` adds a `DesignProvider` only if none surrounds it.
2. `AppRoot` owns the session state (`loading`, `signed-out`, `signed-in`) and the `QueryClient` (`retry: false`, `refetchOnWindowFocus: false`; a 401 from any query opens "sign in again").
3. `SignedIn` builds the clients, loads workspaces, impersonation and the manifest, and draws the shell slots.
4. `Pages` picks the page.

**Route table**, in the order it is checked:

| Order | Match | Page | Notes |
|---|---|---|---|
| 1 | `/forgot-password` | `ForgotPassword` | only with auth and `passwordReset` |
| 2 | `/reset-password/:token` | `ResetPassword` | works signed in or out |
| 3 | `/email/verify/:id/:hash` | `VerifyEmail` | with auth |
| 4 | session gate | loading or `SignIn` | any other path |
| 5 | app `routes` | your element | win over everything below |
| 6 | `/login` | redirect to `/` once signed in | unless an app route claims it |
| 7 | `/` | `props.home` or the welcome card | |
| 8 | a manifest screen path | `ScreenPage` | `screenAt` |
| 9 | `/<resource>` | `ResourceList` | needs `capabilities.list` |
| 10 | `/<resource>/new` | `ResourceForm` | needs `create` |
| 11 | `/<resource>/:key/edit` | `ResourceForm` | needs `update` |
| 12 | `/<resource>/:key` | `ResourceDetail` | |
| 13 | otherwise | not found | same page for hidden and unknown |

`matchResource()` picks the resource whose path is the longest prefix (so `admin/accounts` works) and decodes the remaining segments once.

### 3.2 Router (`react/router.tsx`)

| Function | Behaviour |
|---|---|
| `Router` | stores `svIndex` in `history.state`; `canGoBack` is `index > 0` |
| `navigate(to, {replace, force})` | ignores anything not starting with one `/`; blockers may hold it; `force` clears blockers |
| `back()` | blockers may hold it |
| `useNavigationBlocker(active, onBlock)` | holds links, Back and browser Back; browser Back is undone with `history.go(-delta)` and replayed on confirm |
| `matchPath(pattern, pathname)` | `:param` segments decoded; a bad escape matches nothing |
| `Link` | a real `<a href>`; plain left click navigates without reload |

### 3.3 Manifest (`core/manifest-client.ts`, `resource-extensions.ts`)

`fetchManifest()` sends `GET` with `accept: application/json`, maps network errors to `network_error`, non-2xx to a `Problem`, and a bad body to `ManifestError`. `parseManifest()` then validates.

| Problem in the manifest | Result |
|---|---|
| wrong `manifestVersion`, missing or mistyped member, duplicate resource or field, `titleField` not a field, field name not an identifier, unsafe `path` | **refused** (errors) |
| unknown filter operator, malformed many-to-many entry, malformed or unknown screen or link | **dropped** with a warning |
| unknown extra members | ignored |

Extras the UI reads from the raw resource (`withUiExtensions`): `maxPerPage` (1 to 100), `routeKey` (a unique field of type slug, string, uuid or ulid), `ui.order`, `ui.badge`. `recordKey()` uses the route key, else `id`.

### 3.4 HTTP client (`core/http-client.ts`)

```mermaid
%% The API the screens use.
classDiagram
  class ResourceApi {
    <<interface>>
    +list(path, query, signal) Promise
    +get(path, id, signal) Promise
    +create(path, values, options) Promise
    +update(path, id, values, options) Promise
    +delete(path, id, options) Promise
    +restore(path, id, options) Promise
  }
  class HttpClientOptions {
    +baseUrl string
    +readRetries number
    +xsrf XsrfOptions
  }
  class ApiProblemError {
    +problem Problem
  }
  HttpClientOptions ..> ResourceApi : createHttpClient
  ResourceApi ..> ApiProblemError : throws
```

1. `restore` is optional in the interface; the built-in client implements it (`POST {path}/{id}/restore`).

| Rule | Detail |
|---|---|
| Routes | `GET {path}`, `GET {path}/{id}`, `POST {path}`, `PATCH`, `DELETE`, `POST {path}/query` when the URL cannot express the filter |
| Offset paging | adds `page[total]=true` so "26-50 of 312" works |
| Reads | retried up to `readRetries` (2) on status 0 or 5xx, delay `300 * attempt` ms; abort stops at once |
| Writes | sent once; `Idempotency-Key` header, kept by the caller while the outcome is unknown |
| Shape | a 2xx without the documented shape becomes `internal_error` |
| Path safety | each segment URL-encoded; empty, `.`, `..` refused |

### 3.5 Session client (`core/session-client.ts`)

| Method | Request | Notes |
|---|---|---|
| `me` | `GET /me` | 401 gives `null` |
| `signIn` | `POST /sign-in` | |
| `signOut` | `POST /sign-out` | 401 counts as success |
| `tenants` | `GET /tenants` | |
| `switchTenant` | `POST /switch-tenant` | |
| `impersonation` | `GET /user` | 401/404 give `null`; a malformed impersonation fails |
| `leaveImpersonation` | `DELETE /impersonate` | 401/404 then signs out |
| `verifyEmail` | `POST /email/verify/:id/:hash?expires&signature` | `verified` or `set-password` |
| `requestPasswordReset` | `POST /forgot-password` | body of the answer is never read |
| `resetPassword` | `POST /reset-password` | `referrerPolicy: 'strict-origin'` |
| `confirmPassword` | `POST /user/confirm-password` | |
| `createApiToken` | `POST /user/api-tokens` | secret shown once |
| `passkeyRegistrationOptions` | `POST /user/passkeys/options` | |
| `registerPasskey` | `POST /user/passkeys` | |

All paths are relative to the auth base. A 429 keeps `retryAfter` on the problem.

### 3.6 Widgets and cells

`resolveWidget()` picks in this order: the override for `Resource.field`, the field's `widget` name, the field type, then `default`. `resolveCell()` skips the `widget` step.

| Widget | Field types |
|---|---|
| `TextWidget` | string, slug, email, url, phone (`tel`), color, default |
| `TextareaWidget` | text, textarea, markdown, richText |
| `NumberWidget` | integer, bigInteger, decimal, float, money, percent, number. Locale decimal separator; a `string` schema keeps decimals as text |
| `SelectWidget` | enum |
| `CheckboxWidget` | boolean |
| `DateWidget`, `DateTimeWidget` | date; datetime, timestamp (local wall clock to UTC instant) |
| `JsonWidget` | json; invalid text is held as `InvalidJsonText` |
| `ReadOnlyWidget` | computed, readonly |
| `RelationPickerWidget` | belongsTo, `relation-picker`; search box, "load more" |

| Cell | Field types |
|---|---|
| `BooleanCell`, `NumberCell`, `DecimalCell`, `DateCell`, `DateTimeCell`, `RelationCell`, `ArrayCell`, `JsonCell`, `DefaultCell` | as named; `DateCell` formats in UTC so a day never shifts |

`FieldShell` draws the design's `Field` slot, gives the widget `id`, `describedBy`, `invalid`, and wraps it in `RenderBoundary` so one crashing widget does not take the form down.

### 3.7 Design contract (`design/`)

```mermaid
%% What a design provides and how the provider uses it.
classDiagram
  class Design {
    +name string
    +tokens light and dark
    +scale ScaleTokens
    +defaults PublicDefaults
    +fonts DesignFonts
    +shell ShellSlots
    +skins SkinSlots
    +chartPalette ChartPalette
    +illustrations IllustrationSlots
    +stylesheet string
  }
  class DesignProvider {
    +design Design
    +theme ThemePreference
    +overrides PublicOverrides
    +nonce string
    +injectStyles boolean
  }
  class DesignContextValue {
    +design Design
    +theme ThemePreference
    +resolvedTheme ThemeName
    +setTheme(theme) void
  }
  DesignProvider --> Design : applies
  DesignProvider ..> DesignContextValue : provides
```

**Colour roles (28, both themes).** `bg`, `surface`, `surfaceSubtle`, `surfaceMuted`, `fg`, `fgMuted`, `border`, `input`, `accent`, `accentHover`, `accentFg`, `accentSubtle`, `accentText`, `ring`, `danger`, `dangerHover`, `dangerFg`, `dangerSubtle`, `dangerText`, `success`, `successSubtle`, `successText`, `warning`, `warningSubtle`, `warningText`, `overlay`, `mark`, `markFg`. Plus `shadow.sm` and `shadow.pop`.

**Size roles (10).** `radiusSm`, `radiusMd`, `radiusLg`, `controlHeight`, `rowHeight`, `space`, `sidebarWidth`, `fontSizeSm`, `fontSize`, `fontSizeLg`.

**CSS variables.** A role `surfaceSubtle` becomes `--sv-surface-subtle` (`cssVar`). Chart colour n is `--sv-chart-n`. Extra: `--sv-font-sans`, `--sv-font-mono`, `--sv-shadow-sm`, `--sv-shadow-pop`, `--sv-density-step`.

**Slots.**

| Set | Names |
|---|---|
| Shell (5) | `Shell`, `Sidebar`, `TopBar`, `AuthLayout`, `PageHeader` |
| Skins (16) | `Button`, `Input`, `Textarea`, `Select`, `Checkbox`, `Field`, `Card`, `Badge`, `Alert`, `Table`, `Dialog`, `Popover`, `Toast`, `Chip`, `Skeleton`, `Icon` |
| Illustrations (4) | `Empty`, `NotFound`, `Forbidden`, `Error` |

A slot is a plain function component. It never fetches or keeps app state. It must spread the prop bags it gets and place the ids it is given.

**Public overrides.** `--brand-hue` (0 to 360), `--font-sans`, `--radius`, `--density` (0.5 to 2). The `brand` prop of the app (or `overrides` of the provider) passes them as `{ brandHue, fontSans, radius, density }`.

**Runtime validation (`defineDesign`).** It collects every problem and throws `DesignError`: a missing slot, a colour not in `#hex`, `rgb()`, `oklch()` (with only `var(--brand-hue)`), a length not in `px`, `rem`, `calc()` or `var()`, a chart palette under 4 colours, values containing `;{}<>\` or a comment, or a `<style>` tag in CSS. The result is frozen.

**Generated CSS order (`designStylesheet`).**

| # | Block |
|---|---|
| 1 | header comment |
| 2 | `:where(:root)` public defaults (zero specificity, so app CSS wins) |
| 3 | scale and font tokens on the root and every `[data-sv-density]` |
| 4 | compact density step `0.8` |
| 5 | light colours on `[data-sv-theme="light"]` |
| 6 | dark colours on `[data-sv-theme="dark"]` |
| 7 | `fonts.faces`, the design's `stylesheet` |
| 8 | valid overrides on the root |

`DesignProvider` renders `<style nonce>` and a `<div data-sv-design data-sv-theme data-sv-part="root">`. The theme is read from `localStorage` (`strutvane:theme`), follows `prefers-color-scheme` when `system`, and `THEME_SCRIPT` (allowed by `THEME_SCRIPT_HASH`) can set it before first paint. The skeleton's `index.html` does not include that script.

**Behaviour hooks.** Designs style the `data-sv-part` names (`root`, `skip-link`, `breadcrumbs`, `list`, `toolbar`, `filters`, `pagination`, `empty`, `detail`, `details`, `related`, `form`, `links`, `palette-list`, `screen*`, `widget*`, `chart`, `visually-hidden` and more; see `docs/design-contract.md`). These names are the public styling surface.

### 3.8 Messages (`core/messages.ts`)

`defaultMessages` is one flat English catalog. Keys are validation codes (`required`, `too_small`) and UI keys (`ui.list.*`, `ui.form.*`, `ui.screen.*`, `ui.links.*`, `ui.problem.*` and others). `formatMessage()` supports `{name}`, plural and select, and quoting. It never throws. An app overrides keys through `overrides.messages`, and passes `locale` for number and plural rules. There is no second language shipped.

## 4. Flows in detail

### 4.1 Boot (`StrutvaneApp.tsx` → `AppRoot`, `SignedIn`)

```mermaid
%% Boot with real functions.
sequenceDiagram
  autonumber
  participant R as AppRoot
  participant S as session-client
  participant G as SignedIn
  participant M as manifest-client
  participant U as useQuery
  R->>R: resolveEndpoints
  R->>S: me(signal)
  S-->>R: actor or null
  R->>G: render SignedIn inside QueryClientProvider and ToastProvider
  G->>U: tenants query, keyed by actor id
  G->>U: impersonation query
  G->>G: createHttpClient and createScreenClient
  G->>M: fetchManifest keyed by actor and tenant
  M->>M: parseManifest
  M-->>G: manifest or ManifestError
  G->>G: sidebarEntries, groupSidebar, Pages
```

1. `resolveEndpoints` derives the three URLs.
2. `me` returns the actor or `null`.
3. The signed-in tree has its own query client provider and toasts.
4. Workspaces are asked only with auth and `tenancy` on.
5. Impersonation is asked only with auth and `impersonation` on.
6. The screen client gets `headers` only when the manifest is on the API's origin.
7. The query key includes actor and tenant.
8. Invalid manifests throw `ManifestError`; the shell shows `ManifestFailed`.
9. The sidebar is built from home, app routes with a title, resources, screens, links and permitted package pages.

### 4.2 List (`ResourceList.tsx`)

```mermaid
%% List flow with real names.
sequenceDiagram
  autonumber
  participant L as ResourceList
  participant H as useListQuery
  participant P as parseSearchString
  participant Q as useQuery
  participant C as http-client list
  L->>H: resource and initialSearch
  H->>P: parse the URL
  P-->>H: state and rejected params
  H-->>L: listQuery from toListQuery
  L->>Q: key strutvane list path listQuery
  Q->>C: list(path, listQuery)
  C->>C: listQueryToSearchString, else POST query
  C-->>Q: data and meta.page
  L->>L: TanStack Table and virtualizer
  L->>L: onSearchStringChange replaces the URL
```

1. The URL seeds the state.
2. Unknown or invalid params are rejected, not sent.
3. `keepPreviousData` keeps rows while the next page loads.
4. TanStack Table supplies only the header and cell model; sorting is manual, first click ascending.
5. Above 100 rows (`virtualizeThreshold`) only visible rows render (`ROW_HEIGHT` 40, overscan 10).
6. Default columns: `ui.listColumns`, else up to 6 simple fields (not id, array, text, json, password, rich text, markdown, or collection relations).

Page sizes are 10, 25, 50, 100, never above `maxPerPage`. Default 25. A total of 10,000 or more shows as capped (`TOTAL_CAP`).

### 4.3 Submit a form (`ResourceForm.tsx`)

```mermaid
%% Submit path, file by file.
sequenceDiagram
  autonumber
  participant F as ResourceFormInner
  participant TF as TanStack Form
  participant V as validateField
  participant P as buildPayload
  participant C as ResourceApi
  participant I as routeIssues
  F->>TF: handleSubmit (one at a time via ref)
  TF->>V: onSubmit validators
  TF->>F: onSubmit with values
  F->>P: fields, values, defaultValues, mode
  P-->>F: payload
  F->>C: create or update with idempotencyKey
  alt success
    C-->>F: record
    F->>F: setQueryData and invalidate list and labels
    F->>F: onSaved opens the record
  else 401
    F->>F: banner, onUnauthenticated, draft kept
  else 422 with issues
    F->>I: issues and rendered field names
    I-->>F: field errors and form errors
    F->>F: focus first invalid field
  else other problem
    F->>F: problemBannerText, keep values
  end
```

1. A `submitting` ref ignores a second submit.
2. Client validation runs on blur and on submit.
3. `buildPayload` is the only place that builds the body.
4. `keepIdempotencyKey` reuses the key only for status 0, 5xx or 429.
5. Success refreshes `record`, `list`, `relation-label` and `relation-options` caches.
6. Server errors are cleared when the field changes or on the next submit.

**Payload rules (`core/form-values.ts`).**

| Case | Sent |
|---|---|
| create, empty optional field | omitted (column default applies) |
| create, nullable field cleared after a default | `null` |
| edit, unchanged | omitted |
| edit, cleared nullable | `null` |
| edit, cleared NOT NULL with a value | blocked: "required" |
| read-only, `id`, collection relations | never sent |
| belongsTo / integer | number (safe integers only) |
| decimal / money | exact text stays text |
| datetime / timestamp | UTC `Z` instant |
| date | `YYYY-MM-DD` |
| json | parsed object or array |

Read-only fields are hidden on create and read-only on edit. `writeOnce` fields are editable on create only. `password` fields are never shown. Array fields whose schema has object items get a repeatable fieldset (`ArrayFieldEditor`), named `lines[0].amount`.

### 4.4 Record page and related lists (`ResourceDetail.tsx`)

1. `api.get` loads the record (`retry: false`).
2. 404 shows not found, 403 forbidden, anything else the banner.
3. Every readable field is shown with the same cells as the list; a belongsTo value links to the record if the actor may view the target.
4. `relatedLists()` adds a list for each explicit `hasMany` field and for every other resource whose belongsTo points here, filtered `filter[<fk>][eq]=<id>`, only if the child may be listed and the key allows `eq`.
5. `RecordLinks` adds the many-to-many sections.

### 4.5 Delete (`useDeleteRecord.tsx`)

```mermaid
%% Delete with confirm and Undo.
sequenceDiagram
  autonumber
  participant U as User
  participant H as useDeleteRecord
  participant API as ResourceApi
  participant T as Toasts
  U->>H: Delete
  H-->>U: alertdialog, type the title if permanent
  U->>H: confirm
  H->>API: delete with idempotencyKey
  alt success
    H->>H: remove record cache, invalidate list
    H->>T: toast with Undo when soft delete
    U->>T: Undo
    T->>API: restore
  else failure
    H-->>U: error text
  end
```

1. A permanent delete (no soft deletes) asks the user to type the record title.
2. Cancel has focus.
3. A definitive 4xx drops the idempotency key.
4. Undo appears only with `softDeletes`, the `restore` capability and `api.restore`.

### 4.6 Many-to-many (`ManyToManyLinks.tsx`)

```mermaid
%% Attach flow with real names.
sequenceDiagram
  autonumber
  participant P as LinkPicker
  participant M as ManyToManyLinks
  participant W as write
  participant API as ResourceApi
  participant K as linkProblemKey
  P->>API: list target, debounced 250 ms (useTargetOptions)
  P->>M: onAttach(relatedId)
  M->>W: attach key
  W->>API: create pivot with linkKeyValue of both ids
  alt ok
    W->>M: toast added
  else problem
    W->>K: problem
    K-->>W: ui.links.duplicate or targetMissing or forbidden or gone
  end
  W->>API: invalidate and reload links
```

1. Only one write at a time.
2. The key is kept while the outcome is unknown.
3. Already linked ids are removed from the picker choices.
4. The list always reloads after a write.
5. `detach` deletes the pivot row id, after a confirmation.

### 4.7 Account flows

| Flow | File | Outcome |
|---|---|---|
| Sign in | `SignIn.tsx` | 401 one message for unknown email or wrong password; 429 shows seconds; password cleared on failure |
| Forgot password | `ForgotPassword.tsx` | always the same "sent" page; 422 bad address, 429, 404 (off) |
| Reset password | `ResetPassword.tsx` | match check first; 204 signs out everywhere then sign-in with a note; `invalid_token` removes the form; issues `ui.resetPassword.issue.<code>` |
| Verify email | `VerifyEmail.tsx` | opening the link sends nothing; button POSTs; `signature_expired`, `invalid_signature`, 404, 429 |
| Step-up | `step-up.ts`, `PasswordConfirmation.tsx` | on 423 `password_confirmation_required` ask once, retry once |
| Leave impersonation | `StrutvaneApp.tsx` | 204 signs out; the cache is cleared |

```mermaid
%% Step-up: ask once, retry once.
sequenceDiagram
  autonumber
  participant A as App screen
  participant W as withPasswordConfirmation
  participant S as session-client
  participant D as PasswordConfirmDialog
  A->>W: action
  W->>S: action()
  S-->>W: 423 password_confirmation_required
  W->>D: confirm()
  D->>S: confirmPassword
  alt accepted
    W->>S: action() again, once
    S-->>A: result
  else cancelled
    W-->>A: PasswordConfirmationCancelledError
  end
```

1. A second 423 is returned to the caller, never a prompt loop.
2. Concurrent actions share one dialog; unmount cancels them.

### 4.8 Command palette and shortcuts

`CommandPalette` lists screens (sidebar entries plus screens without a sidebar slot), actions (new record, theme, shortcuts) and records from up to 8 searchable resources, 5 rows each, debounced 250 ms; a failing resource is skipped.

| Key | Action |
|---|---|
| Ctrl/Cmd+K, `/` | palette |
| `?` | shortcuts help |
| `g` then `d` | home |
| `n`, `e` | new, edit (clicks the `data-sv-shortcut` button) |
| Alt+Left | back |
| Esc | close |

Shortcuts are ignored while typing, with a modifier, or while a modal is open.

### 4.9 Admin screens (`core/screens.ts`, `TableTimeline.tsx`, `WidgetGrid.tsx`)

```mermaid
%% Screen types and their state.
classDiagram
  class UiScreen {
    <<type>>
    +id string
    +type string
    +path string
    +title string
  }
  class TableTimelineScreen {
    +list endpoint cursor pageSize
    +rowKey string
    +columns List
    +filters List
    +tabs List
    +detail endpoint and fields
    +refresh seconds
  }
  class WidgetGridScreen {
    +layout endpoint
    +refresh seconds
  }
  class ScreenClient {
    +origin string
    +get(endpoint, params, signal) Promise
  }
  UiScreen <|-- TableTimelineScreen
  UiScreen <|-- WidgetGridScreen
  TableTimelineScreen ..> ScreenClient : GET
  WidgetGridScreen ..> ScreenClient : GET
```

1. Screen ids match `^[a-z][a-z0-9_-]*(\.[a-z0-9][a-z0-9_-]*)*$`, at most 64 characters.
2. Endpoints are same-site paths, at most 200 characters, with at most the `{rowKey}` placeholder.
3. Caps: 200 entries, title 80, description 200, group and label 40 and 80, `pageSize.max` 100, refresh at least 10 s (timeline) or 30 s (grid).

```mermaid
%% Timeline data flow.
sequenceDiagram
  autonumber
  participant T as TableTimeline
  participant C as ScreenClient
  participant R as readTimelinePage
  T->>T: readTimelineQuery from the URL
  T->>C: GET list endpoint with filters and limit
  C->>C: check origin, redirect error, size cap
  C-->>T: JSON
  T->>R: rows, cursor
  R-->>T: rows with usable keys
  loop while visible and refresh set
    T->>C: poll first page
    T->>T: mergeRows on top
  end
  T->>C: GET detail with filled rowKey
```

1. Filters and tabs live in the query string.
2. "Load older" uses the cursor exactly as sent.
3. At most 1,000 rows are kept (`MAX_TIMELINE_ROWS`).
4. Rows with a key outside `[A-Za-z0-9._~-]` are left out.
5. After 429/503 the screen waits (`backOffWait`), doubles, stops after 5 tries.

`WidgetGrid` reads a version-1 layout (at most 50 widgets), loads at most 4 widgets at once (`createLimiter`), shares a period control (`?period=30d`) over the periods every widget lists, and draws stat, line, bar or table. Charts are SVG built by `linePaths` and `barShapes`, with a hidden data table for screen readers. Charts use `--sv-chart-1`.

## 5. Types and schemas

No database tables. The main data shapes:

| Type | From | Fields |
|---|---|---|
| `ResourceManifest` | framework contracts | `manifestVersion`, `app {name, apiVersion}`, `generatedAt`, `resources` |
| `ResourceDescriptor` | contracts | `name`, `path`, `label`, `pluralLabel`, `titleField`, `fields`, `actions`, `capabilities`, `softDeletes`, `tenantScoped`, `audited`, `ui` |
| `FieldDescriptor` | contracts | `name`, `type`, `label`, `help`, `required`, `nullable`, `unique`, `readOnly`, `writeOnce`, `filterOperators`, `sortable`, `searchable`, `enumValues`, `relation`, `widget`, `schema`, `since`, `deprecated` |
| `ManyToManyRelation` | ui `core/many-to-many.ts` | `name`, `kind`, `label`, `target`, `titleField`, `pivot {path, foreignKey, relatedKey, maxPerPage, capabilities}` |
| `UiManifest` | ui `core/screens.ts` | manifest plus `screens`, `navigation` |
| `ApiRecord` | `core/types.ts` | `id: string` plus any field |
| `ListState` | `core/list-state.ts` | `filters`, `sort`, `search`, `pageSize`, `page` |
| `ViewPrefs` | `core/view-prefs.ts` | `hidden`, `density` |

Filter operators come from the framework contracts (`eq`, `ne`, `gt`, `gte`, `lt`, `lte`, `in`, `nin` and the text, null and range ones). The UI never sends an operator the field's `filterOperators` does not list. The URL form is `filter[field][op]=value`, `search=`, `sort=-a,b`, `page[size]`, `page[number]`.

Capabilities: `list`, `view`, `create`, `update`, `delete`, `restore`, `export`. The UI shows buttons from these. It has no export button.

The two-factor, token and passkey types (`CreatedApiToken`, `PasskeySummary`, `ApiTokenSummary`) live in `core/session-client.ts`.

## 6. State machines

```mermaid
%% A list query: URL and state stay in step.
stateDiagram-v2
  [*] --> FromUrl
  FromUrl --> Showing : parsed
  Showing --> Loading : filter, sort, search or page changed
  Loading --> Showing : rows arrived
  Loading --> Failed : problem
  Failed --> Loading : retry or change
  Showing --> FromUrl : URL changed from outside
```

```mermaid
%% A form submission.
stateDiagram-v2
  [*] --> Editing
  Editing --> Submitting : Save
  Submitting --> Saved : success
  Submitting --> Editing : issues or banner
  Editing --> ConfirmLeave : leave while dirty
  ConfirmLeave --> Editing : keep editing
  ConfirmLeave --> Left : discard
  Saved --> [*]
  Left --> [*]
```

```mermaid
%% A polled admin screen.
stateDiagram-v2
  [*] --> Loading
  Loading --> Live : page arrived
  Live --> Live : poll every N seconds while visible
  Live --> BackOff : 429 or 503
  BackOff --> Loading : wait passed
  BackOff --> Stopped : 5 back-offs
  Stopped --> Loading : Retry button
  Loading --> NotFound : 403 or 404
```

## 7. Errors

The UI does not define server errors. It reads RFC 9457 problems ([RFC-0003](../../rfcs/0003-errors-and-messages.md)). Codes the UI itself creates or treats specially:

| Code | Status | Meaning |
|---|---|---|
| `network_error` | 0 | no answer (offline, DNS, CORS). UI only |
| `internal_error` | 500 | unreadable or wrong-shaped answer |
| `invalid_screen_request` | 400 | the UI refused to send an unsafe screen request. UI only |
| `validation_failed` | 400/422 | synthetic for a body-less response; issues routed to fields |
| `unauthenticated` | 401 | sign in again |
| `forbidden` | 403 | not allowed |
| `not_found` | 404 | not found |
| `conflict` | 409 | already linked, or conflict |
| `payload_too_large` | 413 | |
| `csrf_token_mismatch` | 419 | the catalog message wins over `detail` |
| `rate_limited` | 429 | wait |
| `service_unavailable` | 503 | try later |
| `password_confirmation_required` | 423 | step-up |
| `invalid_credentials`, `invalid_token`, `weak_password`, `invalid_signature`, `signature_expired` | 401/403/422 | from auth, shown on account screens |
| `write_cancelled` | 4xx | catalog message wins |
| `period_not_allowed` | 422 | widget falls back to the default period |

Client validation codes: `required`, `invalid_json`, `invalid_enum`, `invalid_number`, `invalid_integer`, `too_small`, `too_big`, `invalid_date`, `too_short`, `too_long`, `invalid_format`.

Error classes: `ApiProblemError`, `ScreenProblemError` (adds `retryAfterMs`, `local`), `ManifestError`, `DesignError`, `RegistryError`, `PasswordConfirmationCancelledError`.

The catalog key of a code is `ui.problem.code.<code>` (`catalogKey`). 5xx `detail` is never shown; the banner adds the `traceId`.

## 8. Configuration resolution

1. `StrutvaneApp` props (the app reads `VITE_API_URL`, default `/api`).
2. `resolveEndpoints`: relative values are rooted (`api` becomes `/api`), made absolute against the page URL, trailing slashes removed.
3. `design` prop or a surrounding `<DesignProvider>`; default `plain`.
4. Override tokens: design defaults on `:where(:root)`, then app CSS (`theme.css`), then `brand`/`overrides` on the design root.
5. Registry: `defaultRegistry` merged with `overrides` (a later entry wins).
6. Theme: controlled prop, else `localStorage`, else `system`.

The `theme.css` template mentions a `.dark` selector in a comment. The UI marks themes with `data-sv-theme`, so a `.dark` rule would not match.

## 9. Extension points

| Level | How |
|---|---|
| L1 messages, widgets, cells | `overrides` prop: `widgets`, `cells`, `messages` |
| L1 one field | `fieldWidgets["Post.title"]`, `fieldCells` |
| L1 look | override tokens, or another design |
| L2 pages | `routes` (win over resource routes), `home`, `sidebar` with `can` |
| L2 sensitive actions | `useSession()` gives `client`, `actor`, `withPasswordConfirmation` |
| L2 custom shell | `StrutvaneProvider` plus `ResourceList` and friends; `ResourceList` has a `toolbar` slot |
| L2 new design | `defineDesign` plus `designConformance` |
| Server side | add-ons add screens through the framework's `ScreenRegistry`; the UI needs no change |

Custom screen *types* are not possible: the parser accepts only `table-timeline` and `widget-grid`.

## 10. Tests

Vitest with jsdom. `package.json` script `ci`: `biome check`, `tsc --noEmit`, `vitest run --coverage`, `tsdown`. Areas:

| Folder or file | What |
|---|---|
| `test/core/*` | parsers, HTTP, CSRF, lists, filters, forms, screens, many-to-many (with fast-check property tests) |
| `test/*.test.tsx` | whole screens in `StrutvaneApp` against fake APIs: lists, forms, detail, account flows, screens |
| `test/design/*` | contract and the plain design's conformance |
| `test/types.test-d.ts`, `design-types.test-d.ts` | type-level misuse tests |
| `test/error-codes.test.ts` | no uppercase error codes in `src/` |
| `test/screens-no-html.test.ts` | screens never inject HTML |
| `test/testing/kit.test.tsx` | the kit catches bad designs |

`test/debounce-clock.ts` controls debounce timers so search tests are deterministic.

The conformance kit registers: slots, contrast (every pair, both themes, hues in 15° steps when colours follow `--brand-hue`), no literal colours outside token files, override mapping and injection, no width over 375 px, then for each reference screen (`sign-in`, `list`, `empty-list`, `delete-dialog`, `form-errors`, `detail`, `related`, `palette`, `shortcuts`) zero axe violations and no overflow.

## 11. Limits and open items

- No 2FA challenge screen and no token or passkey screens.
- No bulk actions, export button, saved views or inline edit *(planned in hub doc 08)*.
- Only English messages ship; other languages come from overrides.
- Admin screen types are fixed to two.
- Row keys on screens must be unreserved URL characters.
- The contract has no display-font slot; designs keep a heading font in their own CSS.
- The UI types for relations and screens are local copies of the framework's (`many-to-many.ts`, `screens.ts`), to be replaced later.
- A real-browser check of add-on screens under the framework's page CSP is listed as not done in `NEXT.md`.
- Open hardening item, tracked privately.
- `docs/design-contract.md` names crisp as the default design and lists only crisp and vivid; Strata is not listed yet.
