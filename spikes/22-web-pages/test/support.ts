/**
 * Builds the spike's one-port app for tests, with the eager page registry and a recording error
 * sink (the framework logger in real life).
 */
import { SiteLayout } from '../app/layout.tsx'
import { eagerResolver } from '../app/pages.server.ts'
import { apiRoutes, webRoutes } from '../server/routes.ts'
import type { Actor } from '../src/server/data.ts'
import type { PageAssets } from '../src/server/render.tsx'
import { SESSION_COOKIE, SessionStore } from '../src/server/session.ts'
import type { Hono } from 'hono'
import { createWebApp, type WebEnv, type WebKit } from '../src/server/web.ts'

export const ORIGIN = 'http://localhost:3000'
export const ADMIN_HTML =
  '<!doctype html><html><head><title>Admin</title><script type="module" src="/admin/assets/index-abc.js"></script></head><body><div id="root"></div></body></html>'

export const ALICE: Actor = { id: 'u1', tenantId: 'acme', name: 'Alice', roles: ['author'] }
export const MALLORY: Actor = { id: 'u9', tenantId: 'globex', name: 'Mallory', roles: [] }

export interface TestApp {
  readonly fetch: (path: string, init?: RequestInit & { host?: string }) => Promise<Response>
  readonly sessions: SessionStore
  readonly errors: unknown[]
  /** A `Cookie` header for a fresh signed-in session. */
  readonly signedIn: (actor: Actor) => { cookie: string; csrf: string }
}

export function makeApp(
  options: { assets?: PageAssets; version?: string; dev?: boolean; renderTimeoutMs?: number } = {},
): TestApp {
  const sessions = new SessionStore()
  const errors: unknown[] = []
  const app = createWebApp({
    resolve: eagerResolver(),
    layout: SiteLayout,
    assets: options.assets ?? { scripts: ['/assets/client-abc.js'], styles: ['/assets/client-abc.css'] },
    version: options.version ?? 'v1',
    sessions,
    adminIndexHtml: ADMIN_HTML,
    tenantFor: (host) => (host.startsWith('globex.') ? 'globex' : 'acme'),
    routes: webRoutes,
    api: apiRoutes,
    onError: (error) => errors.push(error),
    ...(options.dev === undefined ? {} : { dev: options.dev }),
    ...(options.renderTimeoutMs === undefined ? {} : { renderTimeoutMs: options.renderTimeoutMs }),
  })
  return {
    sessions,
    errors,
    fetch: async (path, init = {}) => {
      const { host, ...rest } = init
      const base = host === undefined ? ORIGIN : `http://${host}:3000`
      return app.fetch(new Request(new URL(path, base), rest))
    },
    signedIn: (actor) => {
      const session = sessions.signIn(actor)
      return { cookie: `${SESSION_COOKIE}=${session.id}`, csrf: session.csrfToken }
    },
  }
}

export const HTML = { accept: 'text/html,application/xhtml+xml' }

/** The cookie value a response set, as a `Cookie` request header. */
export function cookieFrom(response: Response): string {
  const set = response.headers.get('set-cookie') ?? ''
  const pair = set.split(';')[0] ?? ''
  if (pair === '') throw new Error('The response set no cookie.')
  return pair
}

/** The embedded page object of an HTML page. */
export function embeddedPage(html: string): Record<string, unknown> {
  const match = /<script type="application\/json" id="sv-page">([^<]*)<\/script>/.exec(html)
  if (match === null || match[1] === undefined) throw new Error('No embedded page object.')
  return JSON.parse(match[1]) as Record<string, unknown>
}

/** An app with only the given routes (for tests of the kit itself). */
export function makeCustomApp(
  routes: (web: Hono<WebEnv>, kit: WebKit) => void,
  errors: unknown[] = [],
): Hono<WebEnv> {
  return createWebApp({
    resolve: eagerResolver(),
    layout: SiteLayout,
    assets: { scripts: [], styles: [] },
    version: 'v1',
    sessions: new SessionStore(),
    adminIndexHtml: '',
    tenantFor: () => 'acme',
    routes,
    api: () => {},
    onError: (error) => errors.push(error),
  })
}
