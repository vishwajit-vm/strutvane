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
 * routes live in `server/routes.ts`; this file is what the RFC proposes the framework provides.
 *
 * The session, CSRF and CSP pieces are **stand-ins** that model the RFC's proposed behaviour (a
 * guest form is protected by browser signals before any session check; JSON visits are never
 * shared-cacheable). They are not the framework's code; RFC-0043 §5.6 lists what changes there.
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
import { checkProps } from './props.ts'
import { type PageAssets, renderDocument } from './render.tsx'
import {
  browserSignalFailure,
  type CsrfFailure,
  SESSION_COOKIE,
  type Session,
  type SessionStore,
  safeNext,
  sessionCookie,
  tokenFailure,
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
  /** HTTP status (404, 403 and 419 pages render through the same path). Default 200. */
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
  /** The 404 page: the one answer for "missing", "another tenant's" and "not allowed to view". */
  notFoundPage(c: WebContext): Promise<Response>
  /** The signed-in actor, or a redirect to `/login?next=…` for a guest. */
  requireUser(c: WebContext): Actor | Response
  /** Redirect after a POST (303, so the browser follows with GET). Only same-site paths. */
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
  /** Other origins allowed to post (`csrf.origins`); the request's own origin always is. */
  readonly trustedOrigins?: readonly string[]
  /** The built admin SPA's `index.html` (served for `GET /admin` and below). */
  readonly adminIndexHtml: string
  /** Tenant from the request's host (`acme.localhost` → `acme`); the spike's tenancy resolver. */
  readonly tenantFor: (host: string) => string
  readonly routes: (app: Hono<WebEnv>, kit: WebKit) => void
  readonly api: (app: Hono<WebEnv>) => void
  /** Where errors go (the framework logger). */
  readonly onError: (error: unknown) => void
  /** Render timeout in ms (default 10 000). */
  readonly renderTimeoutMs?: number
  /**
   * `node strut dev`: allow Vite's HMR websocket in `connect-src`, and answer a request no route
   * matched and that is not a page navigation with {@link FALLTHROUGH_HEADER}, so the Node
   * adapter hands it to Vite (the framework's UI fallthrough, `ui-paths.ts`).
   */
  readonly dev?: boolean
}

/** Marks "nothing here; let Vite answer" for the Node adapter. Never reaches a client. */
export const FALLTHROUGH_HEADER = 'x-strut-fallthrough'

/** Largest form body parsed for the CSRF token (the framework has its own body limits). */
export const MAX_FORM_BYTES = 64 * 1024

/** User agents that get the fully rendered page instead of a stream (bounded by the timeout). */
const BOT = /bot|crawl|spider|slurp|facebookexternalhit|embedly|preview/i

/** Prop names the kit owns; a page passing one of them is a programming error. */
const SHARED_KEYS: ReadonlySet<string> = new Set(['auth', 'csrfToken', 'flash', 'errors'])

/**
 * The CSP for pages: the framework's `page` preset (`secure-headers.ts`), nonce-based scripts
 * and styles. `style-src-attr` is an open question (RFC-0043 §11): Radix/shadcn render
 * `style=""` attributes, which a nonce does not cover.
 */
export function pageCsp(nonce: string, dev: boolean): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}'`,
    `style-src 'self' 'nonce-${nonce}'`,
    "img-src 'self' data:",
    "font-src 'self'",
    `connect-src 'self'${dev ? ' ws: wss:' : ''}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ')
}

/** The admin SPA's and prerendered pages' static CSP (no inline script, so no nonce). */
export const STATIC_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"

const ERROR_PAGE =
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Server error</title></head>' +
  '<body><h1>Something went wrong</h1><p>Please try again later.</p></body></html>'

const PRIVATE = 'private, no-store'

function problem(status: number, title: string, code: string): Response {
  return new Response(JSON.stringify({ type: 'about:blank', title, status, code }), {
    status,
    headers: { 'content-type': 'application/problem+json', 'cache-control': PRIVATE },
  })
}

/** The body as bytes, or `undefined` once it passes `max` (a declared length is checked first). */
async function readCapped(request: Request, max: number): Promise<Uint8Array<ArrayBuffer> | undefined> {
  const declared = Number(request.headers.get('content-length') ?? '0')
  if (declared > max) return undefined
  if (request.body === null) return new Uint8Array()
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > max) {
      // Not awaited: the copy is one branch of a tee, and a tee branch's cancel() only settles
      // once the other branch is cancelled too (the spike hung here on its first run).
      reader.cancel().catch(() => undefined)
      return undefined
    }
    chunks.push(value)
  }
  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.byteLength
  }
  return out
}

/** Is this a browser navigation that should get an HTML page (not JSON, not a module)? */
function isNavigation(c: WebContext): boolean {
  if (c.req.header(PAGE_HEADER) === 'true') return false
  const mode = c.req.header('sec-fetch-mode')
  if (mode !== undefined) return mode === 'navigate'
  return (c.req.header('accept') ?? '').includes('text/html')
}

/** Build the one-port app. */
export function createWebApp(options: WebAppOptions): Hono<WebEnv> {
  const app = new Hono<WebEnv>()
  const dev = options.dev === true

  const kit: WebKit = {
    sessions: options.sessions,
    async page(c, component, props, head, pageOptions = {}) {
      for (const key of Object.keys(props))
        if (SHARED_KEYS.has(key))
          throw new Error(`Page "${component}" passes the reserved prop "${key}"; rename it.`)
      checkProps(component, props)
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
      const vary = `${PAGE_HEADER}, Cookie`
      if (c.req.header(PAGE_HEADER) === 'true') {
        // JSON visits and 409s are never shared-cacheable: many CDNs ignore `Vary`, and a cached
        // JSON body at the HTML URL would be served to every visitor.
        if (c.req.method === 'GET' && c.req.header(VERSION_HEADER) !== options.version)
          return new Response(null, {
            status: 409,
            headers: { [LOCATION_HEADER]: page.url, vary, 'cache-control': PRIVATE },
          })
        return new Response(JSON.stringify(page), {
          status,
          headers: {
            vary,
            'cache-control': PRIVATE,
            'content-type': 'application/json',
            [PAGE_HEADER]: 'true',
          },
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
        ...(options.renderTimeoutMs === undefined ? {} : { timeoutMs: options.renderTimeoutMs }),
      })
      // The intent only: the final pass (below) makes it private if a session, a user or any
      // cookie is involved by the time the response leaves.
      return new Response(stream, {
        status,
        headers: {
          vary,
          'cache-control': 'public, max-age=0, must-revalidate',
          'content-type': 'text/html; charset=utf-8',
        },
      })
    },
    notFoundPage(c) {
      return kit.page(c, 'errors/not-found', {}, { title: 'Page not found', robots: 'noindex' }, {
        status: 404,
      })
    },
    requireUser(c) {
      const actor = c.get('actor')
      if (actor !== null) return actor
      const url = new URL(c.req.url)
      const next = safeNext(url.pathname + url.search, url.origin)
      return c.redirect(`/login?next=${encodeURIComponent(next)}`, 302)
    },
    redirect(c, to, flash) {
      const session = c.get('session')
      if (flash !== undefined && session !== undefined) session.flash = flash
      return c.redirect(safeNext(to, new URL(c.req.url).origin), 303)
    },
  }

  // 1. Request state: nonce, session, actor, tenant (the kernel + `http.onRequest`), and the
  //    final pass over every response (CSP, cookies, caching).
  app.use('*', async (c, next) => {
    const nonce = randomBytes(16).toString('base64')
    c.set('nonce', nonce)
    const session = options.sessions.find(getCookie(c, SESSION_COOKIE))
    c.set('session', session)
    c.set('newSession', undefined)
    c.set('actor', session?.actor ?? null)
    c.set('tenant', options.tenantFor(new URL(c.req.url).hostname))
    await next()
    const headers = c.res.headers
    // Pages and errors get the page CSP unless the handler set its own (the admin does).
    if (!headers.has('content-security-policy'))
      headers.set('content-security-policy', pageCsp(nonce, dev))
    headers.set('x-content-type-options', 'nosniff')
    headers.set('referrer-policy', 'strict-origin-when-cross-origin')
    const created = c.get('newSession')
    if (created !== undefined)
      headers.append('set-cookie', sessionCookie(created, c.req.url.startsWith('https:')))
    // Whatever a handler declared: a response with a cookie, a session or a user is private.
    if (
      headers.getSetCookie().length > 0 ||
      c.get('session') !== undefined ||
      c.get('actor') !== null
    )
      headers.set('cache-control', PRIVATE)
  })

  // 2. CSRF on every unsafe request: browser signals first (no body, no session needed, so guest
  //    forms are covered), then the session, then the size, and only then the body.
  app.use('*', async (c, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)) return next()
    const refuse = async (failure: CsrfFailure): Promise<Response> => {
      options.onError(new Error(`csrf: ${failure}`))
      // A no-JS form post gets a "page expired" page, not raw JSON.
      if (isNavigation(c))
        return kit.page(c, 'errors/page-expired', {}, { title: 'Page expired', robots: 'noindex' }, {
          status: 419,
        })
      return problem(419, 'Page expired', 'csrf_token_mismatch')
    }
    const signal = browserSignalFailure(c.req.raw, options.trustedOrigins)
    if (signal !== undefined) return refuse(signal)
    const session = c.get('session')
    let token = c.req.header('x-xsrf-token')
    if (session !== undefined && token === undefined) {
      const type = c.req.header('content-type') ?? ''
      if (type.startsWith('application/x-www-form-urlencoded') || type.startsWith('multipart/form-data')) {
        // Read a copy, capped: the route still gets the untouched body.
        const bytes = await readCapped(c.req.raw.clone(), MAX_FORM_BYTES)
        if (bytes === undefined) return problem(413, 'Content Too Large', 'payload_too_large')
        const form = await new Response(bytes, { headers: { 'content-type': type } })
          .formData()
          .catch(() => undefined)
        const field = form?.get('_token')
        if (typeof field === 'string') token = field
      }
    }
    const failure = tokenFailure(session, token)
    if (failure !== undefined) return refuse(failure)
    return next()
  })

  // 3. The API (problem+json only), then the app's pages, then the admin SPA.
  const api = new Hono<WebEnv>()
  options.api(api)
  api.all('*', () => problem(404, 'Not Found', 'not_found'))
  app.route('/api', api)
  options.routes(app, kit)
  const admin = (c: WebContext): Response =>
    c.html(options.adminIndexHtml, 200, {
      'content-security-policy': STATIC_CSP,
      'cache-control': 'no-cache',
    })
  app.get('/admin', admin)
  app.get('/admin/*', admin)

  // 4. Not found: a navigation or a page visit gets the site's 404 page; in dev, anything else
  //    falls through to Vite; otherwise problem+json.
  app.notFound(async (c) => {
    if (c.req.method === 'GET' && (isNavigation(c) || c.req.header(PAGE_HEADER) === 'true'))
      return kit.notFoundPage(c)
    if (dev && (c.req.method === 'GET' || c.req.method === 'HEAD'))
      return new Response(null, { status: 404, headers: { [FALLTHROUGH_HEADER]: '1' } })
    return problem(404, 'Not Found', 'not_found')
  })

  // 5. Errors: a route-level policy denial is a 403 page; anything else a generic 500.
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
    return c.html(ERROR_PAGE, 500, { 'cache-control': PRIVATE })
  })

  return app
}
