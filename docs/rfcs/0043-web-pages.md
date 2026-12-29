# RFC-0043: Web pages, public routes and pages beside the admin

- **Status:** Draft
- **Created:** 2026-12-29
- **Affects:** `@strutvane/framework` (seams: `ctx.page()`, a page-renderer token, `ctx.scopeFor()` on every web route, a session store the framework can start on demand, CSRF refusals for requests without a session, an opt-in HTML sign-in redirect, the admin's mount path, `public/` files, the dev SSR module runner and a dev path guard), a new add-on **`@strutvane/pages`** (the React side: renderer, client router, forms, head, generators), `@strutvane/ui` (a base path), the design packages (a tokens-only stylesheet), skeleton and create-strutvane (a "website + admin" starter). No change to `contracts` beyond two types.
- **Evidence:** [spike 22](../../spikes/22-web-pages/) (its `REPORT.md` has the test count, the timings and what each number is worth). The spike's session and CSRF code is a **stand-in** that models the behaviour proposed in §5.6; it is not evidence that the framework's current CSRF code behaves that way (it does not, T13).
- **Reviews:** an architecture review and a security review of the first draft (2026-12-29) were folded in; §13 lists what changed.
- **Related:** D8 (Hono), D14 (React 19 + Vite + TanStack), D15 (one port), D22 (one error model), docs/05 §1, docs/12 §3.2/§3.5/§8, docs/17 §2–§6, docs/18 §5.2 (CSRF), docs/20 rows "Views / Blade", "Folio", "Inertia, Livewire", RFC-0003 (problems and messages), RFC-0028 (Strata), RFC-0039 (translations).

## 1. Summary

The project lead asked: *"Can we build a website there, apart from the admin panel?"* Today the honest answer is "only by hand". This RFC makes it first-class, the way `routes/web.php` + Inertia does it for Laravel, but native to our stack:

```ts
// routes/web.ts
export default defineRoutes((router) => [
  router.page('/', 'home', { head: { title: 'Acme' } }),           // a page with no loader
  router.get('/blog/:slug', [BlogController, 'show']).name('blog.show'),
  router.get('/account', [AccountController, 'index']).middleware('auth'),
])

// app/http/controllers/blog.controller.ts
export class BlogController {
  async show(ctx: HttpContext): Promise<Response> {
    // The policy's row filter for 'view' AND the tenant scope (scopeFor exists today on the
    // CRUD route context, T7; this RFC puts it on every web route's context).
    const scope = await ctx.scopeFor(Post, 'view')
    const post = await findBySlug(ctx.repository(Post), ctx.param('slug'), scope)
    if (post === undefined) return ctx.notFoundPage()        // same answer for a draft, a missing post, another tenant's
    return ctx.page('blog/show', { post: pick(post, ['slug', 'title', 'body']) }, { title: post.title })
  }
}

// resources/site/pages/blog/show.tsx  (node strut make:page blog/show)
export default function BlogShow({ post }: PageProps<{ post: PublicPost }>) {
  return <article><h1>{post.title}</h1><p>{post.body}</p></article>
}
```

- **First load:** the server renders the page with React 19 (`renderToReadableStream`), in the same Node process and on the same port as the API and the admin. No separate SSR server.
- **Clicks after that:** in-app visits fetch the next *page object* as JSON (the Inertia protocol's shape) and swap the component, so the site feels like an SPA.
- **Data:** loaders read through the same deny-by-default policies and the same tenant scope as the CRUD API, and forms get the same CSRF rules as every web route (made stricter for guests, §5.6). A page receives only the props its loader picked.
- **Look:** public pages use the chosen design's tokens (Crisp, Vivid, Strata), not the admin shell, so one `node strut design:use` re-themes both.
- **Static pages:** marketing pages can be prerendered at build time into plain files that need no nonce and cache anywhere.

## 2. Motivation

B2B apps almost always have a public face next to the admin: a marketing site, a blog or changelog, docs, pricing, and a **customer portal** (sign in, see your orders, invoices, tickets). Laravel covers these with Blade, Inertia, Livewire and Folio. Strutvane today covers only the admin and the API, and our own parity matrix parks the rest ("Views / Blade ➖", "Folio ➖ … Revisit if users ask", "Inertia, Livewire ➖", `docs/20-laravel-parity.md:51`, `:166`, `:169`). The lead is now asking. No RFC on web pages, Inertia or SSR exists or was rejected (`docs/rfcs/README.md` index, checked 2026-12-29).

Without this, a developer who wants a public page has three bad choices: hand-written HTML strings, a page inside the admin SPA (client-rendered, behind the admin's shell and sign-in, invisible to search engines), or a second app (Next.js, Astro) on another port with its own auth, CORS and deployment, which is what D15 ("API + UI on one port") exists to avoid.

## 3. Today's state (framework 0.5.9, skeleton/create-strutvane 0.5.7, ui 0.5.2)

Facts read from `main` on 2026-12-29 (framework `c9af499`, skeleton `fd1c2e2`, ui `85e355a`):

| # | Fact | Where |
|---|---|---|
| T1 | Web routes exist and get the `web` middleware group (CSRF), like Laravel's `routes/web.php`. | framework `src/routing/router.ts:163-167`, `src/foundation/application.ts:1377` |
| T2 | A web route can answer HTML only as a string: `ctx.html(markup)`. There is no view, template or React renderer anywhere in the framework (no `renderToString`/`renderToReadableStream`). | `src/http/app/context.ts:432`; grep of `src/` |
| T3 | In an app with a UI, `/` and every unmatched `GET` belong to the admin SPA; `routes/web.ts` is empty there. In an API-only app, `/` is a welcome page built from a string with a hand-written `escapeHtml`. | skeleton `template/routes/web.ts:13-17`, `template/app/http/controllers/welcome.controller.ts:6-30` |
| T4 | The admin is served after routing for `GET`/`HEAD` outside `/api` and the framework's own paths: from `dist/web` in production (SPA fallback), through the project's Vite (`appType: 'spa'`) in `node strut dev`. A route always wins. | `src/http/app/web-ui.ts:1-18, 59-72`, `src/http/ui-paths.ts:17-51`, `src/runtime/server.ts:202-210`, `src/runtime/dev-ui.ts:253-267` |
| T5 | "Your own pages" today means client routes inside the admin SPA (`routes: RouteDefinition[]`), drawn in the admin shell. | skeleton `template/resources/ui/main.tsx:12-13`; ui `src/react/StrutvaneApp.tsx` (prop `routes`) |
| T6 | Every response already gets a per-request CSP nonce in `script-src`/`style-src` (`page` preset), exposed as `ctx.nonce`. The built admin's HTML gets a static CSP with no inline script. | `src/security/secure-headers.ts:8-10, 143`, `src/http/app/context.ts:178-186`, `src/http/static-files.ts:39-42` |
| T7 | The actor and tenant are resolved for every request by the `http.onRequest` hook before the route runs, web routes included. `authorize()` is deny-by-default. The policy row filter is already public on the route context: `RouteContext.scopeFor(model, action): Promise<Scope>` and `repository(model)`. `ctx.scope` already exists too, and means the **tenant-only** scope, so this RFC must not reuse that name for the policy filter. | `src/foundation/application.ts:1670-1690`, `src/auth/gate.ts:262-274`, `src/http/route.ts:80-100`, `src/http/policy-filter.ts:1-14` |
| T8 | The `auth` middleware answers a guest with `401` + `WWW-Authenticate: Bearer`, also for a browser navigation; there is no "send me to the sign-in page". | `src/http/app/guards.ts:47-51` |
| T9 | The framework never depends on Vite or React: it resolves the **project's** Vite at run time. | `src/runtime/dev-ui.ts:1-17` |
| T10 | The skeleton ships `public/robots.txt`, but nothing appears to serve the project's `public/` folder (Vite's root is `resources/ui`, so its `publicDir` is `resources/ui/public`; the static handler serves only `dist/web`). *(Read from the code, not run.)* | skeleton `template/public/robots.txt`, `template/vite.config.ts:7-14`; framework `src/runtime/server.ts:202` |
| T11 | Design packages: Strata exports `./tokens.css`; Crisp exports only its full `./crisp.css` (tokens and admin styles together). | `design-strata/package.json` exports (0.5.0), `design-crisp/package.json` exports (0.5.0) |
| T12 | The admin's router is the ui package's own (`src/react/router.tsx`), not TanStack Router. | ui `src/react/StrutvaneApp.tsx:106` |
| T13 | Sessions belong to `@strutvane/auth`; the framework's `SessionStore` seam only flushes. The framework's CSRF check runs only when the session cookie is present (a request with no session cookie is not checked), and reads `_token` only from urlencoded bodies. So a guest form today has no CSRF protection, and the framework cannot start a session on demand. | `src/http/session/contract.ts:2-8`, `src/http/app/csrf.ts:1-35`, `src/http/csrf.ts` (`verifyCsrf`) |
| T14 | The framework already has a final header pass that sets a private `Cache-Control` for personal responses, but a value the handler set itself outranks it. | `src/security/secure-headers.ts:345-360` |
| T15 | `node strut dev` serves the admin through Vite with `appType: 'spa'` and an `fs.deny` list (`DEV_UI_PRIVATE_DIRS`: `database`, `storage`, `config`, `.strutvane/local`), which does not list `app`. | `src/runtime/dev-ui.ts:141-216, 158, 253-267` |

## 4. Options

Third-party facts are from the research note in §12 (read 2026-12-29).

| Option | Rendering | Fits Hono + React 19 + Vite on one port? | Same policies, tenancy, session/CSRF? | Designs theme it? | Effort | Risk | Verdict |
|---|---|---|---|---|---|---|---|
| **A. Status quo**: `ctx.html()` strings + client routes in the admin | strings / client-only | yes | yes / yes | no / admin shell only | none | XSS by hand; no SEO for SPA routes | ✗ not first-class |
| **B. Page protocol + in-process React 19 SSR** (Inertia's shape, our server adapter and client) | SSR (streaming), static prerender, client-only per route; JSON visits | **yes**: a Hono response; the project's Vite in dev; one SSR bundle in prod | **yes**: loaders are ordinary web-route controllers | yes (tokens) | medium (spike: ~900 lines for the core) | low–medium: we own SSR edge cases | ✓ **recommended** |
| C. Embed React Router 8 framework mode (`createRequestHandler`) | SSR, prerender, SPA, `.data` visits | yes via a fetch handler; a second Vite plugin and build | partly: its loaders are not our controllers; session/CSRF bridged | yes | medium | medium: two routers (ui's own + RR); the community Hono adapter pins Hono ^4.13 | ✗ second routing model |
| D. TanStack Start behind Hono | streaming SSR, server functions | plausible (fetch contract) *(unverified inside Hono)* | partly: server functions bypass our routes unless wrapped | yes | medium | medium: Start owns the build and entry | ✗ for now; revisit |
| E. Astro 7 (`@astrojs/node` middleware, `astro/hono`) | SSG/SSR + islands | separate toolchain and build; Node `req`/`res` handler | partly | yes | medium | medium: two toolchains | ✗ core; fine as an app's own choice for a docs-like site |
| F. HonoX / `hono/jsx` | SSR + islands | yes | yes | yes | low–medium | **high**: HonoX is "alpha"; `hono/jsx/dom` is not React (no shadcn/Radix) | ✗ |
| G. Next.js 16 | RSC, PPR | **no**: own server and Turbopack; a custom server is discouraged | no | yes | high | high | ✗ |
| H. String templates (an Edge/Blade-like engine) | server templates | yes | yes | yes (CSS) | medium | medium: a second component model next to React; a template language to secure | ✗ against D14 |

Why B: it is the only option where **a public page is just a web route** (same controller, middleware, policies, tenant, session, CSRF, error model and route list), React stays the one component model (D14), and nothing new runs beside the app process. Inertia proved the protocol over a decade in Laravel; we keep its wire shape so `@inertiajs/react` could be a drop-in client later (§11 Q6).

## 5. Design

### 5.1 Where things live (package boundaries)

The framework must not import React (T9). So the work splits like Laravel's: the framework has the response and the hook; an add-on brings the front-end adapter.

| Part | Package | Why there |
|---|---|---|
| `ctx.page()`, `router.page()`, `ctx.notFoundPage()`, the protocol (headers, 409, `Vary`), props checks, `ctx.scopeFor()`/`ctx.repository()` on web routes, a `SessionStoreToken` and session-on-demand, CSRF for session-less requests, the opt-in HTML sign-in redirect, admin mount path, `public/` files, the dev path guard | `@strutvane/framework` | they are HTTP, sessions and authorization, and need no React |
| `PageObject`, `PageHead` types | `@strutvane/framework/contracts` | the framework and the add-on compile against one definition (integration map mechanism 1) |
| `PageRenderer` (render a page object to an HTML stream) | contract in framework, **implementation** in `@strutvane/pages`, provided through `PageRendererToken` (mechanism 2) | React lives in the add-on |
| Client router (`PageApp`, `Link`, `useRouter`, `useForm`), `boot()`, `<Head>`, `make:page`, `pages:build` (prerender), its rows in `route:list` | `@strutvane/pages` | React, Vite, generators |
| Site layout, pages, client entry, SSR entry | the **app** (`resources/site/`), generated and owned | L0–L3 ownership (D6) |
| Tokens-only stylesheet | each design package (`./tokens.css`) | the look belongs to designs (RFC-0028) |

`@strutvane/pages` depends on the **published** framework as peer + dev, and on `react`/`react-dom` as peers. It never imports `@strutvane/ui` or a design package: the app's `site.css` imports the design's `tokens.css`, which is the app's choice, not a package link.

**Two existing decisions this touches (architecture review):**

- **Decision #144** keeps React screens out of add-ons: add-ons describe admin screens through the manifest and `@strutvane/ui` draws them. `@strutvane/pages` is not that kind of add-on. It is a **front-end adapter**, like `@strutvane/ui` itself: it draws no screens of its own and ships the React runtime the app's own pages use. This RFC asks the lead to record that distinction with its acceptance (Q10). RFC-0040 (form builder) lists "no guest-facing form renderer" as its gap 14; pages is where that renderer would live.
- **D14** names TanStack (Router, Form). The spike's client router is ~150 lines and the admin already uses its own router (T12), not TanStack Router. Two ways to stay inside D14: build `PageApp` on TanStack Router's SSR support (TanStack Router SSR without Start, §12), or record an ADR that the page client is a small protocol client, not an app router. Q10 recommends the ADR, because the protocol (one component per URL, the server owns routing) needs no client route tree.

### 5.2 App layout and generators

```text
routes/web.ts                         # page routes (and any other web routes)
app/http/controllers/*.controller.ts  # loaders: server-only, never in the client graph
resources/site/                       # the site's Vite root (separate from resources/ui)
  client.tsx                          # browser entry: boot({ resolve, layout })
  server.tsx                          # SSR entry: exports layout + eager page registry
  layout.tsx                          # site header/nav/footer (owned)
  site.css                            # @import "@strutvane/design-<name>/tokens.css"; Tailwind 4
  pages/home.tsx, pages/blog/show.tsx, pages/errors/{not-found,forbidden,server-error}.tsx
config/pages.ts                       # mount, SSR mode default, head defaults, sitemap
```

Commands (all through `node strut`, declared in the add-on's `strutvane` block, docs/17 §6.1):

| Command | Does |
|---|---|
| `install:pages` | adds `resources/site/`, `config/pages.ts`, the error pages, the Vite input; moves the admin to `/admin` if `@strutvane/ui` is installed (installer `enhances`, §5.9) |
| `make:page <name> [--controller] [--static] [--layout <name>]` | `resources/site/pages/<name>.tsx` (+ a controller method, a route line and a feature test) |
| `make:layout <name>` | another layout (e.g. `docs`, `portal`) |
| (in `route:list`) | each page route shows its component, render mode and policy columns; no separate `pages:list` command |
| `pages:build` | prerenders `static` routes into `dist/site/static/` (also run by `node strut build`) |

Pages are found by folder (`import.meta.glob`), so there is no registry to keep in sync (D7). The site's Vite root is `resources/site`, and the SSR entry is `resources/site/server.tsx`; controllers and routes stay under `app/` and `routes/`, outside the Vite root (spike layout: `app/` = site, `server/` = server-only). **Spike finding F1:** the eager (server) and lazy (browser) registries must be two modules; one module holding both globs put every page into the browser's entry chunk (2 chunks instead of 10).

### 5.3 The page protocol

The Inertia v3 shape with our header names (§11 Q6 covers compatibility):

```ts
interface PageObject {            // @strutvane/framework/contracts
  readonly component: string      // 'blog/show' → resources/site/pages/blog/show.tsx
  readonly props: Readonly<Record<string, unknown>>  // JSON-safe, picked by the loader
  readonly url: string            // path + query, for history
  readonly version: string        // hash of the site's client manifest ('dev' in node strut dev)
  readonly head: PageHead         // title, description, canonical, robots, openGraph, jsonLd
}
```

| Request | Answer |
|---|---|
| A navigation (no `X-Strut-Page`) | `200 text/html`: the rendered document; the page object in `<script type="application/json" id="sv-page">` |
| `X-Strut-Page: true` + `X-Strut-Page-Version` = current | `200 application/json`: the page object; `X-Strut-Page: true` |
| `GET` visit with a different version | `409`, empty body, `X-Strut-Location: <url>`: the client does a full load (a deploy happened), only of a same-origin path |
| A redirect from a loader or an action | `302`/`303` as usual; `fetch` follows it and the final `GET` answers with the page object |
| Every page answer | `Vary: X-Strut-Page, Cookie`. JSON visits and 409s are always `Cache-Control: private, no-store`: many CDNs ignore `Vary`, and a cached JSON body at the HTML URL would reach every visitor |

The client accepts a visit answer only when it is a page object, carries `X-Strut-Page: true`, and its final URL (after redirects) is on the site's own origin; anything else, a network error included, becomes a full page load of the clicked path. A `Link` to another origin is a plain link (spike tests).

The component name must match `^[a-z0-9-]+(\/[a-z0-9-]+)*$` (never a path or URL); an unknown name is a boot-time error (checked when `route:list` or `node strut start` loads the routes) and a 500 at run time.

### 5.4 Server rendering

- **In-process**, through `PageRendererToken`. Unlike Inertia on Laravel (a separate Node SSR server, with client-side fallback when it is down), our server *is* Node: no second process, no port, no fallback mode to test.
- React 19 `renderToReadableStream`; the `<head>` is flushed first, the body streams; a request whose `User-Agent` looks like a crawler, and every prerender, waits for `allReady`. Client disconnect cancels the React stream (spike: `cancel()` forwards to the reader).
- **Inline scripts.** The page object is a JSON script (never executed, so the CSP needs no nonce or hash for it), and the entry is an external module from `'self'`. Two cases do add inline executable scripts, and each carries `ctx.nonce`: `node strut dev` (Vite's React Refresh preamble), and **streaming** whenever a `Suspense` part resolves after the shell (React 19 inserts small inline scripts that move the late HTML into place). Crawlers and prerendering wait for `allReady`, so their HTML has no inline script; `pages:build` fails if prerendered output contains one, because a static file has no per-request nonce. Spike tests: script inventory, dev preamble nonce, late-part scripts all carry the nonce, crawler output has none.
- **CSP:** page responses use the framework's own `page` preset (T6; `base-uri 'self'`, `report-uri` as configured), not a second policy. Radix/shadcn components render `style=""` attributes, which a nonce does not cover: Q11 decides between `style-src-attr 'unsafe-inline'` for pages and avoiding such components in generated pages.
- The SSR bundle is built with production React (`NODE_ENV=production`); a dev React build in production is a boot warning.
- The head is plain strings escaped by the renderer; `jsonLd` goes into `<script type="application/ld+json">` through the same serialiser (also non-executing).
- Render modes per route: `ssr` (default), `static` (prerendered at build, served as a file, SSR fallback when the file is missing), `client` (send the shell + page object, `createRoot` instead of `hydrateRoot`; for heavy portal screens). `client` is not proven by the spike.
- A render timeout (default 10 s, `config/pages.ts`) aborts through `AbortSignal`. If the shell has not been sent, the answer is the static 500 page; if it has, React gives up on the late parts, which stay as their fallbacks, and the error is logged (spike test: a never-resolving part ends at the timeout, crawler included).
- A per-process cap on concurrent renders (default 64) queues further page requests briefly and then answers 503, so a flood of slow pages cannot starve the API on the same port.

### 5.5 Loaders, data and authorization

A loader is an ordinary web-route controller method; nothing about it is special to pages:

- `ctx.page(component, props, head, options?)` → `Response`.
- `await ctx.scopeFor(Model, ability)` and `ctx.repository(Model)`: the existing route-context API (T7), made available on every web route's context. `scopeFor` is the policy's row filter for `ability` ANDed with the tenant scope, so a loader can never read wider than the CRUD API would. A loader that queries without it still has RLS under it (ADR-0007), but `security:check` lists such routes.
- **Props are checked** before anything is sent, failing closed in every environment:
  - Plain JSON data only: plain objects (or null-prototype), arrays, strings, finite numbers, booleans, `null`. Refused, each as a 500 naming the prop path and saying "pick the fields you want to show": a model or any class instance (a `Date` too; pass `toISOString()`), an object with `toJSON()` (it could serialise fields the check never saw), accessor properties, functions, `bigint`, symbols, `undefined`, `NaN`/`Infinity`, cycles, and the keys `__proto__`, `constructor`, `prototype` (spike: 17 tests).
  - Size cap (default 512 KB serialised) → 500 naming the page.
  - Reserved names (`auth`, `errors`, `flash`, `csrfToken`) are refused (spike test "reserved prop").
- **Shared props**, added by the framework: `auth.user` (`{ name }` from the actor; an id or more only through the `pages.share` hook, so nothing identifying is in every page by default), `flash`, `errors`, `csrfToken` (only with a session). Packages extend them only through the hook (mechanism 3).
- **No enumeration:** `ctx.notFoundPage()` renders the 404 page; loaders use it for "missing", "other tenant's" and "not allowed to view" alike, so a guest can't tell a draft from a missing post (spike tests). A record the visitor may not see is always that 404, never a 403 (a 403 tells "exists" from "missing"). The 403 page (`errors/forbidden`) is only for route-level abilities, such as a whole section the actor's role lacks, and never shows a stack trace.

### 5.6 Sessions, CSRF, sign-in

Today a guest form is unprotected and the framework cannot start a session (T13). Both are framework changes, recorded in an ADR with this RFC's acceptance:

- **Session store in the framework.** A `SessionStoreToken` (container token, mechanism 2) with `find`, `create`, `regenerate` and `flush`; `@strutvane/auth` provides the implementation it already has, and the framework ships a default (database or cookie-signed) so an app without auth can still have a contact form. Cookie as today (`HttpOnly`, `SameSite=Lax`, `Secure` + `__Host-` on https). Guest sessions have a short TTL and a per-IP creation rate limit, so session-on-demand cannot fill the store.
- **Session on demand:** a page starts a session only when it needs one (a form, a signed-in page, `options.session: true`). Anonymous marketing and blog pages set no cookie and can be cached (spike test).
- **CSRF for every unsafe request, session or not.** Browser signals first, before reading the body or the session: `Sec-Fetch-Site: cross-site` or `same-site`, or an `Origin` that is neither the **request's own origin** (as accepted by the trusted-hosts list, so `acme.example.com` and `globex.example.com` each accept their own posts) nor in `csrf.origins`, is refused with 419. This closes forged guest posts and login CSRF, since `SameSite=Lax` sends no cookie on a cross-site POST and today's check is skipped without one. Then, when a session exists, the session-bound token (header `X-XSRF-TOKEN`/`X-CSRF-TOKEN`, or `_token` from an urlencoded **or multipart** form, read from a size-capped copy of the body; 413 above the cap). A request with no session and no browser signals (a script) still has no token to check, which matches Laravel. The token rotates whenever the session id does (sign-in). Reuse the framework's existing `csrfTokenFor` and a `<CsrfField />` component in pages.
- A no-JS form post that fails the check gets an HTML **"page expired"** page (`errors/page-expired`, status 419); a JSON visit or API call gets the problem+json 419 (spike tests).
- Forms work **without JavaScript**: the page renders a hidden `_token` (only when it has a session) and posts normally; once hydrated, `useForm()` posts as a visit with `X-XSRF-TOKEN`. An action answers with `303` back; validation problems (RFC-0003 `issues`) are flashed as `errors` keyed by field path, messages from the catalogs.
- **Sign-in redirect (framework change, T8), opt-in:** a new key `auth.signInPath`, unset by default. Only when it is set, and only for a browser navigation (`Sec-Fetch-Mode: navigate`, or `Accept: text/html`) or a page visit on a web route, `auth` answers a guest with `302` to it with `?next=` set to a **same-origin path** (resolved with `new URL(next, ownOrigin)` and compared by origin; `//host`, `/\host`, schemes and control characters fall back to the default). Unset, or for any other request, it keeps today's `401`. The action that consumes `next` checks it again (spike tests).

### 5.7 Serving on one port

Order for a request: framework paths → `/api` → app routes (pages are routes, so they win) → admin under its mount path → `public/` files → the site's built assets → the 404 page (HTML navigation or page visit) or a problem+json 404 (anything else; an unknown `/api` path is always problem+json, spike test).

- **Admin mount path:** `config/ui.ts` gains `path` (default `/` without pages, `/admin` with pages, like Filament). `ui-paths.ts` (T4) excludes the mount's complement instead of serving every unmatched `GET`. `@strutvane/ui` needs a `basePath` prop (ui change; whether its router supports a base today is *(unverified)*). Moving an existing app's admin is a documented step (bookmarks, the `.env` `APP_URL`-based links in mail), never automatic on upgrade.
- **Dev:** `node strut dev` already resolves the project's Vite (T9). With pages installed it also loads `resources/site/server.tsx` through Vite's SSR module runner on each request (Vite 8: `server.environments.ssr.runner.import`; `ssrLoadModule` is the older API), so an edited page shows on the next request without a restart (spike: 33–80 ms from file write to new HTML, single runs). The app answers first; a request no route matched and that is not a page navigation goes to Vite through the existing fallthrough header. The site's Vite runs with `appType: 'custom'` (the admin's `'spa'` would answer unknown paths with its `index.html` and hide the site's 404).
  - **Spike finding F2:** a site Vite rooted at the project root served server-only code as a module. The real framework already narrows this (T15), but the site adds two risks: a shared root widens `fs.allow`, and `app` is not in `DEV_UI_PRIVATE_DIRS`. So: root `resources/site`, explicit `fs.allow` (`resources/site`, the pages package's browser files, `node_modules`), `strict`, and `app`, `routes` added to the deny list.
  - **Spike finding F3:** `fs.allow` is not enough on its own. Once the SSR module runner has loaded a server module (a controller, the routes), Vite 8.3.8's dev middleware answered `/@fs/<absolute path>/<that module>` with its source (status 200) even though the folder was outside `fs.allow`. So the framework must also filter **before** Vite: a fallthrough request reaches Vite only if it is one of Vite's own endpoints or names a file inside the allowed folders; dot-files never. The spike's guard turned all 11 probed spellings (`?raw`, `?import`, `/@fs/`, `..`, `%2e%2e`, `.env`) into 404, with HMR still working. Whether F3 is a Vite bug worth reporting upstream is open *(to check against Vite's latest release before reporting)*.
- **Production:** `node strut build` runs the client build (with manifest) and the SSR build of `resources/site/server.tsx`; `node strut start` imports the SSR bundle once, reads the manifest for the hashed entry and CSS, and computes `version` from it. Assets under `/assets/` are `immutable` for a year.
- `public/` (T10) is served at the root for `GET`/`HEAD` with the static handler's rules (no traversal, fixed types), so `robots.txt`, `favicon.ico` and verification files work in every app, with or without pages. It never serves under the framework's own paths (`FRAMEWORK_PATHS`), `/api` or the admin's mount, and refuses a symlink or junction that resolves outside `public/`, except the one `storage:link` creates for `public/storage`.

### 5.8 Caching, SEO, i18n

- **Caching (enforced by `ctx.page` and the final header pass):** a page answer tied to a session or a user, or carrying any `Set-Cookie` by the time it leaves (a later middleware may add one), is `Cache-Control: private, no-store`; for page responses a handler's own `public` does not outrank that (T14 today lets it; spike test: a cookie added after an anonymous page makes it private); an anonymous one is `public, max-age=0, must-revalidate` unless the route sets `cache: { sMaxAge }`, which is refused (500 at boot when the routes load, at run time otherwise) when the response would carry a session or a user. `Vary: Cookie` keeps a shared cache from serving the guest copy to a signed-in user. Static prerendered pages get an `ETag`. Prerendering runs as a guest with **no tenant**: `ctx.scopeFor()` on a tenant-scoped model throws there, and an app that resolves tenants from the host refuses `static` routes unless the route says it is tenant-independent.
- **SEO:** the head (§5.3; `canonical`, `openGraph` URLs and `hreflang` accept only `http(s):` or relative URLs), `<html lang>`, canonical, `noindex` for private pages (default for routes behind `auth`), `jsonLd`; `pages:sitemap` writes `sitemap.xml` from routes marked `sitemap: true` (with a loader for dynamic slugs, run with the guest actor so it lists only public pages).
- **i18n:** `config/pages.ts` `locales` + `localePrefix: 'always' | 'except-default' | 'never'`; the locale comes from the path prefix, else the session, else `Accept-Language`; `hreflang` alternates in the head; strings come from the existing catalogs (RFC-0003) or `@strutvane/translations` (RFC-0039) through a token, never a package import.

### 5.9 Designs, installer, skeleton

- Each design package exports `./tokens.css` (Strata already does, T11; Crisp and Vivid need it, and Crisp's `./fonts.css` is imported beside it): custom properties only, no admin shell styles. The site's `site.css` imports it, so `node strut design:use <name>` re-themes the admin **and** the site (it already rewrites `config/ui.ts`; it also rewrites the one `@import` line in `site.css`).
- The installer's "What are you building?" question gains **"A website and an admin"**: installs `@strutvane/pages`, generates `resources/site/` with home, about, contact (a working form), the error pages and a site layout in the chosen design, and mounts the admin at `/admin`. "Admin only" and "API only" are unchanged.
- Install order never changes the result (ecosystem rule 3): `install:pages` after `install:ui` and the reverse both end with the admin at `/admin`. New `.env` keys (`PAGES_RENDER_TIMEOUT_MS`, `PAGES_MAX_CONCURRENT_RENDERS`, `AUTH_SIGN_IN_PATH`) go into `.env.example` with comments.
- Installer `enhances` (docs/17 §6): pages + ui → admin at `/admin`, a "Visit site" link in the admin header; pages + auth → `/login`, `/register`, `/forgot-password` site pages that use auth's existing endpoints, and an `/account` customer-portal starter behind `auth`.

### 5.10 Testing helpers

`@strutvane/pages/testing` adds `await app.visit('/blog/x').assertPage('blog/show').assertProp('post.title', 'X').assertNoProp('post.authorId')` (Inertia's `assertInertia`), run against the real app without a browser. Browser checks (hydration, HMR) go through the blueprint's Playwright setup.

## 6. Security model

Threats for the new surface (docs/12 style), each with its control and the spike test that proves it where one exists:

| Threat | Control | Evidence |
|---|---|---|
| XSS through props in the embedded JSON | serialiser escapes `<`, `>`, `&`, U+2028/9; JSON script is never executed | spike: hostile-title test; 5,000-case fuzz; round-trip |
| XSS through rendered text and the head | React escapes text; the head is escaped by the renderer; no `dangerouslySetInnerHTML` in generated code (lint) | spike: hostile title in body and `<title>` |
| Over-exposure (a model's private columns in props) | props must be plain JSON data; model and class instances, `toJSON`, accessors refused; projection by `pick` | spike: public-projection test; 17 props tests incl. a model instance whose hash never reaches the response |
| Reading wider than allowed / tenancy | `ctx.scopeFor(Model, ability)` = policy filter AND tenant scope; RLS beneath; `security:check` lists loaders that skip it | spike: draft hidden from guests, other tenant's post 404, other tenant's user can't widen |
| Enumeration | one 404 for missing / not visible / other tenant; record denials never 403 | spike: draft vs missing bodies equal (except URL) |
| Deny by default | an ability a policy lacks is denied for everyone | spike: `/reports` 403 for guest and user |
| CSRF on page forms, guest forms and login CSRF | browser signals refused before any session check, against the request's own origin; then the session-bound token; capped body read | spike (stand-in code): no token, wrong token, cross-site, same-site, foreign and `null` Origin, no session, forged guest post, tenant subdomain accepted, oversized body 413, HTML 419 page. Needs the framework change in §5.6 |
| Open redirect after sign-in | `next` resolved against the own origin and compared by origin; backslashes and control characters refused; re-checked where consumed | spike: 9 cases |
| Cache leaks of private pages | private/no-store for sessions, users and any `Set-Cookie`, enforced in the final pass; JSON visits and 409s always private; `Vary: Cookie`; `sMaxAge` refused for such pages | spike: caching tests, JSON/409 test, late-cookie test |
| Session fixation / cookie theft | the existing cookie (`HttpOnly`, `SameSite=Lax`, `__Host-`/`Secure` on https); session id rotated at sign-in (auth) | spike: cookie attribute tests |
| Script injection via CSP gaps | the framework's `page` CSP; every inline executable script (dev preamble, streamed late parts) carries the nonce; crawler and prerendered output has none, and `pages:build` fails if it does | spike: script inventory, nonce match, fresh nonce per response, streaming tests |
| Server-only code in the browser bundle | separate roots (`app/` vs `resources/site/`); build check that no client chunk imports `app/**` or `*.server.ts`; type-only imports allowed | spike: client bundle holds no server data or `node:crypto` code |
| Dev server exposing server files | site Vite root `resources/site`; explicit `fs.allow`; a path guard before Vite (F3) | spike: 11 spellings all 404 with the guard; without it Vite returned the routes module's source (F3) |
| Client following a hostile answer | visits accept only same-origin page objects with the marker header; 409 locations and external links never visited in-app | spike: 5 client tests |
| SSR denial of service | render timeout + `AbortSignal` (crawlers too); concurrent render cap; props size cap; capped form read; guest session TTL and creation rate limit; cancel on disconnect | spike: timeout test (never-resolving part), 413 test; render cap and rate limit design only |
| Error disclosure | shell errors → static 500 page, error to the logger only | spike: broken page test |
| Clickjacking | `frame-ancestors 'none'` stays the default | spike: CSP test |
| Host-header tenant spoofing (site per tenant subdomain) | tenant from host only through the framework's trusted-hosts list | framework `src/http/trusted-hosts.ts` (existing) |

## 7. Failure scenarios

| Scenario | Behaviour |
|---|---|
| Unknown page component | `route:list` and boot fail naming the missing file; at run time a 500 page and a log line |
| Page throws while rendering the shell | static 500 page (no React), error logged with the request id |
| Error inside a `Suspense` boundary | logged; React finishes that part on the client |
| Client disconnects mid-stream | React stream cancelled, nothing more rendered |
| Render exceeds the timeout | aborted; static 500 page if the shell was not sent, otherwise the late parts stay as fallbacks; logged |
| Props not JSON-safe / too large / reserved name | 500 naming the prop or page (dev and prod alike) |
| Asset version changed (deploy) | visit gets 409 → full page load |
| Visit answer is not a page object (proxy error page) | client does a full load of the URL, never a blank page |
| SSR bundle missing in production | `node strut start` refuses to start with "run node strut build" |
| Vite missing in dev while pages are installed | `node strut dev` says so and serves the API only (as T9 does for the admin) |
| A route under the admin's mount path | boot error naming both (one owner per path) |
| `next` points off-site | falls back to the default path |
| Session store unavailable on a form page | 503 problem page; the form is not rendered without a token |
| A form post fails CSRF (old tab, forged) | 419: the HTML "page expired" page for a navigation, problem+json otherwise |
| A form body over the cap | 413 before parsing |
| Too many renders at once | queued briefly, then 503 with `Retry-After`; the API keeps answering |
| Prerender meets a tenant-scoped query | `pages:build` fails naming the route (no tenant in a static build) |
| A visit's answer redirected off-site, or the network fails | full page load of the clicked path |

## 8. Test plan

1. **Framework (unit + HTTP):** protocol answers (HTML, JSON, 409, `Vary`, private JSON), props checks (every refused type, size cap, reserved names), session on demand and the session store token, CSRF without a session (forged guest post, tenant subdomain origins, multipart `_token`, 413), the dev path guard (every spelling in F3), cache headers and the `sMaxAge` refusal, the HTML sign-in redirect and `next` rules, admin mount path and route conflicts, `public/` serving (traversal suite reused from `static-files.ts`), `ctx.scopeFor()` on web routes against real engines (Postgres with RLS, MySQL, SQLite) including a cross-tenant property test.
2. **`@strutvane/pages`:** renderer (head escaping, script inventory, nonce, `allReady`, cancel, timeout), serialiser fuzz, client router (visits, 409, malformed answers, popstate), `useForm` (errors, flash, `X-XSRF-TOKEN`), hydration with zero recoverable errors for every generated page (jsdom), type tests (`PageProps` misuse fails to compile).
3. **Generators:** `make:page` / `install:pages` output compiles and passes its own generated test; re-running is idempotent; upgrade three-way merge keeps edits (ADR-0012).
4. **Browser (Playwright):** a fresh "website + admin" app: SSR → hydrate → click → back/forward, a form with and without JavaScript, HMR on page edit, design switch re-themes both.
5. **VAPT:** the §6 table as attack tests; a CSP report-only run over the generated app finds zero violations.
6. **Performance budget:** simple page SSR p95 ≤ 25 ms on the reference laptop; client entry ≤ 80 KB gzip; per-page chunk ≤ 5 KB gzip for generated pages; API p95 under a concurrent SSR load stays within 20% of its no-load value (spike numbers in its REPORT.md, single runs on a busy laptop: indicative only).

## 9. Phasing

| Phase | Ships | Depends on |
|---|---|---|
| **P0a: useful alone** (framework, ui) | `public/` serving; the admin mount path + ui `basePath`; the opt-in HTML sign-in redirect; CSRF for session-less requests | this RFC accepted (each is useful without pages) |
| **P0b: seams** (framework 0.7, designs) | `SessionStoreToken` + session on demand (ADR), `PageObject`/`PageHead` types, `PageRendererToken`, `ctx.page()`, `router.page()`, `ctx.notFoundPage()`, `ctx.scopeFor()` on web routes, dev SSR module-runner wiring + the dev path guard, final-pass caching rule; `tokens.css` in Crisp and Vivid | P0a |
| **P1: `@strutvane/pages` 0.1** | renderer, client router, `useForm`, head, `install:pages`, `make:page`, `route:list` columns, `pages:build` (static), testing helpers | P0b released, Q10 recorded |
| **P2: starter** | installer "A website and an admin", skeleton `resources/site/`, enhances with ui and auth (portal starter) | P1 released |
| **P3: more** | sitemap, i18n routes, partial reloads and deferred props, prefetch on hover, `client` render mode, optional `@inertiajs/react` compatibility | P2 |

## 10. Compatibility and migration

Additive. Apps without `@strutvane/pages` see two changes only: `public/` is now served (a file there could shadow nothing today, since nothing served it), and cross-site posts without a session are now refused with 419 (release notes call it out; an app that takes such posts on purpose, like a webhook, puts the route outside the web group or lists the origin in `csrf.origins`). The sign-in redirect is opt-in (`auth.signInPath`), so `auth` keeps answering 401 until an app sets it. The admin stays at `/` unless pages are installed. Docs to update on acceptance (blueprint-sync): docs/00 D14/D15 wording, docs/05 §1 (one port: API + admin + site), docs/12 §3.2/§8, docs/17 (§3 token row, §4 `pages.share` hook, §6 enhances rows), docs/18 §5, docs/20 rows "Views / Blade", "Folio", "Inertia, Livewire" (➖ → this RFC), RFC index.

## 11. Open questions (with recommended answers)

1. **Package name:** `@strutvane/pages` or `@strutvane/web`? → **`pages`**: "web" already names the route group and `routes/web.ts`.
2. **Where pages live:** `resources/site/pages` or `app/pages`? → **`resources/site/pages`**: page components are client code; keeping `app/` server-only makes the dev `fs` limit, the path guard and the bundle check simple (F2, F3).
3. **One Vite config or two?** → **One `vite.config.ts`** with the admin and the site as two inputs and an SSR environment, if Vite 8's Environment API and `builder` cover it cleanly *(to verify in P0; the API is described as release-candidate, research §12)*; otherwise a second config file the framework also resolves.
4. **Default render mode:** `ssr` or `static`? → **`ssr`**; `static` per route, because it needs build-time data and gives up per-request personalisation.
5. **Should the admin move to `/admin` by default for every new app?** → **Only when pages are installed**; API-only and admin-only apps keep today's paths (no churn for existing apps).
6. **Inertia wire compatibility:** adopt `X-Inertia` headers so `@inertiajs/react` works as-is? → **Not in 0.1.** Keep the shape (component, props, url, version, 409) with our header names; revisit in P3, since adopting theirs ties our protocol to their release cadence (v3 shipped 2026-03).
7. **Streaming data (`Suspense` + promises in props) in 0.1?** → **No.** Ship deferred props (Inertia-style: a second request) in P3; streamed promise serialisation needs its own threat review.
8. **Hono 5** (released 2026-12-08; cookies signed under v4 fail verification) → **out of scope**; the framework pins Hono 4.13.28 and moves in its own RFC. Nothing here depends on Hono 5.
9. **Partial hydration / islands (Astro-style) instead of full hydration?** → **Not now.** Full hydration keeps one React tree and one router; a page that needs zero JS can use `static` mode plus `client:none`-like opt-out later (P3).
10. **Decision #144 and D14:** is a front-end adapter add-on that ships React (like ui) allowed, and must the page client be TanStack Router? → **Yes to the first, recorded as a decision with this RFC; no to the second, recorded as an ADR**: the page client follows the server's routing (one component per URL), so a client route tree would duplicate `routes/web.ts`. TanStack Form for `useForm` stays possible.
11. **`style=""` attributes under the CSP:** allow `style-src-attr 'unsafe-inline'` on pages, or keep generated pages free of components that need it? → **Allow `style-src-attr 'unsafe-inline'` for pages only** (it does not enable `<style>` elements or script), because Radix/shadcn rely on it; revisit if Radix drops inline styles.
12. **Should the CSRF change for session-less requests also apply to apps without pages?** → **Yes** (P0a): forged guest posts and login CSRF are a gap in every app with a public form, not only in sites built with pages.

## 12. Research (read 2026-12-29; versions from the npm and Packagist registries the same day)

- **Laravel 13.49** (`routes/web.php` = session + CSRF group; `routes/api.php` stateless under `/api`): https://laravel.com/docs/13.x/routing. CSRF checks `Sec-Fetch-Site` first, then the session token: https://laravel.com/docs/13.x/csrf. **Inertia v3** (`@inertiajs/react` 3.12.0, 2026-12-17; v3.0 2026-03): React 19, ESM only, `@inertiajs/vite` runs SSR in Vite dev, production SSR is a separate Node server with client-side fallback: https://laravel.com/inertia/docs/v3/advanced/server-side-rendering. The protocol (page object, `X-Inertia`, 409 + `X-Inertia-Location`, partial reloads, deferred props): https://laravel.com/inertia/docs/v3/core-concepts/the-protocol. Livewire 4 (2026-01): https://laravel-news.com/everything-new-in-livewire-4 (secondary source). **Folio** 1.4 file-based pages: https://laravel.com/docs/13.x/folio. Starter kits (React 19 + Inertia 3 + Tailwind 4 + shadcn, optional SSR): https://laravel.com/docs/13.x/starter-kits.
- **AdonisJS 7** with `@adonisjs/inertia` 5: Edge root view, SSR per page (`ssr.pages`), Vite via `@adonisjs/vite`: https://docs.adonisjs.com/guides/views-and-templates/inertia.
- **RedwoodJS** (`@redwoodjs/core` 8.9.0, last release 2025-10-21) and RedwoodSDK (Cloudflare-first RSC): https://rwsdk.com/blog/redwoodjs-to-redwoodsdk. Reports of maintenance mode *(unverified)*. Not a fit.
- **React Router 8** framework mode (`react-router` 8.5.5): loaders/actions, SSR / prerender / SPA; `createRequestHandler` returns a fetch handler: https://reactrouter.com/start/modes, https://reactrouter.com/how-to/pre-rendering, https://reactrouter.com/api/other-api/adapter. `react-router-hono-server` 4.2.0 supports Hono ^4.13: https://github.com/rphlmr/react-router-hono-server.
- **Next.js 16.5**: App Router, RSC, Cache Components; a custom server is for when "the integrated router … can't meet your app requirements": https://nextjs.org/docs/app/guides/custom-server.
- **Astro 7.5** islands, `@astrojs/node` middleware mode, `astro/hono`: https://docs.astro.build/en/concepts/islands/, https://docs.astro.build/en/guides/integrations-guide/node/, https://docs.astro.build/en/reference/modules/astro-hono/.
- **Hono** 5.0.6 (v5 2026-12-08; `latest-4` 4.13.28): https://github.com/honojs/hono/releases/tag/v5.0.0. `hono/jsx` streaming and `jsxRenderer`: https://hono.dev/docs/guides/jsx. HonoX 0.1.64 "alpha stage": https://github.com/honojs/honox.
- **React 19.3** server APIs (`renderToReadableStream` with `nonce`, `bootstrapModules`, `allReady`; `prerender`): https://react.dev/reference/react-dom/server/renderToReadableStream.
- **Vite 8.4** SSR (middleware mode, SSR manifest): https://vite.dev/guide/ssr; Environment API (`environments.ssr.runner.import`, "release candidate phase"): https://vite.dev/guide/api-environment-frameworks. The spike ran on Vite 8.3.8, the version the skeleton pins.
- **TanStack Start** 1.170 ("stable"), server entry as a fetch contract: https://tanstack.com/start/latest/docs/framework/react/overview; TanStack Router SSR without Start: https://tanstack.com/router/latest/docs/framework/react/guide/ssr.
- **OWASP** CSRF (Fetch Metadata first, origin fallback mandatory, SameSite not a defence on its own): https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html; CSP with nonces (`'strict-dynamic'`; nonces need non-static HTML): https://cheatsheetseries.owasp.org/cheatsheets/Content_Security_Policy_Cheat_Sheet.html; context-correct encoding: https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html. Hono's `csrf()` checks only form-like content types: https://hono.dev/docs/middleware/builtin/csrf.

## 13. Changes after review (2026-12-29)

- T7 corrected: `scopeFor` is already public on the route context and `ctx.scope` already means the tenant-only scope; the RFC now uses `ctx.scopeFor()`/`ctx.repository()`.
- T13–T15 added; §5.6 rewritten: sessions and CSRF for guests need framework changes (session store token, refusals before the session check, the request's own origin, multipart `_token`, capped read, HTML 419 page); the spike's CSRF code is marked a stand-in.
- Sign-in redirect is opt-in (`auth.signInPath`, unset by default) and only for navigations.
- Decision #144 and D14 discussed (§5.1, Q10); `pages:list` folded into `route:list`.
- Caching: JSON visits and 409s always private; the final pass makes any cookie-carrying page private.
- Streaming adds nonce'd inline scripts (wording fixed, tested); crawler/prerender output has none; production React in the SSR bundle; the framework's CSP preset; `style-src-attr` (Q11).
- Client visits accept only same-origin page objects with the marker header.
- Props checks widened (toJSON, accessors, `Date`, cycles, prototype keys) and tested; `auth.user.id` dropped from default shared props.
- Dev: F2 reworded against what the framework already does; new finding F3 (Vite serves a loaded server module despite `fs.allow`) and the path guard.
- Record denials are 404, not 403; prerender has no tenant; `public/` exclusions and symlink rule; render concurrency cap; phasing split into P0a (useful alone) and P0b.
