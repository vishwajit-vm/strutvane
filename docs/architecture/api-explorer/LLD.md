# API explorer: Low-Level Design

> **npm:** `@strutvane/api-explorer` · **Version read:** 0.0.0
> **Code read from:** the snapshot of branch `feat/api-explorer-0.1`
> **Laravel equivalent:** Swagger UI / Scribe packages · **Status:** not released
> **Other files:** [HLD](HLD.md) · [architecture index](../README.md)

## 1. Source layout

```text
src/
  index.ts              # public barrel
  provider.ts           # ApiExplorerServiceProvider, gate token, request hook, local-mode check
  activation.ts         # decideActivation: on or off for this environment
  access.ts             # who may open: gate, permissionGate, local mode, origin checks
  settings.ts           # config/api-explorer.ts validation
  errors.ts             # codes, PROBLEMS, ApiExplorerError
  installer.ts          # install and uninstall
  install/
    stubs.ts            # config file source
    patch.ts            # text edits of providers.ts and config/index.ts
  document/routes.ts    # minimal OpenAPI 3.1 document from the route table
  http/
    handler.ts          # page, assets, openapi.json
    page.ts             # HTML shell, nonce, CSP
    assets.ts           # stylesheet and embedded script
    respond.ts          # base headers, JSON, problems
  client/
    explorer.ts         # the browser script (served as text)
    virtual.d.ts        # type of the virtual module holding the built script
scripts/
  client-text-plugin.mjs  # turns explorer.ts into a string at build time
  check-dist-script.mjs   # checks the built script (part of npm run ci)
```

## 2. Public API

Entry points `.`, `./provider`, `./installer`.

| Group | Exports |
|---|---|
| Access | `permissionGate`, `API_EXPLORER_VIEW_PERMISSION`, `admits`, `isLoopback`, `isLoopbackHost`, `hasLoopbackHostHeader`, `hostHeaderName`, `isCrossOrigin`, `isForwarded`, `FORWARDING_HEADERS`, `trustedProxyCount` |
| Activation | `decideActivation`, `DEVELOPMENT_ENVIRONMENTS` |
| Document | `buildRoutesDocument`, `openApiPath`, `resourcePath`, `MAX_ROUTES` |
| HTTP | `createApiExplorerHandler`, `renderPage`, `pageCsp`, `escapeHtml`, `pageScript`, `STYLE` |
| Config and errors | `resolveSettings`, `CONFIG_KEY`, `DEFAULT_PATH`, `DOCUMENT_SOURCES`, `ApiExplorerError`, `PROBLEMS` |

`/provider`: `ApiExplorerServiceProvider` (default), `ApiExplorerGateToken`, `HOOK_NAME` (`api-explorer.serve`), `describeApi`, `readRoutes`, `localModeUsable`, `permissionGate`.

**Framework subpaths:** `@strutvane/framework`, `/contracts`, `/core`, `/devkit`.

### 2.1 Main signatures

```ts
admits({ gate, local, environment, trustedProxies, request, context }): Promise<boolean>
permissionGate({ permission?, tenants? }): ApiExplorerGate
decideActivation({ enabled, allowProduction }, environment): { active, reason }
createApiExplorerHandler({ settings, title, describe, gate, environment, trustedProxies, logger })
  // { matches(request), serve(request, context): Promise<Response | undefined> }
buildRoutesDocument(routes, { title, apiPrefix, maxRoutes? })
describeApi(settings, routes, title, logger): { source, specUrl, document? }
resolveSettings(raw): ApiExplorerSettings
```

```mermaid
%% The settings object the whole package reads.
classDiagram
  class ApiExplorerSettings {
    +enabled bool
    +allowProduction bool
    +path string
    +local bool
    +source DocumentSource
    +specPath string
    +manifestPath string
    +apiPrefix string
    +tryItOut bool
    +maxSpecBytes number
    +maxResponseBytes number
  }
  class ApiExplorerError {
    +code string
    +hint string
    +status number
  }
  ApiExplorerSettings ..> ApiExplorerError : invalid values throw
```

1. The object is frozen after validation.
2. Errors carry a fix hint from the `PROBLEMS` catalog.

## 3. Module by module

### 3.1 Server side

```mermaid
%% Main server types.
classDiagram
  class ApiExplorerServiceProvider {
    +register(app)
    +boot(app)
    +shutdown()
  }
  class ApiExplorerHandler {
    <<interface>>
    +matches(request) bool
    +serve(request, context) Promise~Response~
  }
  class ApiExplorerAccessContext {
    +actor Actor
    +ip string
    +permissions PermissionProvider
  }
  class Described {
    +source string
    +specUrl string
    +document function
  }
  ApiExplorerServiceProvider ..> ApiExplorerHandler : creates
  ApiExplorerHandler ..> Described : uses
  ApiExplorerHandler ..> ApiExplorerAccessContext : checks
```

1. The handler is only created when `decideActivation` is active.
2. `Described` is computed on first use, after boot, when the route table is complete.

**`access.ts` → `admits()`**

1. Cross-origin browser requests are refused (`Sec-Fetch-Site` or a mismatching `Origin`).
2. With a gate, only `true` admits; a throwing gate denies.
3. Without a gate: `local` setting on, `APP_ENV=local`, zero trusted proxies, no forwarding headers, loopback client address, loopback URL host and loopback `Host` header.

**`permissionGate()`** needs a signed-in actor and a bound `PermissionProvider`; refuses tenant actors unless `tenants: true`; requires the grant exactly (it also checks that two random permissions are **not** granted, so a wildcard does not count).

### 3.2 Browser side (`client/explorer.ts`)

| Function | Job |
|---|---|
| `explorerMain` | read `data-` attributes, load document and manifest, render |
| `fetchJson`, `readBounded` | same-origin, no redirects, size limits |
| `collectOperations`, `collectParameters` | up to 2,000 operations from `paths` |
| `resolveRef`, `derefSchema` | local `$ref` only, max 512 characters, 8 hops, cycle-safe |
| `exampleFor`, `outlineSchema` | example value (depth 6) and readable outline (depth 8) |
| `resourceRefOf`, `visibility`, `manifestRecordSchema` | hide operations and describe fields from the manifest |
| `renderOperationBody`, `renderTryItOut` | built lazily when a row opens |
| `buildRequestUrl`, `isSendableHeader`, `readCookie`, `sendRequest` | the try-it-out request |

`CLIENT_FUNCTIONS` lists these in order; `clientScript()` wraps their source in a strict function and calls `explorerMain(window)`.

## 4. Flows in detail

### 4.1 Boot

```mermaid
%% provider.ts boot().
sequenceDiagram
  autonumber
  participant P as boot
  participant A as decideActivation
  participant L as localModeUsable
  participant H as hooks
  P->>A: settings and environment
  alt refused or disabled
    P->>P: stop, maybe warn
  else active
    P->>L: check APP_URL is loopback
    P->>H: on http.onRequest after auth.identity
  end
```

1. and 2. `production_refused` logs a warning; `disabled` is silent.
3. Activation does not depend on the request.
4. `localModeUsable` turns `local` off when `APP_URL` names a non-loopback host.
5. The hook is registered `failSoft`.

### 4.2 Request

1. `matches`: path equals the base or starts with it.
2. `admits` with `actor`, `clientAddress`, and the current `PermissionProvider`. Not admitted: return `undefined`, so the router answers its usual 404.
3. Non `GET`/`HEAD`: `405` with `Allow`.
4. Routes: base (HTML), `assets/app.js`, `assets/app.css`, `openapi.json` (only with the `routes` source), else `404`.
5. Admitted answers stop the hook chain.

### 4.3 Describing the API

`describeApi`: with `source: auto`, use `openapi` when a `GET` route serves `specPath` (or when the route table cannot be read), else `routes`. `buildRoutesDocument` keeps routes under `apiPrefix`, drops fallbacks and the `HEAD` that goes with `GET`, adds `x-strutvane-route-name`, `x-strutvane-middleware`, and `x-strutvane-resource-path` with `x-strutvane-resource-action` for resource routes. Operation ids are made unique.

### 4.4 Send

1. Build values: path params (required), query, allowed headers, `accept: application/json`.
2. `buildRequestUrl` refuses odd templates, missing values, dot segments, and anything that leaves the origin.
3. Validate JSON bodies, limit 1 MiB.
4. Add `x-xsrf-token` for unsafe methods.
5. `sendRequest`: `mode: same-origin`, `redirect: manual`, `credentials: same-origin`, 30 s abort.
6. Show status, time, headers (at most 100) and the formatted body.

### 4.5 Page load in the browser

```mermaid
%% client/explorer.ts explorerMain()
sequenceDiagram
  autonumber
  participant M as explorerMain
  participant F as fetchJson
  participant C as collectOperations
  participant R as render
  M->>M: read data attributes from body
  M->>F: load the document
  M->>F: load the manifest up to 2 MiB
  M->>C: operations, max 2000
  M->>M: visibility for each operation
  M->>R: groups by first tag, one details row each
  R->>R: build a row body on first open
  M->>M: wire the filter box
```

1. A missing or odd `data-spec` or size shows "The page is misconfigured".
2. The document must be OpenAPI 3 with `paths`. A 404 with the `openapi` source suggests switching to `routes`.
3. A manifest that fails to load is not fatal; everything is listed with a notice.
4. to 7. Rows are cheap until opened, so a large API stays fast.
8. Filtering hides rows by method, path, summary, operation id and tag.

### 4.6 From route table to document

| Route fact | Document field |
|---|---|
| `uri` with `{post:slug}` or `{id?}` | path `{post}`, `{id}` |
| `methods` | one operation per method (`head` dropped when there is a `get`) |
| `name` | `operationId` (made safe and unique) and `x-strutvane-route-name` |
| first path segment after the prefix | `tags` |
| `middleware` | `x-strutvane-middleware` (at most 50) |
| `resourceAction` `index`, `store`, `show`, `update`, `destroy` | `x-strutvane-resource-path` and `x-strutvane-resource-action` |
| `fallback` | skipped |

At most 5,000 routes are read; the rest are counted in `x-strutvane-api-explorer.truncated`. Nested resources get no resource extensions, so they stay "not checked".

### 4.7 Installer

1. `install` keeps an existing `config/api-explorer.ts`.
2. It adds both env keys with `false`.
3. `addToProviders` and `addToConfigIndex` edit a flat list only. A nested list, an existing name, or an unknown shape returns `undefined`, and the installer prints the lines to add by hand.
4. The import line follows the file's quote and semicolon style.
5. `uninstall` reverses the two edits and removes the env keys.

### 4.8 Response headers

| Header | Value |
|---|---|
| `x-content-type-options` | `nosniff` |
| `referrer-policy` | `no-referrer` |
| `cache-control` | `no-store` |
| `x-frame-options` | `DENY` |
| `cross-origin-resource-policy`, `cross-origin-opener-policy` | `same-origin` |
| `x-robots-tag` | `noindex, nofollow` |
| `content-security-policy` | `default-src 'none'`; the page replaces it with a nonce policy with `connect-src 'self'` and `require-trusted-types-for 'script'` |

The asset URLs carry `?v=` plus a short SHA-256 of the script and style, so a new release is never served from cache.

## 5. Types and schemas

| Type | Fields |
|---|---|
| `ApiExplorerSettings` | the config keys in section 7 of the HLD |
| `RouteInfo` | `methods`, `uri`, `name`, `middleware`, `parameters`, `resourceAction`, `fallback` |
| `Operation` | `method`, `path`, `operationId`, `summary`, `tag`, `parameters`, `requestBody`, `responses`, `resource`, `middleware` |
| `Activation` | `active`, `reason` (`disabled`, `production_refused`, `production_allowed`, `enabled`) |

No database tables.

## 6. State machines

```mermaid
%% Whether the explorer exists in a process.
stateDiagram-v2
  [*] --> Off
  Off --> Off : disabled or production refused
  Off --> Mounted : activation active at boot
  Mounted --> Off : shutdown removes the hook
```

1. There is no runtime toggle; a config change needs a restart.

## 7. Errors

| Code | Status | Meaning |
|---|---|---|
| `api_explorer_invalid_config` | 500 | Bad setting |
| `api_explorer_not_found` | 404 | Unknown path under the explorer |
| `api_explorer_method_not_allowed` | 405 | Only `GET` and `HEAD` |
| `api_explorer_no_document` | 404 | `openapi.json` asked while the source is `openapi` |
| `api_explorer_internal_error` | 500 | Logged by error name |

### 7.1 Hints sent with problems

| Code | Fix hint |
|---|---|
| `api_explorer_invalid_config` | fix the setting named in the message in `config/api-explorer.ts` |
| `api_explorer_not_found` | the explorer serves its page, `assets/app.js`, `assets/app.css` and `openapi.json` |
| `api_explorer_method_not_allowed` | use `GET`; test requests go to your API |
| `api_explorer_no_document` | set `source` to `routes` or `auto` to have the explorer build a document |
| `api_explorer_internal_error` | read the app log, module `api-explorer` |

Messages shown inside the page (not problems): a document answering 401 says "sign in first", 403 "your account may not read it", 404 "the app does not serve it"; a try-it-out with no answer in 30 seconds says so; a redirect is reported and not followed.

### 7.2 Log messages at boot

| Message | Meaning |
|---|---|
| `api-explorer: not started, config/api-explorer.ts is invalid` | disabled app with a bad file |
| `api-explorer: not started, APP_ENV is not a development environment` | production refused |
| `api-explorer: running in production` | override is on; bind a gate |
| `api-explorer: local mode is off, because APP_URL is not a loopback address` | use a gate or a localhost `APP_URL` |
| `api-explorer: the app has no route table to describe` | set `source` to `openapi` |

## 8. Configuration resolution

1. `register()` calls `resolveSettings(config('apiExplorer'))`. If it throws and `enabled` is not `true`, defaults are used and a warning is printed at boot.
2. `maxSpecBytes` 64 KiB to 50 MiB; `maxResponseBytes` 1 KiB to 16 MiB.
3. Paths must be plain same-origin paths. `path` may not overlap `apiPrefix`, `specPath` or `manifestPath`.
4. Trusted proxy count is the larger of `app.trustProxy` and `TRUST_PROXY`; anything odd counts as at least 1.

## 9. Extension points

| Point | How |
|---|---|
| Who may open it | bind `ApiExplorerGateToken` |
| Permission name, tenant access | `permissionGate({ permission, tenants })` |
| Hook ordering | `HOOK_NAME` |
| Document source | `source`, `specPath` |

Connections used: hooks, container tokens, HTTP plus manifest, installer.

## 10. Tests

| File | Covers |
|---|---|
| `test/access.test.ts`, `test/provider.test.ts`, `test/settings.test.ts` | access rules, activation, wiring, config |
| `test/routes-document.test.ts` | routes to OpenAPI |
| `test/client-units.test.ts`, `test/client-page.test.ts`, `test/client-script.test.ts` | browser functions and page in jsdom |
| `test/installer.test.ts`, `test/types.test-d.ts` | install and types |

`npm run ci` also runs `scripts/check-dist-script.mjs`. `NEXT.md` says it was checked in Chromium by the author.

## 11. Limits and open items

- The routes document describes no bodies or responses.
- Operations without resource extensions are labelled "not checked" rather than hidden.
- No bearer-token testing and no code samples.
- An open hardening item is tracked privately.
- Open: framework OpenAPI (its RFC work), server-side filtering, hub RFC port, tooling manifest target.
