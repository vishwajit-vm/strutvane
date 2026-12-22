# API explorer: High-Level Design

> **npm:** `@strutvane/api-explorer` · **Version read:** 0.0.0 (first release will be 0.1.0)
> **Code read from:** the snapshot of branch `feat/api-explorer-0.1`
> **Laravel equivalent:** Swagger UI / Scribe packages · **Status:** not released, built on the branch
> **Other files:** [LLD](LLD.md) · [architecture index](../README.md)

## 1. At a glance

The API explorer is one page that lists the app's API operations and lets a developer **try them with their own signed-in session**. It is off by default, closed by default, and adds no write endpoint of its own.

| Question | Answer |
|---|---|
| Where is it? | `/_strutvane/api-explorer` |
| Where do operations come from? | The app's OpenAPI document, or a document built from the route table |
| Who may open it? | An app gate, or a developer on their own machine in `local` mode |
| Who sends the test requests? | The browser, to the same site, with the user's cookies |
| Third-party code? | None. The page script is the package's own |

## 2. Where it sits

```mermaid
%% The explorer among its neighbours.
flowchart LR
  dev(["Developer"]):::actor
  browser["Browser page and script"]:::app
  app["The app: routes, policies, gate"]:::app
  ex["@strutvane/api-explorer"]:::pkg
  fw["@strutvane/framework: hooks, routes, manifest"]:::pkg
  dev --> browser
  browser -. "GET page and assets" .-> fw
  fw -. "hook http.onRequest: api-explorer.serve" .-> ex
  browser -. "HTTP: OpenAPI document and manifest" .-> fw
  browser -. "try it: HTTP to the app API" .-> app
  app -- "ApiExplorerGateToken (container token)" --> ex
  ex -- "reads app.routes" --> fw
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. The package answers from the request hook, after identity, only for its own path.
2. The page reads the API description and the per-user manifest from the app.
3. Test requests go from the browser straight to the app's API. There is no server proxy.

## 3. Responsibilities and non-goals

| It does | It does not (0.1) |
|---|---|
| Serve a page, a script and a stylesheet | Generate the OpenAPI document (the framework should) |
| Build a minimal document from routes | Describe bodies in that routes document |
| Try requests with the session | Accept pasted bearer tokens |
| Hide operations the user cannot use | Enforce anything: the API decides every call |
| | Show code samples or version diffs |

## 4. Building blocks

```mermaid
%% Parts of the server and the browser side.
flowchart TB
  prov["provider.ts"]:::pkg
  act["activation.ts: on or off"]:::pkg
  acc["access.ts: who may open"]:::pkg
  hand["http/handler.ts"]:::pkg
  page["http/page.ts: HTML and CSP"]:::pkg
  asset["http/assets.ts: script and style"]:::pkg
  doc["document/routes.ts"]:::pkg
  cli["client/explorer.ts: runs in the browser"]:::app
  prov --> act
  prov --> hand
  hand --> acc
  hand --> page
  hand --> asset
  prov --> doc
  asset -- "embeds at build time" --> cli
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. Activation decides once whether to run at all; access decides for every request.
2. The browser script is TypeScript turned into a string at build time.

## 5. Key flows

### 5.1 Opening the page

```mermaid
%% Admit or stay invisible.
sequenceDiagram
  autonumber
  participant B as Browser
  participant K as Framework
  participant H as ExplorerHandler
  B->>K: GET /_strutvane/api-explorer
  K->>H: onRequest after identity
  H->>H: same origin and gate or local mode
  alt not admitted
    H-->>K: no answer
    K-->>B: the app's own 404
  else admitted
    H-->>B: HTML with nonce CSP
    B->>H: GET app.js and app.css
  end
```

1. and 2. Only requests under the explorer path are considered.
3. Cross-origin requests are refused. Without a gate, only local mode admits.
4. and 5. A refused caller cannot tell the page exists.
6. and 7. The page has no inline script or style and loads two same-origin files.

### 5.2 Loading the operations

```mermaid
%% In the browser.
sequenceDiagram
  autonumber
  participant P as PageScript
  participant A as App
  P->>A: GET OpenAPI document
  P->>A: GET /.well-known/strutvane.json
  P->>P: collect operations, max 2000
  P->>P: hide what the manifest says you cannot do
  P-->>P: render grouped list
```

1. The document URL is the app's `specPath` or the explorer's own `openapi.json`.
2. The manifest is built per actor by the framework.
3. and 4. Operations that name a resource and action are hidden when the manifest says no. Others stay and are labelled "not checked".
5. Text is only ever added with `textContent`.

### 5.3 Try it

```mermaid
%% A test request from the browser.
sequenceDiagram
  autonumber
  participant U as User
  participant P as PageScript
  participant A as AppApi
  U->>P: fill fields and click Send
  P->>P: build a same origin URL
  P->>P: add CSRF token for unsafe methods
  P->>A: fetch with session, no redirects
  A-->>P: status, headers, body
  P-->>U: show as text
```

1. Nothing is sent without a click, and the page never pre-fills from its own URL.
2. Path values are encoded; `.` and `..` are refused; the result must stay on this origin and path.
3. The `XSRF-TOKEN` cookie becomes the `X-XSRF-TOKEN` header.
4. to 6. 30 second timeout, response reading capped.

### 5.4 The access decision

```mermaid
%% access.ts admits(): every "no" ends as the app's own 404.
flowchart TB
  req["Request under the explorer path"]:::app
  origin{"Cross origin?"}:::pkg
  gate{"Gate bound?"}:::pkg
  ask{"Gate returns true?"}:::pkg
  local{"All local mode checks pass?"}:::pkg
  yes["Serve the page"]:::pkg
  no["Do not answer: app 404"]:::ext
  req --> origin
  origin -- "yes" --> no
  origin -- "no" --> gate
  gate -- "yes" --> ask
  gate -- "no" --> local
  ask -- "yes" --> yes
  ask -- "no or throws" --> no
  local -- "yes" --> yes
  local -- "no" --> no
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. A request from another site is refused before anything else.
2. When the app binds a gate, the gate alone decides.
3. Without a gate only a developer on their own machine gets in.

### 5.5 Which operations are shown

| Verdict | When | Shown? |
|---|---|---|
| `allowed` | the manifest gives this actor the capability | yes |
| `hidden` | the manifest names the resource but not the capability, or does not list it | no, only counted |
| `unchecked` | no manifest, or the operation names no resource | yes, labelled "not checked" |

Hiding is only a convenience. The API checks every call.

## 6. Data it owns

None: the package creates no table and stores nothing.

## 7. Configuration

`config/api-explorer.ts` (config key `apiExplorer`, unknown keys refused):

| Key | Default |
|---|---|
| `enabled` | `false` (`API_EXPLORER_ENABLED`) |
| `allowProduction` | `false` (`API_EXPLORER_ALLOW_PRODUCTION`) |
| `path` | `/_strutvane/api-explorer` |
| `local` | `true` |
| `source` | `auto` (`openapi` or `routes`) |
| `specPath` | `/openapi.json` |
| `manifestPath` | `/.well-known/strutvane.json` |
| `apiPrefix` | `/api` |
| `tryItOut` | `true` |
| `maxSpecBytes` | 5 MiB |
| `maxResponseBytes` | 1 MiB |

## 8. Security

- **Off by default.** Runs only when enabled, and only in `local`, `development`, `testing` or `staging` unless production is allowed explicitly.
- **Closed by default.** A gate (usually `permissionGate()`, permission `api-explorer.view`, platform actors only) or strict local mode (loopback address and host, no proxy, no forwarding headers, loopback `APP_URL`).
- **No cross-origin access,** and hidden callers get the normal 404.
- **Read only.** Only `GET` and `HEAD` on its own path.
- **Strict content security policy** with nonces and Trusted Types; no HTML strings; sensitive request headers cannot be set by the page.
- `NEXT.md` records an open hardening item, tracked privately.

## 9. Failure handling

| What goes wrong | Result |
|---|---|
| Invalid config while enabled | Boot stops, naming the setting |
| Invalid config while disabled | Warning, explorer stays off |
| Production without permission | Warning, explorer off, app boots |
| Handler error | `500 api_explorer_internal_error`; the hook is `failSoft` |
| Gate throws | Treated as "no" |
| Document or manifest cannot load | Message on the page |

## 10. Install and enable

`node strut add api-explorer` writes `config/api-explorer.ts`, adds the two env keys, and registers the provider and config entry. Then set `API_EXPLORER_ENABLED=true`. For shared environments bind a gate: `app.container.value(ApiExplorerGateToken, permissionGate())`. Uninstall removes the registrations and env keys, and keeps the config file.

## 11. Decisions and references

- `RFC.md` in the package (draft).
- The access rules are kept the same as the [inspector](../inspector/HLD.md).
- [Integration map](../../17-integration-map.md).
- Open: read the framework's generated OpenAPI document when it exists, server-side per-actor filtering, hub RFC port, tooling manifest target.
