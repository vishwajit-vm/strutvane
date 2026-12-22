# @strutvane/ui: High-Level Design

> - **npm:** `@strutvane/ui`
> - **Version read:** 0.5.0
> - **Code read from:** repo `strutvane-ui`, `main` (read-only snapshot, `src/` and `docs/`)
> - **Laravel equivalent:** Filament / Nova (an admin built from your models)
> - **Status:** released (0.5.0 core train)
> - **Other file:** [LLD](LLD.md). Index: [architecture README](../README.md)

## 1. At a glance

`@strutvane/ui` is the **React admin of a Strutvane app**. It draws list, create, detail and edit screens for every resource, a sidebar, a command palette, keyboard shortcuts, toasts and the account screens. It writes no code for your models. It reads one JSON document, the **resource manifest**, and draws the screens from it.

It has **no look of its own**. A separate **design package** supplies colours, fonts, the page frame and the component skins through one contract called `defineDesign()`. The package ships a tiny `plain` design so it works with no design installed.

| Question | Answer |
|---|---|
| What problem does it solve? | A new model gets a working admin page without any UI code. |
| What does it read at run time? | `/.well-known/strutvane.json`, the CRUD API and the auth endpoints. |
| What does it depend on? | React 19, TanStack Query / Table / Form / Virtual (optional peers), and framework **contracts** (types only). |
| What depends on it? | The design packages (crisp, vivid, strata) and the app's `resources/ui/main.tsx`. |
| Where does it live in an app? | `resources/ui/main.tsx` renders `<StrutvaneApp apiUrl design />`, built with Vite. |

Subpaths of the package (from `package.json` `exports`):

| Subpath | What it is |
|---|---|
| `.` and `./core` | The framework-free half: manifest parsing, API client, list state, validation, messages. No React. |
| `./react` | The React renderer: `<StrutvaneApp>`, resource screens, widgets, cells, admin screens. |
| `./design` | The design contract: `defineDesign`, tokens, slots, `<DesignProvider>`. |
| `./design/plain` | The neutral fallback design. |
| `./testing` | The conformance kit for design authors (`designConformance`). |

**Why split core from React?** [ADR-0014](../../adr/0014-ui-from-manifest-with-registries.md) wants the logic reusable by another renderer. Nothing in `core` imports React.

## 2. Where it sits

```mermaid
%% Where @strutvane/ui sits. Solid arrows are build-time imports. Dotted arrows are run-time calls.
flowchart LR
  dev(["Developer"]):::actor
  user(["Admin user"]):::actor
  entry["resources/ui/main.tsx<br/>(app-owned code)"]:::app
  theme["resources/ui/theme.css<br/>(app-owned overrides)"]:::app
  ui["@strutvane/ui<br/>core + react + design contract"]:::pkg
  design["design-crisp / vivid / strata"]:::pkg
  contracts["@strutvane/framework/contracts<br/>types only"]:::pkg
  fw["framework HTTP kernel<br/>CRUD API + manifest"]:::pkg
  auth["@strutvane/auth<br/>sign-in, teams, impersonation"]:::pkg
  addons["inspector / dashboards<br/>admin screen entries"]:::pkg

  dev -- "edits" --> entry
  dev -- "edits" --> theme
  entry -- "renders StrutvaneApp" --> ui
  entry -- "passes design" --> design
  design -- "imports defineDesign (contracts: types)" --> ui
  ui -- "contracts (types)" --> contracts
  user -- "uses in a browser" --> ui
  ui -. "HTTP + manifest" .-> fw
  ui -. "HTTP (/api/auth/*)" .-> auth
  addons -. "container token ScreenRegistry, served in the manifest" .-> fw
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. The app's entry file renders `<StrutvaneApp>` and hands it a design object. The skeleton template imports the design package named in `config/ui.ts`.
2. The design package imports only `@strutvane/ui/design` and calls `defineDesign()`.
3. At build time `ui` imports only **types** from the framework (`ResourceManifest`, `ListQuery`, `Problem`, and a few constants such as `MANIFEST_PATH`).
4. At run time the browser talks to the framework (manifest and CRUD API) and to auth (session endpoints).
5. Add-ons never reach into the UI. They register a screen with the framework's `ScreenRegistry` (container token), and the manifest carries it to the browser.

### Connections by mechanism

The [integration map](../../17-integration-map.md) allows six mechanisms.

| Partner | Mechanism | Detail |
|---|---|---|
| framework | Contracts (types) | `@strutvane/framework/contracts`, peer `^0.5.0` |
| framework | HTTP + manifest | `GET /.well-known/strutvane.json`, then `{api}/{resource}` |
| auth | HTTP | `{api}/auth/*` endpoints, no import |
| add-ons | HTTP + manifest (their entry reaches the manifest through a container token in the framework) | `screens` and `navigation` manifest members |
| design packages | contracts (types) plus an ordinary package import of `@strutvane/ui/design` | the design is passed in as a value |

`@strutvane/ui` has no `strutvane` block in its `package.json`, uses no container tokens, hooks or domain events, and contributes no installer files.

The design-package link is not one of the six in the integration map. [ECOSYSTEM.md](../../../.claude/ECOSYSTEM.md) says how designs attach to ui was not settled there. The code settles it: a design imports `@strutvane/ui/design` as a peer and the app passes the design object to the UI.

## 3. Responsibilities and non-goals

**Responsibilities**

| Area | What ui owns |
|---|---|
| Data | Manifest loading and validation, the API client, session client, caching with TanStack Query |
| Screens | List, create, detail, edit, related lists, many-to-many links, add-on admin screens |
| Navigation | A small History-API router, sidebar, breadcrumbs, Back, command palette, shortcuts |
| Forms | Client validation from the manifest, one payload builder, server error routing, unsaved-changes guard |
| Account | Sign-in, sign-in again, forgot and reset password, verify email, impersonation banner, password step-up, sign out, workspace switch |
| Accessibility | ARIA wiring, focus moves, live regions, keyboard support |
| Design contract | What a design must provide and how it is checked |

**Non-goals**

- Looks. Colours, spacing and shapes live in design packages.
- Authorization. The server checks every request. The UI only hides what the manifest says the actor cannot do.
- Server rendering. It is a client-side single page app.
- Token and passkey *screens*. The session client has the calls (`createApiToken`, `registerPasskey`); apps build the screens with `useSession()`.
- A 2FA screen. None exists in this version of the code: sign-in sends only email and password. See §8.

**Difference from the blueprint.** [Hub doc 08](../../08-package-ui.md) still describes an older plan: copied shadcn components, TanStack Router, OpenAPI inference and a `ui:add` command, and its status line says "planning". The code is different: behaviour package plus design packages, a hand-written router, and the manifest only. Inline edit, bulk actions, export, saved views and an Activity tab from doc 08 do not exist in the code *(planned)*.

## 4. Building blocks

```mermaid
%% The insides of @strutvane/ui. Arrows mean "uses".
flowchart TB
  subgraph react ["src/react (React renderer)"]
    app["StrutvaneApp<br/>shell, session gate, routing"]:::pkg
    resScreens["ResourceList / ResourceForm / ResourceDetail<br/>ManyToManyLinks"]:::pkg
    screens["ScreenPage<br/>TableTimeline / WidgetGrid"]:::pkg
    account["SignIn, ForgotPassword, ResetPassword,<br/>VerifyEmail, PasswordConfirmation"]:::pkg
    reg["widgets + cells (registry)"]:::pkg
    router["router, CommandPalette,<br/>shortcuts, toasts, Dialog"]:::pkg
  end
  subgraph core ["src/core (no React)"]
    man["manifest-client, screens,<br/>many-to-many, resource-extensions"]:::pkg
    http["http-client, session-client,<br/>screen-client, xsrf, problems"]:::pkg
    state["list-state, list-query-url,<br/>filter-builder, form-values, validation"]:::pkg
    msg["messages, registry, navigation"]:::pkg
  end
  subgraph design ["src/design (contract)"]
    dp["DesignProvider + defineDesign<br/>tokens, slots, stylesheet, color"]:::pkg
    plain["design/plain (fallback)"]:::pkg
  end
  testing["src/testing<br/>conformance kit"]:::pkg

  app --> resScreens
  app --> screens
  app --> account
  app --> router
  resScreens --> reg
  resScreens --> state
  resScreens --> http
  screens --> http
  app --> man
  account --> http
  reg --> msg
  app --> dp
  resScreens --> dp
  account --> dp
  plain --> dp
  testing --> app
  testing --> dp
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. `StrutvaneApp` is the whole admin in one component. It owns the session state and picks the page for the URL.
2. The resource screens are generic. They take a `ResourceDescriptor` from the manifest.
3. The screens for add-ons (`ScreenPage`) are generic too: two screen types only.
4. `core` holds every rule that does not need React, so it can be tested alone.
5. Every visible piece is drawn through a **slot** from the design.
6. The testing kit renders the real app against an in-memory API to check a design.

### The one setting that matters: `apiUrl`

`resolveEndpoints()` derives three URLs from `apiUrl`:

| URL | Default | Note |
|---|---|---|
| API | `apiUrl` (default `/api`) | resource paths are appended |
| Auth | `{apiUrl}/auth` | override with `authUrl` |
| Manifest | `/.well-known/strutvane.json` at the **origin** of the API | override with `manifestUrl` |

The manifest is at the origin because it describes the whole app and well-known URIs live at the root (RFC 8615).

## 5. Key flows

### 5.1 Start the app and load the manifest

```mermaid
%% First load: session check, then manifest, then the page for the URL.
sequenceDiagram
  autonumber
  participant B as Browser
  participant A as StrutvaneApp
  participant Au as Auth endpoints
  participant M as Manifest
  participant API as CRUD API
  B->>A: render with apiUrl and design
  A->>Au: GET /api/auth/me
  alt nobody signed in (401)
    A-->>B: sign-in screen in place of any page
  else signed in
    par workspaces and impersonation
      A->>Au: GET /api/auth/tenants
    and
      A->>Au: GET /api/auth/user
    end
    A->>M: GET /.well-known/strutvane.json
    M-->>A: resources, screens, navigation
    A->>A: parseManifest (strict)
    A->>API: GET the data for the current page
    A-->>B: sidebar, top bar, page
  end
```

1. The app's entry mounts `<StrutvaneApp>`.
2. It asks who is signed in. With `auth={false}` this step is skipped and the actor is `anonymous`.
3. A 401 shows the sign-in screen. The URL does not change, so the deep link still works after sign-in.
4. With a session it asks for the workspaces (skipped with `tenancy={false}`). If exactly one exists and none is active, it switches to it once.
5. It asks `GET /auth/user` to see whether an impersonation is running.
6. It fetches the manifest. The query is keyed by actor id and tenant id, so another person never sees a cached manifest.
7. The response is validated. Problems in one entry drop only that entry. Structural errors refuse the whole manifest.
8. The router picks the page and the page loads its own data.
9. The sidebar lists only what the manifest allows.

### 5.2 Browse a list

```mermaid
%% List page: URL state in, ListQuery out, rows back.
sequenceDiagram
  autonumber
  participant U as User
  participant L as ResourceList
  participant H as useListQuery
  participant C as HttpClient
  participant API as CRUD API
  L->>H: initial query string from the URL
  H->>H: parseSearchString against the resource
  H-->>L: state and ListQuery
  L->>C: list(path, listQuery)
  C->>API: GET /api/posts with filter, sort, page params
  API-->>C: data and meta.page
  C-->>L: rows and total
  U->>L: type in search box
  L->>H: debounced search (300 ms)
  H->>L: new query string
  L->>L: replace URL (no history entry)
  L->>C: list again
```

1. The list reads the URL query string.
2. Every parameter is checked against the resource: unknown fields, operators or values are dropped.
3. The state becomes a `ListQuery`, the same shape the framework understands.
4. The client writes it as URL parameters. A query the URL cannot express goes as `POST {path}/query`.
5. The server does filtering, sorting, searching and paging.
6. Typing waits 300 ms so one word makes one request.
7. The URL is replaced, so reload, Back and a shared link give the same view.

### 5.3 Create or edit a record

```mermaid
%% Form submit: client checks, one payload, server issues back to fields.
sequenceDiagram
  autonumber
  participant U as User
  participant F as ResourceForm
  participant V as core validation
  participant P as buildPayload
  participant C as HttpClient
  participant API as CRUD API
  U->>F: press Save
  F->>V: validateField for each field
  alt invalid on the client
    V-->>F: messages
    F-->>U: focus first invalid field, nothing sent
  else valid
    F->>P: values, start values, mode
    P-->>F: coerced, minimal payload
    F->>C: create or update with Idempotency-Key
    C->>API: POST or PATCH with X-XSRF-TOKEN
    alt 422 with issues
      API-->>F: Problem with issues
      F-->>U: messages on fields, focus first
    else success
      API-->>F: record
      F->>F: invalidate list and label caches
      F-->>U: open the record page
    end
  end
```

1. The user saves.
2. Client validation runs with the manifest rules (required, enum, min, max, length, pattern).
3. Invalid input sends nothing.
4. `buildPayload` turns widget values into API types. A select's `"12"` becomes `12`. Empty fields are left out on create. Edit sends only changed fields.
5. The request carries an idempotency key and the CSRF header.
6. Server issues are routed to the deepest matching field, then to the form banner.
7. On success the caches are refreshed and the app opens the record.

### 5.4 Change a many-to-many link

```mermaid
%% Links are pivot rows: list, add, remove through the pivot's own API (RFC-0011).
sequenceDiagram
  autonumber
  participant U as User
  participant M as ManyToManyLinks
  participant API as CRUD API
  M->>API: GET pivot filtered by this record id
  M->>API: GET target with filter id in (batched titles)
  U->>M: pick a record and press Add
  M->>API: POST pivot with both keys
  API-->>M: 201 or a Problem
  M->>API: reload links
  U->>M: press Remove, then confirm
  M->>API: DELETE pivot row id
  M->>API: reload links
```

1. The manifest lists the relation with its pivot path, keys and capabilities.
2. The links are read page by page from the pivot resource.
3. Titles come from the target's list API in batches. A record the actor cannot see shows as "hidden record".
4. Adding creates a pivot row. The key types follow each resource's `id` field.
5. The server decides. A duplicate becomes a clear "already linked" message.
6. Removing asks for confirmation, then deletes the pivot row. The related record stays.

### 5.5 Admin screens from add-ons (RFC-0016)

```mermaid
%% An add-on registers a screen on the server; ui draws it with a generic type.
sequenceDiagram
  autonumber
  participant Ad as Add-on provider
  participant FW as framework ScreenRegistry
  participant App as StrutvaneApp
  participant S as ScreenPage
  participant Ep as Add-on JSON endpoints
  Ad->>FW: add screen entry (server boot)
  App->>FW: GET manifest
  FW-->>App: screens this actor may see
  App->>App: parseManifestScreens (drop bad entries)
  App->>S: path matches screen.path
  S->>Ep: GET list or layout, same origin only
  Ep-->>S: JSON
  S-->>App: table timeline or widget grid
```

1. The add-on describes its page during server boot.
2. The manifest request includes only the screens this actor may see.
3. The UI checks every entry again.
4. A matching URL renders `ScreenPage`.
5. The screen client only sends `GET`, only to the manifest's origin, and refuses redirects.

Design: hub RFC-0016 (not in this local checkout of `docs/rfcs`). The inspector and dashboards are the first users.

### 5.6 Session expiry while editing

```mermaid
%% A 401 keeps the screen and draft, and asks for the password again over it.
sequenceDiagram
  autonumber
  participant F as Any screen
  participant A as StrutvaneApp
  participant D as SignInDialog
  participant Au as Auth
  F->>A: request answered 401
  A->>D: open over the current screen
  D->>Au: POST /api/auth/sign-in
  alt same actor and tenant
    A->>F: refetch failed queries, keep draft
  else somebody else
    A->>A: clear every cache
    A-->>F: go to the home page
  end
```

1. A query or a save gets 401.
2. The app opens "sign in again" over the current screen. The dialog cannot be dismissed.
3. The user signs in.
4. The same person keeps the screen and the typed draft.
5. A different person gets an empty cache and the home page, so nobody sees the previous person's data.

## 6. Data it owns

None: `@strutvane/ui` owns no database tables. It keeps a few things in the browser.

| Where | Key | Content |
|---|---|---|
| `localStorage` | `strutvane:theme` | `light`, `dark` or `system` |
| `localStorage` | `strutvane:list:<resource path>` | hidden columns and row density |
| `history.state` | `svIndex` | position used to know if Back stays inside the app |
| memory (TanStack Query) | `['strutvane', ...]` keys | manifest, records, lists; cleared on sign-out and account change |

The session itself lives in the server's cookie. The UI never stores a token.

```mermaid
%% Session states of the app shell.
stateDiagram-v2
  [*] --> Loading
  Loading --> SignedIn : me returned an actor
  Loading --> SignedOut : 401 or error
  SignedOut --> SignedIn : sign-in succeeded
  SignedIn --> SignedOut : sign out confirmed
  SignedIn --> SignedOut : impersonation left
  SignedIn --> Reauth : a request answered 401
  Reauth --> SignedIn : same or another person signed in
  Reauth --> SignedOut : chose sign out
```

1. `Loading` is the first `me()` call.
2. `Reauth` is not a full state change: the screen stays, with a dialog on top.
3. Sign-out is shown only after the server confirms it (or says 401).

## 7. Configuration

Everything is a React prop. The package reads no environment variable. The **app** reads `VITE_API_URL` in `resources/ui/main.tsx` and passes it as `apiUrl`.

| Prop of `<StrutvaneApp>` | Default | Meaning |
|---|---|---|
| `apiUrl` | required (empty means `/api`) | API base |
| `authUrl` | `{apiUrl}/auth` | auth endpoints |
| `manifestUrl` | origin plus `/.well-known/strutvane.json` | manifest |
| `auth` | `true` | `false` for APIs without `@strutvane/auth` |
| `tenancy` | `true` | ask for workspaces |
| `impersonation` | `true` | ask for a running impersonation |
| `passwordReset` | `true` | forgot and reset screens |
| `appName` | `Strutvane` | title, sidebar, sign-in |
| `routes` | none | your own pages, which win over resource routes |
| `sidebar`, `can` | none, deny | extra sidebar pages and the permission check for them |
| `overrides` | none | widgets, cells, messages |
| `locale` | `en` | number and date formatting, plural rules |
| `home` | welcome card | the `/` page |
| `credentials` | `same-origin` | use `include` for another origin |
| `fetch`, `headers` | browser fetch, none | custom transport |
| `xsrf` | on | `false` for bearer-token APIs |
| `design`, `brand`, `nonce` | `plain`, none, none | look, override tokens, CSP nonce |

**App files.** `config/ui.ts` names the design (`design`), `appearance` and `languages`. `node strut design:use` edits `design`. No code in the framework, ui or skeleton reads `appearance` or `languages` today. `resources/ui/theme.css` holds CSS overrides of `--brand-hue`, `--font-sans`, `--radius` and `--density`.

## 8. Security

| Protection | How |
|---|---|
| CSRF | Every unsafe request sends `X-XSRF-TOKEN` from the `XSRF-TOKEN` cookie, read fresh each time |
| XSS | All server text is rendered as React text. There is no `dangerouslySetInnerHTML` path for manifest or record values |
| Open redirects | The router follows only same-origin paths starting with one `/` |
| Path escape | Resource ids are encoded per segment; `.` and `..` are refused; manifest paths are validated |
| Untrusted manifest | Strict parser; a malformed screen or relation is dropped; labels are stripped of control and bidi characters |
| Screen requests | `GET` only, manifest origin only, `redirect: 'error'`, 5 MB body cap; API headers go only to the API origin |
| Error text | 5xx `detail` is never shown; a catalog message plus trace id is shown |
| Enumeration | Unknown paths, hidden resources and 403/404 screens show the same page |
| Password reset | The request screen shows the same text for known and unknown addresses; the token is never rendered or logged, and the reset request uses `referrerPolicy: 'strict-origin'` |
| Cache isolation | Query keys include actor and tenant; the cache is cleared on sign-out, switch and leaving an impersonation |
| CSP | The design stylesheet is one `<style nonce>`; `injectStyles={false}` and a CSS file work without inline styles; design values are checked for characters that could break out of a declaration |

**2FA and passkeys.** The sign-in form sends email and password only. If auth requires a second factor, this version of the UI has no screen for it. Passkey registration and token creation exist as client calls, protected by the password step-up (423 `password_confirmation_required`). Open hardening item, tracked privately.

The UI is **not** a security boundary. The server must enforce every rule; the UI only avoids showing what it will refuse.

## 9. Failure handling

| What goes wrong | What the UI does |
|---|---|
| Manifest cannot load or is invalid | Error picture and message, not an empty app |
| Offline or CORS | `network_error` problem, offline message |
| 401 | Sign-in-again dialog; draft kept |
| 403 / 404 | Clear message; screens look like unknown pages |
| 419 | CSRF message from the catalog |
| 422 | Messages on fields, else in the banner |
| 429 | Wait time from `Retry-After` (sign-in, account screens, screens) |
| 5xx / bad body | Catalog message and trace reference |
| Reads (GET) fail | Retried up to 2 times on no answer or 5xx; writes are never retried automatically |
| One crashing widget or cell | `RenderBoundary` shows a small notice; the rest works |
| Sign-out not confirmed | Stays signed in and says so |
| Leaving impersonation fails | Banner stays and says so |
| `localStorage` blocked | Preferences are just not remembered |

## 10. Install and enable

The package has no `strutvane` block in `package.json`, so `node strut install:ui` contributes nothing from this package *(the skeleton and installer add it)*.

- A new app gets it from `npm create strutvane` when a UI is chosen: `resources/ui/main.tsx`, `theme.css`, `index.html` and `config/ui.ts` come from the [skeleton](../skeleton/HLD.md).
- Change the look with `node strut design:use <name>` (framework command). It knows `crisp` and `vivid`.
- Vite builds `resources/ui`; in development the API and the UI share one port.

```mermaid
%% How a new app gets a UI.
flowchart LR
  cs["create-strutvane"]:::pkg
  sk["skeleton template<br/>resources/ui, config/ui.ts"]:::app
  npm[("npm registry")]:::ext
  app["new app"]:::app
  cs -- "copies and fills placeholders" --> sk
  sk --> app
  app -- "npm install ui and design" --> npm
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. The installer asks which design to use.
2. It copies the template and fills `{{DESIGN}}` and `{{DESIGN_PACKAGE}}`.
3. `npm install` adds the packages.

## 11. Decisions and references

| Reference | Topic |
|---|---|
| [ADR-0014](../../adr/0014-ui-from-manifest-with-registries.md) | UI from the manifest with registries |
| RFC-0016 | Admin screens from add-ons |
| RFC-0011 | Many-to-many relations in the manifest |
| [RFC-0009](../../rfcs/0009-model-relations-in-resources.md) | Model relations in resources |
| [RFC-0003](../../rfcs/0003-errors-and-messages.md) | Errors (RFC 9457) and message catalogs |
| `docs/design-contract.md` (ui repo) | The design contract |
| `docs/rfcs/0005-manifest-ui-fields.md` (ui repo) | Manifest UI fields |
| [design-crisp](../design-crisp/HLD.md), [design-vivid](../design-vivid/HLD.md), [design-strata](../design-strata/HLD.md) | Designs |
