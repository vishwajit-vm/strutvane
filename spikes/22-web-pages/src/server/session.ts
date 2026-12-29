/**
 * Sessions and CSRF for web pages: a stand-in for the framework's session cookie and its CSRF
 * check (docs/18 §5.2, docs/12 §3.2), reduced to what the spike must prove:
 *
 * - the session cookie is `HttpOnly; SameSite=Lax; Path=/` (and `Secure` + `__Host-` on https);
 * - a session is created only when a page needs one (a form, a signed-in page), so anonymous
 *   marketing and blog pages set no cookie and stay cacheable;
 * - every unsafe request carrying the session cookie needs the session-bound token (`_token` form
 *   field or `X-XSRF-TOKEN`); browser signals can only refuse (cross-site / same-site
 *   `Sec-Fetch-Site`, a foreign or `null` `Origin`), never stand in for the token.
 *
 * @module
 */
import { randomBytes, timingSafeEqual } from 'node:crypto'
import type { Actor } from './data.ts'

/** One session. `flash` survives exactly one following request (redirect-after-POST). */
export interface Session {
  readonly id: string
  readonly csrfToken: string
  actor: Actor | null
  flash: Readonly<Record<string, unknown>> | undefined
}

/** The cookie name (the framework adds `__Host-` on https). */
export const SESSION_COOKIE = 'sv_session'

/** An in-memory session store; the framework's is file/database/redis backed. */
export class SessionStore {
  readonly #sessions = new Map<string, Session>()

  /** A new, empty session. */
  create(): Session {
    const session: Session = {
      id: randomBytes(24).toString('base64url'),
      csrfToken: randomBytes(32).toString('base64url'),
      actor: null,
      flash: undefined,
    }
    this.#sessions.set(session.id, session)
    return session
  }

  /** The session for a cookie value, if it exists. */
  find(id: string | undefined): Session | undefined {
    return id === undefined ? undefined : this.#sessions.get(id)
  }

  /** Test helper: a signed-in session. */
  signIn(actor: Actor): Session {
    const session = this.create()
    session.actor = actor
    return session
  }
}

/** The `Set-Cookie` value for a session. */
export function sessionCookie(session: Session, secure: boolean): string {
  const name = secure ? `__Host-${SESSION_COOKIE}` : SESSION_COOKIE
  return `${name}=${session.id}; Path=/; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`
}

/** Why a CSRF check failed; `undefined` = it passed. */
export type CsrfFailure = 'no_session' | 'cross_site' | 'foreign_origin' | 'token_mismatch'

/**
 * Check an unsafe request against its session.
 *
 * @param request - the incoming request
 * @param session - its session (from the cookie), if any
 * @param token - the token the request sent (`_token` field or `X-XSRF-TOKEN`), if any
 * @param appOrigin - the app's own origin (`APP_URL`), e.g. `http://localhost:3000`
 */
export function checkCsrf(
  request: Request,
  session: Session | undefined,
  token: string | undefined,
  appOrigin: string,
): CsrfFailure | undefined {
  const site = request.headers.get('sec-fetch-site')
  if (site === 'cross-site' || site === 'same-site') return 'cross_site'
  const origin = request.headers.get('origin')
  if (origin !== null && origin !== appOrigin) return 'foreign_origin'
  // A web form without a session cannot carry a valid token: a page that posts must have
  // started a session when it rendered the form.
  if (session === undefined) return 'no_session'
  if (token === undefined || !sameToken(token, session.csrfToken)) return 'token_mismatch'
  return undefined
}

function sameToken(a: string, b: string): boolean {
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  return left.length === right.length && timingSafeEqual(left, right)
}

/**
 * Where to send a user after signing in: only a path on this site. `//evil.example`,
 * `/\evil.example`, `https://…` and anything not starting with one `/` fall back to `/account`.
 */
export function safeNext(next: string | null | undefined): string {
  if (next === null || next === undefined) return '/account'
  if (!next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return '/account'
  if (/[\u0000-\u001f\u007f]/.test(next)) return '/account'
  return next
}
