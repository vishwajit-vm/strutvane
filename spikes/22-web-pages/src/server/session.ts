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
 * The browser-signal part of the check, which needs no body and no session: a cross-site or
 * same-site `Sec-Fetch-Site`, or an `Origin` that is neither the request's own origin (behind
 * the framework's trusted-hosts list, so tenant subdomains work) nor a configured trusted origin,
 * is refused. It runs **before** the session check, so a guest form (contact, sign-in, sign-up)
 * is protected too: with `SameSite=Lax` a forged cross-site post carries no session cookie, and a
 * check that skipped cookie-less requests would let it through (RFC-0045 §5.6, a framework
 * change: today's check skips requests without the session cookie).
 */
export function browserSignalFailure(
  request: Request,
  trustedOrigins: readonly string[] = [],
): CsrfFailure | undefined {
  const site = request.headers.get('sec-fetch-site')
  if (site === 'cross-site' || site === 'same-site') return 'cross_site'
  const origin = request.headers.get('origin')
  if (origin === null) return undefined
  const own = new URL(request.url).origin
  if (origin !== own && !trustedOrigins.includes(origin)) return 'foreign_origin'
  return undefined
}

/**
 * The token part: a web form post must have a session (the page that rendered the form started
 * one) and send its token (`_token` field or `X-XSRF-TOKEN`).
 */
export function tokenFailure(
  session: Session | undefined,
  token: string | undefined,
): CsrfFailure | undefined {
  if (session === undefined) return 'no_session'
  if (token === undefined || !sameToken(token, session.csrfToken)) return 'token_mismatch'
  return undefined
}

function sameToken(a: string, b: string): boolean {
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  return left.length === right.length && timingSafeEqual(left, right)
}

/** Where a guest goes when no `next` (or an unsafe one) is given. */
export const DEFAULT_NEXT = '/account'

/**
 * Where to send a user after signing in: only a path on this site. The value is resolved against
 * the site's own origin and kept only if the origin is unchanged, so `//evil.example`,
 * `/\evil.example`, `https://…`, `javascript:` and anything with a control character fall back
 * to {@link DEFAULT_NEXT}. Use it at **every** redirect built from user input (the sign-in POST
 * too: its hidden `next` field is attacker-controlled).
 */
export function safeNext(next: string | null | undefined, ownOrigin: string): string {
  if (next === null || next === undefined || next === '') return DEFAULT_NEXT
  if (!next.startsWith('/') || /[\u0000-\u001f\u007f\\]/.test(next)) return DEFAULT_NEXT
  let url: URL
  try {
    url = new URL(next, ownOrigin)
  } catch {
    return DEFAULT_NEXT
  }
  if (url.origin !== new URL(ownOrigin).origin) return DEFAULT_NEXT
  return url.pathname + url.search + url.hash
}
