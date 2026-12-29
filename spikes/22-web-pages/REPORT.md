# Spike 22 report: web pages beside the admin

Date: 2026-12-29. Machine: the project's Windows 11 laptop, shared with other sessions' test gates (so every timing is noisy). Node 24, Hono 4.13.28, React 19.3.1, Vite 8.3.8, Vitest 5.1.0.

## How much each number is worth

- **Gate:** `npm test` (`tsc --noEmit` + 5 Vitest files) ran **3× in a row, 96/96 passed each time** (2026-12-30 01:05–01:07 IST, in the shared CPU-capped lane c; Vitest durations 19.3 / 20.1 / 19.8 s). Run by the spike's author, so the count is *(agent-reported)* until the coordinator re-runs it.
- **Timings** come from single runs of `test/vite.test.ts` (written to `.tmp/results.json`) on a busy machine. They are indicative, not a benchmark. Where two runs differed a lot, both are given.
- **Bundle sizes** were measured outside Vitest with `NODE_ENV=production npx vite build`, because Vitest builds with `NODE_ENV=test`, which bundles development React (the in-test `clientJsBytes` of ~440 KB is that artefact).
- **Session and CSRF** code is a stand-in for the framework behaviour RFC-0045 §5.6 proposes. Its tests show that the proposed rules work, not that the framework does this today (it does not; RFC T13).

## What works (each line has tests)

| Area | Result | Tests |
|---|---|---|
| First load | HTML streamed by React 19 `renderToReadableStream`; the page object in a non-executing `<script type="application/json">`; head (title, description, canonical, robots, Open Graph, JSON-LD) escaped | `protocol.test.ts` |
| Serialiser | escapes `<`, `>`, `&`, U+2028/9; 5,000-case fuzz round-trips and never closes the script | `protocol.test.ts` |
| In-app visits | JSON page object with `X-Strut-Page: true`; `Vary: X-Strut-Page, Cookie`; 409 + `X-Strut-Location` on a stale version; JSON and 409 always `private, no-store` | `protocol.test.ts`, `security.test.ts` |
| Hydration | zero recoverable hydration errors on 6 pages (jsdom); an island (counter) is interactive; a link click visits in-app; 409 does a full load; a malformed page object fails loudly | `hydrate.test.tsx` |
| Client safety | a visit accepts only a same-origin page object with the marker header; an off-site redirect, a JSON answer without the header, a 409 pointing off-site and a network failure all become a full load of the clicked path; external links are plain links | `hydrate.test.tsx` |
| Streaming | a late `Suspense` part streams after the shell; every inline script React adds for it carries the nonce; a crawler gets the full tree with no inline script; a part that never resolves is given up at the render timeout (crawler included) | `protocol.test.ts` |
| Authorization | deny by default (`/reports` 403 for everyone); drafts, missing posts and another tenant's posts are the same 404; a user of another tenant cannot widen a tenant site; pages get only the public projection | `security.test.ts` |
| Props | plain JSON data only: model/class instances, `Date`, `Map`, `toJSON`, accessors, functions, `bigint`, symbols, `undefined`, `NaN`/`Infinity`, cycles, `__proto__`/`constructor` keys and props over 512 KB are refused naming the prop path; a page answering with a model instance is a 500 and its hash never reaches the response | `props.test.ts` |
| CSRF (stand-in) | token + session required; cross-site and same-site `Sec-Fetch-Site`, foreign and `null` `Origin` refused **before** the session check, so a forged guest post is refused; a tenant subdomain's own origin is accepted; `X-XSRF-TOKEN` works; a no-JS failure gets the HTML "page expired" page (419); a form body over 64 KB is 413 before parsing | `security.test.ts` |
| Sign-in | a guest on `/account` is redirected to `/login?next=` with a same-origin path; `safeNext` refuses `//host`, `/\host`, schemes, control characters and backslashes | `security.test.ts` |
| Caching | anonymous pages set no cookie and are `public, max-age=0, must-revalidate`; a form page starts an `HttpOnly; SameSite=Lax` session (`__Host-` + `Secure` on https) and is private; a cookie a handler adds after an anonymous page makes the response private (final pass) | `security.test.ts` |
| Errors | a page that throws is a generic 500 (logged); a reserved prop name is a 500; an unknown `/api` path is problem+json, never HTML | `security.test.ts` |
| Dev on one port | Vite in middleware mode on the app's port; pages rendered through Vite 8's SSR module runner (`environments.ssr.runner.import`); the dev preamble carries the nonce; an edited page shows on the next request with no restart | `vite.test.ts` |
| Dev path guard | 11 spellings of server-only files (`/server/routes.ts`, `/../`, `%2e%2e`, `/@fs/<abs>/…` with `?raw` and `?import`, `src/server/session.ts`, `package.json`, `.env`, `vite.config.ts?raw`) all 404, HMR still works | `vite.test.ts` |
| Production | client build with manifest + SSR build; hashed assets `immutable`; traversal 404; one chunk per page; prerendering 2 pages gives files with no inline executable script | `vite.test.ts` |

## Timings (single runs, busy laptop)

| Measure | Value |
|---|---|
| Dev: Vite middleware + SSR runner ready | 0.7–5.3 s |
| Dev: first SSR render of a page | ~100–200 ms |
| Dev: file write → new HTML (no restart) | 33–80 ms |
| Dev: warm SSR, 50 requests | p50 8.6–13.3 ms, p95 14–25 ms |
| Build: client / SSR | 0.66–3.7 s / 0.11–0.32 s |
| Production SSR (blog list), 300 requests | p50 4.7–9.9 ms, p95 7.3–16.2 ms, 98–204 req/s on one process |
| Prerender | 4.6–51 ms per page |

## Bundle (production build, measured outside Vitest)

| | Bytes | Gzip |
|---|---|---|
| Client entry (React, React DOM, the router, boot) | 225,217 | 69,929 |
| Largest page chunk (contact form) | 855 | 469 |
| Smallest page chunk | 110 | 109 |
| All JS (12 files) | 228,911 | 72,538 |

## Findings

- **F1: two registries.** One module holding both the eager (server) and the lazy (browser) `import.meta.glob` put every page into the browser's entry chunk (2 chunks). Splitting them into `pages.server.ts` and `pages.client.ts` gave one chunk per page.
- **F2: Vite root.** With the site's Vite rooted at the project, the dev server served the routes module (server-only code) as JavaScript (status 200). The site's root must be its own folder (`resources/site`), with an explicit `fs.allow`.
- **F3: `fs.allow` is not enough.** With the root fixed and `fs.allow` limited to the site, the page kit's client half and `node_modules`, Vite 8.3.8 still answered `/@fs/<absolute path>/server/routes.ts` with the module's source (status 200), once the SSR module runner had loaded that module. Recorded on every run as `f3ViteAloneStatus` / `f3ViteAloneLeaksSource` in `.tmp/results.json`. The fix is a guard in front of Vite (`src/server/dev-guard.ts`): only Vite's own endpoints and files inside the allowed folders get through; dot-files never. Whether this is a Vite bug worth reporting is not checked against Vite's latest release yet.
- **F4: tee cancel.** Reading a capped copy of the request body (`request.clone()`) and awaiting `reader.cancel()` on the copy hung the request: a tee branch's cancel only settles when the other branch is cancelled too. The fix is to not await it.
- **F5: HMR on Windows.** In one full run of four, a page edited ~ms after it was created was not picked up (the two watcher events merged). The test now waits 300 ms between creating and editing; real edits are seconds apart.
- **Hono typing:** `c.json(body, 419)` does not type-check (419 is not in Hono's status union), so the spike returns a plain `Response`.

## What the framework needs (RFC-0045 §5, §9)

1. `ctx.page()`, `ctx.notFoundPage()`, `router.page()` and the protocol (headers, 409, `Vary`, private JSON), with the props checks.
2. `PageRendererToken` (implemented by `@strutvane/pages`), so the framework never imports React.
3. `ctx.scopeFor()` / `ctx.repository()` on every web route (they exist on the CRUD route context today).
4. A session store token with session on demand, and CSRF for session-less requests (browser signals before the session check, against the request's own origin; multipart `_token` from a capped read; an HTML 419 page).
5. An opt-in HTML sign-in redirect (`auth.signInPath`).
6. The admin mount path, `public/` serving, and the final caching pass that makes any cookie-carrying page private.
7. `node strut dev`: the SSR module runner for the site, `appType: 'custom'`, and the dev path guard (F3).

## Not covered

- The `client` render mode, i18n routes, sitemap, deferred props, partial reloads.
- A real browser (Playwright); hydration was checked in jsdom only.
- The framework's real session, CSRF, trusted-hosts and secure-headers code (the spike models them).
- Render concurrency cap and guest-session rate limits (design only).
- Load beside the API (the "API p95 under SSR load" budget in RFC §8).
