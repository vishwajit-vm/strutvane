# Spike 22: web pages beside the admin

**Question:** can a Strutvane app serve public, server-rendered React pages (a marketing site, a blog, a customer portal) on the same port as the API and the admin, through the same policies, tenancy, session and CSRF rules, with fast dev reloads, without the framework importing React? (Hub [RFC-0045](../../docs/rfcs/0045-web-pages.md).)

**Answer:** **yes**, with an Inertia-shaped page protocol and in-process React 19 streaming SSR inside a Hono app. A page is just a web route: its loader picks props, `kit.page()` answers HTML on the first load and JSON on in-app visits, and the client router swaps components. Three findings change the design: the page registries must be two modules (F1), a site Vite rooted at the project serves server code (F2), and Vite's `fs.allow` does not stop it from serving a server module the SSR runner already loaded, so the framework needs its own path guard in front of Vite (F3).

**Evidence:** see [REPORT.md](REPORT.md) (tests, timings, bundle sizes and what each number is worth).

**Decision:** RFC-0045 (draft) recommends this design (Option B) and lists the framework seams it needs.

```bash
npm ci
npm test        # tsc --noEmit + vitest (protocol, security, props, hydration, Vite dev + production build)
```

Node 24+, TypeScript strict, ESM. Runtime dependencies: `hono` 4.13.28, `react`/`react-dom` 19.3.1 (the versions framework 0.5.9 and the skeleton pin); dev: `vite` 8.3.8, `@vitejs/plugin-react`, `vitest`, `jsdom`.

## Layout

| Path | What | In a real app |
|---|---|---|
| `src/shared/` | the page object type, headers, the JSON-in-HTML serialiser | `@strutvane/framework/contracts` + `@strutvane/pages` |
| `src/server/web.ts` | the one-port Hono app: request state, CSRF, `kit.page()`, admin, API, 404/403/500 | `@strutvane/framework` (`ctx.page()` etc.) |
| `src/server/render.tsx` | React 19 `renderToReadableStream` document renderer with timeout | `@strutvane/pages` (`PageRendererToken`) |
| `src/server/props.ts` | props checks (plain JSON data only, size cap) | `@strutvane/framework` |
| `src/server/session.ts` | **stand-in** session store, CSRF and `safeNext` | framework session store token + CSRF (RFC §5.6) |
| `src/server/dev-guard.ts` | which requests may reach Vite in dev (F3) | `node strut dev` |
| `src/server/node-adapter.ts`, `static.ts` | Node `http` bridge with Vite fallthrough; `/assets/*` | the framework's server |
| `src/client/` | `PageApp`, `Link`, `useRouter`, `boot()` | `@strutvane/pages` |
| `app/` | the site: layout, pages, client entry, design tokens stand-in | `resources/site/` (generated, owned) |
| `server/` | the app's routes (loaders) and SSR entry: server-only, outside the Vite root | `routes/web.ts`, `app/http/controllers/` |
| `test/` | the evidence | — |

Spike code is never imported by real packages (spikes/README.md).
