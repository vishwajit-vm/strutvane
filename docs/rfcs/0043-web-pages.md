# RFC-0043: Web pages, public routes and pages beside the admin

- **Status:** Draft
- **Created:** 2026-12-29
- **Affects:** `@strutvane/framework` (small seams: `ctx.page()`, a page-renderer token, an HTML sign-in redirect, the admin's mount path, `public/` files, the dev SSR module runner), a new add-on **`@strutvane/pages`** (the React side: renderer, client router, forms, head, generators), `@strutvane/ui` (a base path), the design packages (a tokens-only stylesheet), skeleton and create-strutvane (a "website + admin" starter). No change to `contracts` beyond two types.
- **Evidence:** [spike 22](../../spikes/22-web-pages/) (60 tests; report in its `REPORT.md`).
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
    const post = await ctx.scope(Post, 'view').where('slug', ctx.param('slug')).first()
    if (post === undefined) return ctx.notFoundPage()        // same answer for a draft and a missing post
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
- **Data:** loaders read through the same deny-by-default policies, the same tenant scope and the same session/CSRF rules as the CRUD API. A page receives only the props its loader picked.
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
| T7 | The actor and tenant are resolved for every request by the `http.onRequest` hook before the route runs, web routes included. `authorize()` is deny-by-default. The policy row filter the CRUD routes use (`scopeFor`) is internal. | `src/foundation/application.ts:1670-1690`, `src/auth/gate.ts:262-274`, `src/http/policy-filter.ts:1-14`, `src/http/resource-routes.ts:447` |
| T8 | The `auth` middleware answers a guest with `401` + `WWW-Authenticate: Bearer`, also for a browser navigation; there is no "send me to the sign-in page". | `src/http/app/guards.ts:47-51` |
| T9 | The framework never depends on Vite or React: it resolves the **project's** Vite at run time. | `src/runtime/dev-ui.ts:1-17` |
| T10 | The skeleton ships `public/robots.txt`, but nothing appears to serve the project's `public/` folder (Vite's root is `resources/ui`, so its `publicDir` is `resources/ui/public`; the static handler serves only `dist/web`). *(Read from the code, not run.)* | skeleton `template/public/robots.txt`, `template/vite.config.ts:7-14`; framework `src/runtime/server.ts:202` |
| T11 | Design packages: Strata exports `./tokens.css`; Crisp exports only its full `./crisp.css` (tokens and admin styles together). | `design-strata/package.json` exports (0.5.0), `design-crisp/package.json` exports (0.5.0) |
| T12 | The admin's router is the ui package's own (`src/react/router.tsx`), not TanStack Router. | ui `src/react/StrutvaneApp.tsx:106` |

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
| `ctx.page()`, `router.page()`, `ctx.notFoundPage()`, the protocol (headers, 409, `Vary`), props checks, session-on-demand, the HTML sign-in redirect, admin mount path, `public/` files, `ctx.scope()` | `@strutvane/framework` | they are HTTP and authorization, and need no React |
| `PageObject`, `PageHead` types | `@strutvane/framework/contracts` | the framework and the add-on compile against one definition (integration map mechanism 1) |
| `PageRenderer` (render a page object to an HTML stream) | contract in framework, **implementation** in `@strutvane/pages`, provided through `PageRendererToken` (mechanism 2) | React lives in the add-on |
| Client router (`PageApp`, `Link`, `useRouter`, `useForm`), `boot()`, `<Head>`, `make:page`, `pages:build` (prerender), `pages:list` | `@strutvane/pages` | React, Vite, generators |
| Site layout, pages, client entry, SSR entry | the **app** (`resources/site/`), generated and owned | L0–L3 ownership (D6) |
| Tokens-only stylesheet | each design package (`./tokens.css`) | the look belongs to designs (RFC-0028) |

`@strutvane/pages` depends on the **published** framework as peer + dev, and on `react`/`react-dom` as peers. It never imports `@strutvane/ui` or a design package: the app's `site.css` imports the design's `tokens.css`, which is the app's choice, not a package link.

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
| `pages:list` | route → page component → render mode → policy, like `route:list` |
| `pages:build` | prerenders `static` routes into `dist/site/static/` (also run by `node strut build`) |

Pages are found by folder (`import.meta.glob`), so there is no registry to keep in sync (D7). **Spike finding F1:** the eager (server) and lazy (browser) registries must be two modules; one module holding both globs put every page into the browser's entry chunk (2 chunks instead of 10).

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
| `GET` visit with a different version | `409`, empty body, `X-Strut-Location: <url>`: the client does a full load (a deploy happened) |
| A redirect from a loader or an action | `302`/`303` as usual; `fetch` follows it and the final `GET` answers with the page object |
| Every page answer | `Vary: X-Strut-Page, Cookie` |

The component name must match `^[a-z0-9-]+(\/[a-z0-9-]+)*$` (never a path or URL); an unknown name is a boot-time error in `pages:list` and a 500 at run time.

### 5.4 Server rendering

- **In-process**, through `PageRendererToken`. Unlike Inertia on Laravel (a separate Node SSR server, with client-side fallback when it is down), our server *is* Node: no second process, no port, no fallback mode to test.
- React 19 `renderToReadableStream`; the `<head>` is flushed first, the body streams; a request whose `User-Agent` looks like a crawler, and every prerender, waits for `allReady`. Client disconnect cancels the React stream (spike: `cancel()` forwards to the reader).
- **No inline executable script in production.** The page object is a JSON script (never executed, so the CSP needs no nonce or hash for it), and the entry is an external module from `'self'`. Only `node strut dev` adds one inline module (Vite's React Refresh preamble), carrying `ctx.nonce`. Proven by spike tests "no inline executable script" and "dev preamble carries the nonce".
- The head is plain strings escaped by the renderer; `jsonLd` goes into `<script type="application/ld+json">` through the same serialiser (also non-executing).
- Render modes per route: `ssr` (default), `static` (prerendered at build, served as a file, SSR fallback when the file is missing), `client` (send the shell + page object, `createRoot` instead of `hydrateRoot`; for heavy portal screens). `client` is not proven by the spike.
- A render timeout (default 10 s, `config/pages.ts`) aborts through `AbortSignal`; the answer is the static 500 page.

### 5.5 Loaders, data and authorization

A loader is an ordinary web-route controller method; nothing about it is special to pages:

- `ctx.page(component, props, head, options?)` → `Response`.
- `ctx.scope(Model, ability)`: **new public API** wrapping the internal `scopeFor` (T7): the policy's row filter for `ability`, ANDed with the tenant scope, so a loader can never read wider than the CRUD API would. A loader that queries without it still has RLS under it (ADR-0007), but `security:check` lists such routes.
- **Props are checked** before anything is sent, failing closed in every environment:
  - JSON-safe only (plain objects, arrays, strings, finite numbers, booleans, `null`; `Date` becomes an ISO string). A framework model instance, a class instance, a function, a `bigint` or a cycle is a 500 with a message that names the prop and says "pick the fields you want to show" (no accidental `password_hash`).
  - Size cap (default 512 KB serialised) → 500 naming the page.
  - Reserved names (`auth`, `errors`, `flash`, `csrfToken`) are refused (spike test "reserved prop").
- **Shared props**, added by the framework: `auth.user` (`{ id, name }` from the actor; more through a `pages.share` hook), `flash`, `errors`. Packages extend them only through the hook (mechanism 3).
- **No enumeration:** `ctx.notFoundPage()` renders the 404 page; loaders use it for "missing", "other tenant's" and "not allowed to view" alike, so a guest can't tell a draft from a missing post (spike tests). `authorize()` failures on pages render the 403 page (`errors/forbidden`), never a stack trace.

### 5.6 Sessions, CSRF, sign-in

- Pages use the framework's existing session cookie (`HttpOnly`, `SameSite=Lax`, `Secure` + `__Host-` on https) and the existing CSRF check (docs/18 §5.2: a session-bound token always required; `Sec-Fetch-Site: cross-site|same-site`, a foreign or `null` `Origin` always refused). No new mechanism.
- **Session on demand:** a page starts a session only when it needs one (a form, a signed-in page, `options.session: true`). Anonymous marketing and blog pages set no cookie and can be cached (spike test "anonymous pages set no cookie and are cacheable"). *(Whether the framework's web group starts a session eagerly today is not verified; if it does, this needs a change.)*
- Forms work **without JavaScript**: the page renders a hidden `_token` (only when it has a session) and posts normally; once hydrated, `useForm()` posts as a visit with `X-XSRF-TOKEN` from the existing `XSRF-TOKEN` cookie. An action answers with `303` back; validation problems (RFC-0003 `issues`) are flashed as `errors` keyed by field path, messages from the catalogs.
- **Sign-in redirect (framework change, T8):** on a web-group route, `auth` answers a guest navigation or page visit with `302` to `config('pages.signInPath')` (default `/login`, which `@strutvane/auth`'s kits or the app provide) with `?next=` set to a **same-site path only** (`//host`, `/\host`, schemes and control characters fall back to the default; spike tests). API routes keep `401`.

### 5.7 Serving on one port

Order for a request: framework paths → `/api` → app routes (pages are routes, so they win) → admin under its mount path → `public/` files → the site's built assets → the 404 page (HTML navigation or page visit) or a problem+json 404 (anything else; an unknown `/api` path is always problem+json, spike test).

- **Admin mount path:** `config/ui.ts` gains `path` (default `/` without pages, `/admin` with pages, like Filament). `ui-paths.ts` (T4) excludes the mount's complement instead of serving every unmatched `GET`. `@strutvane/ui` needs a `basePath` prop (ui change; whether its router supports a base today is *(unverified)*).
- **Dev:** `node strut dev` already resolves the project's Vite (T9). With pages installed it also loads `resources/site/server.tsx` through Vite's SSR module runner on each request (Vite 8: `server.environments.ssr.runner.import`; `ssrLoadModule` is the older API), so an edited page shows on the next request without a restart (spike: 33–47 ms from file write to new HTML). Vite answers its own paths (`/@vite/client`, `/@react-refresh`, the site's modules) through the existing fallthrough header.
  - **Spike finding F2 (security):** with Vite's root at the project root, the dev server served `app/routes.ts` (server-only code) as a module (status 200). The site's Vite root must be `resources/site`, and the dev `fs.allow`/`deny` list (T4's `devUiServerOptions`) must cover it, so `app/`, `config/`, `database/` and `.env*` are never reachable in dev.
- **Production:** `node strut build` runs the client build (with manifest) and the SSR build of `resources/site/server.tsx`; `node strut start` imports the SSR bundle once, reads the manifest for the hashed entry and CSS, and computes `version` from it. Assets under `/assets/` are `immutable` for a year.
- `public/` (T10) is served at the root for `GET`/`HEAD` with the static handler's rules (no traversal, fixed types), so `robots.txt`, `favicon.ico` and verification files work in every app, with or without pages.

### 5.8 Caching, SEO, i18n

- **Caching (enforced by `ctx.page`):** a page answer tied to a session or a user is `Cache-Control: private, no-store`; an anonymous one is `public, max-age=0, must-revalidate` unless the route sets `cache: { sMaxAge }`, which is refused (500 at boot in `pages:list`, at run time otherwise) when the response would carry a session or a user. `Vary: Cookie` keeps a shared cache from serving the guest copy to a signed-in user. Static prerendered pages get an `ETag`.
- **SEO:** the head (§5.3), `<html lang>`, canonical, `noindex` for private pages (default for routes behind `auth`), `jsonLd`; `pages:sitemap` writes `sitemap.xml` from routes marked `sitemap: true` (with a loader for dynamic slugs, run with the guest actor so it lists only public pages).
- **i18n:** `config/pages.ts` `locales` + `localePrefix: 'always' | 'except-default' | 'never'`; the locale comes from the path prefix, else the session, else `Accept-Language`; `hreflang` alternates in the head; strings come from the existing catalogs (RFC-0003) or `@strutvane/translations` (RFC-0039) through a token, never a package import.

### 5.9 Designs, installer, skeleton

- Each design package exports `./tokens.css` (Strata already does, T11; Crisp and Vivid need it): custom properties only, no admin shell styles. The site's `site.css` imports it, so `node strut design:use <name>` re-themes the admin **and** the site (it already rewrites `config/ui.ts`; it also rewrites the one `@import` line in `site.css`).
- The installer's "What are you building?" question gains **"A website and an admin"**: installs `@strutvane/pages`, generates `resources/site/` with home, about, contact (a working form), the error pages and a site layout in the chosen design, and mounts the admin at `/admin`. "Admin only" and "API only" are unchanged.
- Installer `enhances` (docs/17 §6): pages + ui → admin at `/admin`, a "Visit site" link in the admin header; pages + auth → `/login`, `/register`, `/forgot-password` site pages that use auth's existing endpoints, and an `/account` customer-portal starter behind `auth`.

### 5.10 Testing helpers

`@strutvane/pages/testing` adds `await app.visit('/blog/x').assertPage('blog/show').assertProp('post.title', 'X').assertNoProp('post.authorId')` (Inertia's `assertInertia`), run against the real app without a browser. Browser checks (hydration, HMR) go through the blueprint's Playwright setup.

## 6. Security model

Threats for the new surface (docs/12 style), each with its control and the spike test that proves it where one exists:

| Threat | Control | Evidence |
|---|---|---|
| XSS through props in the embedded JSON | serialiser escapes `<`, `>`, `&`, U+2028/9; JSON script is never executed | spike: hostile-title test; 5,000-case fuzz; round-trip |
| XSS through rendered text and the head | React escapes text; the head is escaped by the renderer; no `dangerouslySetInnerHTML` in generated code (lint) | spike: hostile title in body and `<title>` |
| Over-exposure (a model's private columns in props) | props must be JSON-safe plain data; model instances refused; projection by `pick` | spike: public-projection test (no `authorId`, no draft notes) |
| Reading wider than allowed / tenancy | `ctx.scope(Model, ability)` = policy filter AND tenant scope; RLS beneath; `security:check` lists loaders that skip it | spike: draft hidden from guests, other tenant's post 404, other tenant's user can't widen |
| Enumeration | one 404 for missing / not visible / other tenant | spike: draft vs missing bodies equal (except URL) |
| Deny by default | an ability a policy lacks is denied for everyone | spike: `/reports` 403 for guest and user |
| CSRF on page forms | existing session-bound token + browser-signal refusals | spike: 7 CSRF tests (no token, wrong token, cross-site, same-site, foreign and `null` Origin, no session) |
| Open redirect after sign-in | `next` must be a same-site path; CR/LF refused | spike: 6 cases |
| Cache leaks of private pages | private/no-store for sessions and users; `Vary: Cookie`; `sMaxAge` refused for such pages | spike: caching tests |
| Session fixation / cookie theft | the existing cookie (`HttpOnly`, `SameSite=Lax`, `__Host-`/`Secure` on https); session id rotated at sign-in (auth) | spike: cookie attribute tests |
| Script injection via CSP gaps | no inline executable script in production; dev preamble only with the nonce; prerendered pages need no nonce | spike: script inventory, nonce match, fresh nonce per response |
| Server-only code in the browser bundle | separate roots (`app/` vs `resources/site/`); build check that no client chunk imports `app/**` or `*.server.ts`; type-only imports allowed | spike: client bundle holds no server data or `node:crypto` code |
| Dev server exposing server files | site Vite root `resources/site`; dev `fs` limits | spike finding F2 (status 200 at project root) |
| SSR denial of service | render timeout + `AbortSignal`; props size cap; streaming with back-pressure; cancel on disconnect | spike: cancel wired; timeout not yet tested |
| Error disclosure | shell errors → static 500 page, error to the logger only | spike: broken page test |
| Clickjacking | `frame-ancestors 'none'` stays the default | spike: CSP test |
| Host-header tenant spoofing (site per tenant subdomain) | tenant from host only through the framework's trusted-hosts list | framework `src/http/trusted-hosts.ts` (existing) |

## 7. Failure scenarios

| Scenario | Behaviour |
|---|---|
| Unknown page component | `pages:list` and boot fail naming the missing file; at run time a 500 page and a log line |
| Page throws while rendering the shell | static 500 page (no React), error logged with the request id |
| Error inside a `Suspense` boundary | logged; React finishes that part on the client |
| Client disconnects mid-stream | React stream cancelled, nothing more rendered |
| Render exceeds the timeout | aborted, static 500 page |
| Props not JSON-safe / too large / reserved name | 500 naming the prop or page (dev and prod alike) |
| Asset version changed (deploy) | visit gets 409 → full page load |
| Visit answer is not a page object (proxy error page) | client does a full load of the URL, never a blank page |
| SSR bundle missing in production | `node strut start` refuses to start with "run node strut build" |
| Vite missing in dev while pages are installed | `node strut dev` says so and serves the API only (as T9 does for the admin) |
| A route under the admin's mount path | boot error naming both (one owner per path) |
| `next` points off-site | falls back to the default path |
| Session store unavailable on a form page | 503 problem page; the form is not rendered without a token |

## 8. Test plan

1. **Framework (unit + HTTP):** protocol answers (HTML, JSON, 409, `Vary`), props checks (every refused type, size cap, reserved names), session on demand, cache headers and the `sMaxAge` refusal, the HTML sign-in redirect and `next` rules, admin mount path and route conflicts, `public/` serving (traversal suite reused from `static-files.ts`), `ctx.scope()` against real engines (Postgres with RLS, MySQL, SQLite) including a cross-tenant property test.
2. **`@strutvane/pages`:** renderer (head escaping, script inventory, nonce, `allReady`, cancel, timeout), serialiser fuzz, client router (visits, 409, malformed answers, popstate), `useForm` (errors, flash, `X-XSRF-TOKEN`), hydration with zero recoverable errors for every generated page (jsdom), type tests (`PageProps` misuse fails to compile).
3. **Generators:** `make:page` / `install:pages` output compiles and passes its own generated test; re-running is idempotent; upgrade three-way merge keeps edits (ADR-0012).
4. **Browser (Playwright):** a fresh "website + admin" app: SSR → hydrate → click → back/forward, a form with and without JavaScript, HMR on page edit, design switch re-themes both.
5. **VAPT:** the §6 table as attack tests; a CSP report-only run over the generated app finds zero violations.
6. **Performance budget:** simple page SSR p95 ≤ 25 ms on the reference laptop; client entry ≤ 80 KB gzip; per-page chunk ≤ 5 KB gzip for generated pages (spike: p95 7–11 ms, entry 70 KB gzip, pages < 0.5 KB gzip).

## 9. Phasing

| Phase | Ships | Depends on |
|---|---|---|
| **P0: seams** (framework 0.7, ui 0.6, designs) | `PageObject`/`PageHead` types, `PageRendererToken`, `ctx.page()`, `router.page()`, `ctx.notFoundPage()`, `ctx.scope()`, HTML sign-in redirect, admin mount path, `public/` serving, dev SSR module-runner wiring; ui `basePath`; `tokens.css` in Crisp and Vivid | this RFC accepted |
| **P1: `@strutvane/pages` 0.1** | renderer, client router, `useForm`, head, `install:pages`, `make:page`, `pages:list`, `pages:build` (static), testing helpers | P0 released |
| **P2: starter** | installer "A website and an admin", skeleton `resources/site/`, enhances with ui and auth (portal starter) | P1 released |
| **P3: more** | sitemap, i18n routes, partial reloads and deferred props, prefetch on hover, `client` render mode, optional `@inertiajs/react` compatibility | P2 |

## 10. Compatibility and migration

Additive. Apps without `@strutvane/pages` see two changes only: `public/` is now served (a file there could shadow nothing today, since nothing served it), and `auth` on a web route redirects browser navigations instead of answering 401 (API routes unchanged; release notes call it out). The admin stays at `/` unless pages are installed. Docs to update on acceptance (blueprint-sync): docs/00 D14/D15 wording, docs/05 §1 (one port: API + admin + site), docs/12 §3.2/§8, docs/17 (§3 token row, §4 `pages.share` hook, §6 enhances rows), docs/18 §5, docs/20 rows "Views / Blade", "Folio", "Inertia, Livewire" (➖ → this RFC), RFC index.

## 11. Open questions (with recommended answers)

1. **Package name:** `@strutvane/pages` or `@strutvane/web`? → **`pages`**: "web" already names the route group and `routes/web.ts`.
2. **Where pages live:** `resources/site/pages` or `app/pages`? → **`resources/site/pages`**: page components are client code; keeping `app/` server-only makes the dev `fs` limit and the bundle check simple (F2).
3. **One Vite config or two?** → **One `vite.config.ts`** with the admin and the site as two inputs and an SSR environment, if Vite 8's Environment API and `builder` cover it cleanly *(to verify in P0; the API is described as release-candidate, research §12)*; otherwise a second config file the framework also resolves.
4. **Default render mode:** `ssr` or `static`? → **`ssr`**; `static` per route, because it needs build-time data and gives up per-request personalisation.
5. **Should the admin move to `/admin` by default for every new app?** → **Only when pages are installed**; API-only and admin-only apps keep today's paths (no churn for existing apps).
6. **Inertia wire compatibility:** adopt `X-Inertia` headers so `@inertiajs/react` works as-is? → **Not in 0.1.** Keep the shape (component, props, url, version, 409) with our header names; revisit in P3, since adopting theirs ties our protocol to their release cadence (v3 shipped 2026-03).
7. **Streaming data (`Suspense` + promises in props) in 0.1?** → **No.** Ship deferred props (Inertia-style: a second request) in P3; streamed promise serialisation needs its own threat review.
8. **Hono 5** (released 2026-12-08; cookies signed under v4 fail verification) → **out of scope**; the framework pins Hono 4.13.28 and moves in its own RFC. Nothing here depends on Hono 5.
9. **Partial hydration / islands (Astro-style) instead of full hydration?** → **Not now.** Full hydration keeps one React tree and one router; a page that needs zero JS can use `static` mode plus `client:none`-like opt-out later (P3).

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
