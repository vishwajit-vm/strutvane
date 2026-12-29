/**
 * The spike's "framework" part: one Hono app that serves, on one port,
 *
 * - **web pages** (`kit.page()`): server-rendered React on the first load, the page object as JSON
 *   on in-app visits, 409 when the client's asset version is stale (RFC-0043 §5.3);
 * - **the admin SPA** under its own path (`/admin`), from its built `index.html`;
 * - **the API** under `/api` (problem+json, never HTML).
 *
 * Every request gets a fresh CSP nonce, the session (if any), the actor and the tenant before a
 * page loader runs, exactly like the framework's kernel and `http.onRequest` hook. The app's own
 * routes live in `app/routes.ts`; this file is what the RFC proposes the framework provides.
 *
 * @module
 */
import { randomBytes } from 'node:crypto'
import { type Context, Hono } from 'hono'
import { getCookie } from 'hono/cookie'
import type { LayoutComponent, PageResolver } from '../client/router.tsx'
import {
  LOCATION_HEADER,
  PAGE_HEADER,
  type PageHead,
  type PageObject,
  VERSION_HEADER,
} from '../shared/protocol.ts'
import { type Actor, Forbidden } from './data.ts'
import { type PageAssets, renderDocument } from './render.tsx'
import {
  checkCsrf,
  SESSION_COOKIE,
  type Session,
  type SessionStore,
  safeNext,
  sessionCookie,
} from './session.ts'

/** Per-request values, set before any route runs. */
export interface WebEnv {
  Variables: {
    nonce: string
    session: Session | undefined
    actor: Actor | null
    tenant: string
    /** Set when this request created the session (so the response sends the cookie). */
    newSession: Session | undefined
  }
}

/** The context type routes receive. */
export type WebContext = Context<WebEnv>

/** Options of a single `page()` answer. */
export interface PageOptions {
  /** HTTP status (404 and 403 pages render through the same path). Default 200. */
  readonly status?: number
  /** Start a session if there is none (pages with forms, sign-in). Default `false`. */
  readonly session?: boolean
}

/** What routes get to answer with pages. */
export interface WebKit {
  /** Answer with a page: HTML on the first load, JSON on an in-app visit. */
  page(
    c: WebContext,
    component: string,
    props: Readonly<Record<string, unknown>>,
    head: PageHead,
    options?: PageOptions,
  ): Promise<Response>
  /** The signed-in actor, or a redirect to `/login?next=…` for a guest. */
  requireUser(c: WebContext): Actor | Response
  /** Redirect after a POST (303, so the browser follows with GET). */
  redirect(c: WebContext, to: string, flash?: Readonly<Record<string, unknown>>): Response
  readonly sessions: SessionStore
}

/** Options of {@link createWebApp}. */
export interface WebAppOptions {
  readonly resolve: PageResolver
  readonly layout: LayoutComponent
  readonly assets: PageAssets
  /** The client build's version (hash of its manifest; `dev` in development). */
  readonly version: string
  readonly sessions: SessionStore
  /** `APP_URL`'s origin, for the CSRF `Origin` check. */
  readonly appOrigin: string
  /** The built admin SPA's `index.html` (served for `GET /admin` and below). */
  readonly adminIndexHtml: string
  /** Tenant from the request's host (`acme.localhost` → `acme`); the spike's tenancy resolver. */
  readonly tenantFor: (host: string) => string
  readonly routes: (app: Hono<WebEnv>, kit: WebKit) => void
  readonly api: (app: Hono<WebEnv>) => void
  /** Where errors go (the framework logger). */
  readonly onError: (error: unknown) => void
  /** `node strut dev`: allow Vite's HMR websocket in `connect-src`. */
  readonly dev?: boolean
}

/** User agents that get the fully rendered page instead of a stream. */
const BOT = /bot|crawl|spider|slurp|facebookexternalhit|embedly|preview/i

/** Prop names the kit owns; a page passing one of them is a programming error. */
const SHARED_KEYS: ReadonlySet<string> = new Set(['auth', 'csrfToken', 'flash'])

/** The CSP for pages: nonce-based scripts and styles, nothing inline without it. */
export function pageCsp(nonce: string, dev: boolean): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}'`,
    `style-src 'self' 'nonce-${nonce}'`,
    "img-src 'self' data:",
    `connect-src 'self'${dev ? ' ws: wss:' : ''}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ')
}

/** The admin SPA's static CSP (it has no inline script). */
export const ADMIN_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"

const ERROR_PAGE =
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Server error</title></head>' +
  '<body><h1>Something went wrong</h1><p>Please try again later.</p></body></html>'

/** Build the one-port app. */
export function createWebApp(options: WebAppOptions): Hono<WebEnv> {
  const app = new Hono<WebEnv>()
  const dev = options.dev === true

  // 1. Request state: nonce, session, actor, tenant (the kernel + `http.onRequest`).
  app.use('*', async (c, next) => {
    const nonce = randomBytes(16).toString('base64')
    c.set('nonce', nonce)
    const session = options.sessions.find(getCookie(c, SESSION_COOKIE))
    c.set('session', session)
    c.set('newSession', undefined)
    c.set('actor', session?.actor ?? null)
    c.set('tenant', options.tenantFor(new URL(c.req.url).hostname))
    await next()
    // Pages and errors get the page CSP unless the handler set its own (the admin does).
    if (!c.res.headers.has('content-security-policy'))
      c.res.headers.set('content-security-policy', pageCsp(nonce, dev))
    c.res.headers.set('x-content-type-options', 'nosniff')
    c.res.headers.set('referrer-policy', 'strict-origin-when-cross-origin')
    const created = c.get('newSession')
    if (created !== undefined)
      c.res.headers.append('set-cookie', sessionCookie(created, c.req.url.startsWith('https:')))
  })

  // 2. CSRF on every unsafe request (web and API alike; the API's bearer calls are out of scope).
  app.use('*', async (c, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)) return next()
    let token = c.req.header('x-xsrf-token')
    const type = c.req.header('content-type') ?? ''
    if (
      token === undefined &&
      (type.startsWith('application/x-www-form-urlencoded') || type.startsWith('multipart/form-data'))
    ) {
      const body = await c.req.parseBody()
      const field = body['_token']
      if (typeof field === 'string') token = field
    }
    const failure = checkCsrf(c.req.raw, c.get('session'), token, options.appOrigin)
    if (failure !== undefined)
      // 419 "Page expired", Laravel's status (not in Hono's status type, hence a plain Response).
      return new Response(
        JSON.stringify({
          type: 'about:blank',
          title: 'Page expired',
          status: 419,
          code: 'csrf_token_mismatch',
        }),
        {
          status: 419,
          headers: { 'content-type': 'application/problem+json', 'cache-control': 'no-store' },
        },
      )
    return next()
  })

  const kit: WebKit = {
    sessions: options.sessions,
    async page(c, component, props, head, pageOptions = {}) {
      for (const key of Object.keys(props))
        if (SHARED_KEYS.has(key))
          throw new Error(`Page "${component}" passes the reserved prop "${key}"; rename it.`)
      let session = c.get('session')
      if (session === undefined && pageOptions.session === true) {
        session = options.sessions.create()
        c.set('session', session)
        c.set('newSession', session)
      }
      const actor = c.get('actor')
      const flash = session?.flash
      if (session !== undefined) session.flash = undefined
      const url = new URL(c.req.url)
      const page: PageObject = {
        component,
        props: {
          ...props,
          auth: { user: actor === null ? null : { name: actor.name } },
          ...(session === undefined ? {} : { csrfToken: session.csrfToken }),
          ...(flash === undefined ? {} : { flash }),
        },
        url: url.pathname + url.search,
        version: options.version,
        head,
      }
      const status = pageOptions.status ?? 200
      // Anything tied to a session or a user is private; an anonymous page may be cached, and
      // `Vary: Cookie` keeps a shared cache from serving the guest copy to a signed-in user.
      const headers: Record<string, string> = {
        vary: `${PAGE_HEADER}, Cookie`,
        'cache-control':
          session !== undefined || actor !== null
            ? 'private, no-store'
            : 'public, max-age=0, must-revalidate',
      }
      if (c.req.header(PAGE_HEADER) === 'true') {
        if (c.req.method === 'GET' && c.req.header(VERSION_HEADER) !== options.version)
          return new Response(null, {
            status: 409,
            headers: { [LOCATION_HEADER]: page.url, vary: headers['vary'] ?? PAGE_HEADER },
          })
        return new Response(JSON.stringify(page), {
          status,
          headers: { ...headers, 'content-type': 'application/json', [PAGE_HEADER]: 'true' },
        })
      }
      const stream = await renderDocument({
        page,
        resolve: options.resolve,
        layout: options.layout,
        assets: options.assets,
        nonce: c.get('nonce'),
        waitForAll: BOT.test(c.req.header('user-agent') ?? ''),
        lang: 'en',
        onError: options.onError,
      })
      return new Response(stream, {
        status,
        headers: { ...headers, 'content-type': 'text/html; charset=utf-8' },
      })
    },
    requireUser(c) {
      const actor = c.get('actor')
      if (actor !== null) return actor
      const url = new URL(c.req.url)
      return c.redirect(`/login?next=${encodeURIComponent(safeNext(url.pathname + url.search))}`, 302)
    },
    redirect(c, to, flash) {
      const session = c.get('session')
      if (flash !== undefined && session !== undefined) session.flash = flash
      return c.redirect(to, 303)
    },
  }

  // 3. The API (problem+json only), then the app's pages, then the admin SPA.
  const api = new Hono<WebEnv>()
  options.api(api)
  api.all('*', (c) =>
    c.json({ type: 'about:blank', title: 'Not Found', status: 404, code: 'not_found' }, 404, {
      'content-type': 'application/problem+json',
    }),
  )
  app.route('/api', api)
  options.routes(app, kit)
  const admin = (c: WebContext): Response =>
    c.html(options.adminIndexHtml, 200, {
      'content-security-policy': ADMIN_CSP,
      'cache-control': 'no-cache',
    })
  app.get('/admin', admin)
  app.get('/admin/*', admin)

  // 4. Not found: an HTML navigation gets the site's 404 page, everything else problem+json.
  app.notFound(async (c) => {
    const html = (c.req.header('accept') ?? '').includes('text/html')
    if ((c.req.method === 'GET' && html) || c.req.header(PAGE_HEADER) === 'true')
      return kit.page(c, 'errors/not-found', {}, { title: 'Page not found', robots: 'noindex' }, {
        status: 404,
      })
    return c.json({ type: 'about:blank', title: 'Not Found', status: 404, code: 'not_found' }, 404, {
      'content-type': 'application/problem+json',
    })
  })

  // 5. Errors: a policy denial is a 403 page; anything else a generic 500 (logged, no details).
  app.onError(async (error, c) => {
    if (error instanceof Forbidden) {
      try {
        return await kit.page(c, 'errors/forbidden', {}, { title: 'Forbidden', robots: 'noindex' }, {
          status: 403,
        })
      } catch (renderError) {
        options.onError(renderError)
      }
    }
    options.onError(error)
    return c.html(ERROR_PAGE, 500, { 'cache-control': 'no-store' })
  })

  return app
}
