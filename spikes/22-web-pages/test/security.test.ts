/**
 * Attack-style tests for web pages: deny by default, tenancy, enumeration, data minimisation,
 * CSRF on page forms, open redirects, caching of private pages, and error disclosure.
 */
import { describe, expect, it } from 'vitest'
import { PAGE_HEADER, VERSION_HEADER } from '../src/shared/protocol.ts'
import { safeNext } from '../src/server/session.ts'
import {
  ALICE,
  cookieFrom,
  embeddedPage,
  HTML,
  MALLORY,
  makeApp,
  makeCustomApp,
  ORIGIN,
} from './support.ts'

const VISIT = { [PAGE_HEADER]: 'true', [VERSION_HEADER]: 'v1', accept: 'application/json' }

describe('authorization: deny by default, no enumeration', () => {
  it('a page whose policy has no method is 403 for everyone, signed in or not', async () => {
    const app = makeApp()
    const guest = await app.fetch('/reports', { headers: HTML })
    expect(guest.status).toBe(403)
    expect(await guest.text()).toContain('<h1>You may not see this page</h1>')
    const alice = app.signedIn(ALICE)
    const signed = await app.fetch('/reports', { headers: { ...HTML, cookie: alice.cookie } })
    expect(signed.status).toBe(403)
  })

  it('a draft is a 404 for a guest (same answer as a missing post) and visible to its author', async () => {
    const app = makeApp()
    const draft = await app.fetch('/blog/secret-draft', { headers: VISIT })
    const missing = await app.fetch('/blog/does-not-exist', { headers: VISIT })
    expect(draft.status).toBe(404)
    expect(missing.status).toBe(404)
    // Identical apart from the URL the visitor typed: nothing tells a draft from a missing post.
    const { url: _a, ...draftBody } = (await draft.json()) as Record<string, unknown>
    const { url: _b, ...missingBody } = (await missing.json()) as Record<string, unknown>
    expect(draftBody).toEqual(missingBody)
    const alice = app.signedIn(ALICE)
    const own = await app.fetch('/blog/secret-draft', { headers: { ...VISIT, cookie: alice.cookie } })
    expect(own.status).toBe(200)
  })

  it("another tenant's post is a 404 on this tenant's site, and lists never mix tenants", async () => {
    const app = makeApp()
    expect((await app.fetch('/blog/globex-news', { headers: VISIT })).status).toBe(404)
    const globex = await app.fetch('/blog/globex-news', { headers: VISIT, host: 'globex.localhost' })
    expect(globex.status).toBe(200)
    const acmeList = (await (await app.fetch('/blog', { headers: VISIT })).json()) as {
      props: { posts: { slug: string }[] }
    }
    expect(acmeList.props.posts.map((p) => p.slug)).not.toContain('globex-news')
  })

  it('a signed-in user of another tenant does not widen what a tenant site shows', async () => {
    const app = makeApp()
    const mallory = app.signedIn(MALLORY)
    const response = await app.fetch('/blog/secret-draft', {
      headers: { ...VISIT, cookie: mallory.cookie },
    })
    expect(response.status).toBe(404)
  })

  it('pages receive only the public projection, never private columns', async () => {
    const app = makeApp()
    const html = await (await app.fetch('/blog/hello-world', { headers: HTML })).text()
    const page = embeddedPage(html) as { props: { post: Record<string, unknown> } }
    expect(Object.keys(page.props.post).sort()).toEqual(['body', 'slug', 'title'])
    expect(html).not.toContain('notes for p1')
    expect(html).not.toContain('u1')
  })
})

describe('authentication: guests are sent to sign in, safely', () => {
  it('a guest on /account is redirected to /login with a same-site next', async () => {
    const app = makeApp()
    const response = await app.fetch('/account?tab=drafts', { headers: HTML })
    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe('/login?next=%2Faccount%3Ftab%3Ddrafts')
  })

  it('the signed-in portal shows only the actor’s own drafts and is private and noindex', async () => {
    const app = makeApp()
    const alice = app.signedIn(ALICE)
    const response = await app.fetch('/account', { headers: { ...HTML, cookie: alice.cookie } })
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    const html = await response.text()
    expect(html).toContain('Hello, <!-- -->Alice')
    expect(html).toContain('Secret draft')
    expect(html).toContain('<meta name="robots" content="noindex">')
  })

  it.each([
    ['//evil.example/x', '/account'],
    ['/\\evil.example', '/account'],
    ['https://evil.example', '/account'],
    ['javascript:alert(1)', '/account'],
    ['/ok\r\nSet-Cookie: x=1', '/account'],
    ['/a\\b', '/account'],
    ['/%2F%2Fevil.example', '/%2F%2Fevil.example'],
    ['', '/account'],
    ['/blog?x=1', '/blog?x=1'],
  ])('safeNext(%j) is %j', (input, expected) => {
    expect(safeNext(input, ORIGIN)).toBe(expected)
  })

  it('the login page never echoes an off-site next', async () => {
    const app = makeApp()
    const page = (await (await app.fetch('/login?next=//evil.example', { headers: VISIT })).json()) as {
      props: { next: string }
    }
    expect(page.props.next).toBe('/account')
  })
})

describe('CSRF on page forms', () => {
  async function contactForm(
    app: ReturnType<typeof makeApp>,
    host?: string,
  ): Promise<{ cookie: string; token: string }> {
    const response = await app.fetch('/contact', { headers: HTML, ...(host === undefined ? {} : { host }) })
    const page = embeddedPage(await response.text()) as { props: { csrfToken: string } }
    return { cookie: cookieFrom(response), token: page.props.csrfToken }
  }

  const form = (fields: Record<string, string>): URLSearchParams => new URLSearchParams(fields)

  it('a valid form post (token + session) redirects 303 with a flash, shown once', async () => {
    const app = makeApp()
    const { cookie, token } = await contactForm(app)
    const post = await app.fetch('/contact', {
      method: 'POST',
      headers: { cookie, origin: ORIGIN, 'sec-fetch-site': 'same-origin' },
      body: form({ _token: token, name: 'Bob', message: 'Hi' }),
    })
    expect(post.status).toBe(303)
    expect(post.headers.get('location')).toBe('/contact')
    const after = await (await app.fetch('/contact', { headers: { ...VISIT, cookie } })).json()
    expect((after as { props: { flash: unknown } }).props.flash).toEqual({ status: 'sent' })
    const again = await (await app.fetch('/contact', { headers: { ...VISIT, cookie } })).json()
    expect((again as { props: Record<string, unknown> }).props['flash']).toBeUndefined()
  })

  it('validation errors come back as a flash on the form page', async () => {
    const app = makeApp()
    const { cookie, token } = await contactForm(app)
    await app.fetch('/contact', {
      method: 'POST',
      headers: { cookie },
      body: form({ _token: token, name: '', message: 'Hi' }),
    })
    const page = (await (await app.fetch('/contact', { headers: { ...VISIT, cookie } })).json()) as {
      props: { flash: { errors: Record<string, string> } }
    }
    expect(Object.keys(page.props.flash.errors)).toEqual(['name'])
  })

  it.each([
    ['no token', (t: string) => ({ name: 'x', message: 'y', _t: t })],
    ['a wrong token', (_t: string) => ({ _token: 'forged', name: 'x', message: 'y' })],
  ])('refuses %s with 419', async (_label, fields) => {
    const app = makeApp()
    const { cookie, token } = await contactForm(app)
    const response = await app.fetch('/contact', {
      method: 'POST',
      headers: { cookie },
      body: form(fields(token)),
    })
    expect(response.status).toBe(419)
    expect(((await response.json()) as { code: string }).code).toBe('csrf_token_mismatch')
  })

  it.each([
    ['Sec-Fetch-Site: cross-site', { 'sec-fetch-site': 'cross-site' }],
    ['Sec-Fetch-Site: same-site', { 'sec-fetch-site': 'same-site' }],
    ['a foreign Origin', { origin: 'https://evil.example' }],
    ['Origin: null', { origin: 'null' }],
  ])('refuses %s even with a valid token', async (_label, extra) => {
    const app = makeApp()
    const { cookie, token } = await contactForm(app)
    const response = await app.fetch('/contact', {
      method: 'POST',
      headers: { cookie, ...extra },
      body: form({ _token: token, name: 'x', message: 'y' }),
    })
    expect(response.status).toBe(419)
  })

  it('refuses a same-origin post with no session at all', async () => {
    const app = makeApp()
    const response = await app.fetch('/contact', {
      method: 'POST',
      body: form({ _token: 'x', name: 'x', message: 'y' }),
    })
    expect(response.status).toBe(419)
    expect(app.errors.map(String)).toContain('Error: csrf: no_session')
  })

  it('a forged cross-site guest post (no cookie, as SameSite=Lax sends none) is refused by the browser signals first', async () => {
    const app = makeApp()
    const response = await app.fetch('/contact', {
      method: 'POST',
      headers: { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' },
      body: form({ name: 'x', message: 'y' }),
    })
    expect(response.status).toBe(419)
    expect(app.errors.map(String)).toContain('Error: csrf: cross_site')
  })

  it("a tenant subdomain's own origin is accepted (the request's own origin, not one APP_URL)", async () => {
    const app = makeApp()
    const host = 'globex.localhost'
    const { cookie, token } = await contactForm(app, host)
    const response = await app.fetch('/contact', {
      method: 'POST',
      host,
      headers: { cookie, origin: 'http://globex.localhost:3000', 'sec-fetch-site': 'same-origin' },
      body: form({ _token: token, name: 'Bob', message: 'Hi' }),
    })
    expect(response.status).toBe(303)
  })

  it('a no-JS form post that fails CSRF gets the HTML "page expired" page, not raw JSON', async () => {
    const app = makeApp()
    const { cookie } = await contactForm(app)
    const response = await app.fetch('/contact', {
      method: 'POST',
      headers: { cookie, 'sec-fetch-mode': 'navigate', accept: 'text/html' },
      body: form({ _token: 'forged', name: 'x', message: 'y' }),
    })
    expect(response.status).toBe(419)
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8')
    expect(await response.text()).toContain('<h1>This page expired</h1>')
  })

  it('refuses an oversized form body before parsing it (413)', async () => {
    const app = makeApp()
    const { cookie, token } = await contactForm(app)
    const response = await app.fetch('/contact', {
      method: 'POST',
      headers: { cookie },
      body: form({ _token: token, name: 'x', message: 'y'.repeat(70 * 1024) }),
    })
    expect(response.status).toBe(413)
  })

  it('accepts the token in X-XSRF-TOKEN (in-app form visits)', async () => {
    const app = makeApp()
    const { cookie, token } = await contactForm(app)
    const body = new FormData()
    body.set('name', 'Bob')
    body.set('message', 'Hi')
    const response = await app.fetch('/contact', {
      method: 'POST',
      headers: { cookie, 'x-xsrf-token': token },
      body,
    })
    expect(response.status).toBe(303)
  })
})

describe('caching and cookies', () => {
  it('anonymous marketing and blog pages set no cookie and are cacheable, varying on Cookie', async () => {
    const app = makeApp()
    for (const path of ['/', '/blog', '/blog/hello-world']) {
      const response = await app.fetch(path, { headers: HTML })
      expect(response.headers.get('set-cookie')).toBeNull()
      expect(response.headers.get('cache-control')).toBe('public, max-age=0, must-revalidate')
      expect(response.headers.get('vary')).toContain('Cookie')
      expect(embeddedPage(await response.text())['props']).not.toHaveProperty('csrfToken')
    }
  })

  it('a page with a form starts an HttpOnly SameSite=Lax session and is private', async () => {
    const app = makeApp()
    const response = await app.fetch('/contact', { headers: HTML })
    expect(response.headers.get('set-cookie')).toMatch(/^sv_session=[\w-]+; Path=\/; HttpOnly; SameSite=Lax$/)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
  })

  it('JSON visits and 409s are never shared-cacheable', async () => {
    const app = makeApp()
    const visit = await app.fetch('/blog', { headers: VISIT })
    expect(visit.headers.get('cache-control')).toBe('private, no-store')
    const stale = await app.fetch('/blog', { headers: { ...VISIT, [VERSION_HEADER]: 'old' } })
    expect(stale.status).toBe(409)
    expect(stale.headers.get('cache-control')).toBe('private, no-store')
  })

  it('a cookie added after an anonymous page makes the response private (final pass)', async () => {
    const app = makeCustomApp((web, kit) => {
      web.get('/c', async (c) => {
        const response = await kit.page(c, 'home', { headline: 'x' }, { title: 'x' })
        response.headers.append('set-cookie', 'locale=fr; Path=/')
        return response
      })
    })
    const response = await app.fetch(new Request(`${ORIGIN}/c`, { headers: HTML }))
    expect(response.headers.get('cache-control')).toBe('private, no-store')
  })

  it('on https the cookie gets __Host- and Secure', async () => {
    const app = makeApp()
    const response = await app.fetch('https://localhost/contact', { headers: HTML })
    expect(response.headers.get('set-cookie')).toMatch(/^__Host-sv_session=[\w-]+; Path=\/; HttpOnly; SameSite=Lax; Secure$/)
  })
})

describe('errors never leak details', () => {
  it('a page that throws while rendering is a generic 500, and the error is logged', async () => {
    const app = makeApp()
    const response = await app.fetch('/broken', { headers: HTML })
    expect(response.status).toBe(500)
    const html = await response.text()
    expect(html).toContain('Something went wrong')
    expect(html).not.toContain('secret detail')
    expect(response.headers.get('content-security-policy')).toContain("default-src 'self'")
    expect(app.errors.some((e) => e instanceof Error && e.message.includes('secret detail'))).toBe(true)
  })

  it('a page passing a reserved prop name fails loudly (500), never silently overwritten', async () => {
    const { createWebApp } = await import('../src/server/web.ts')
    const { SessionStore } = await import('../src/server/session.ts')
    const { eagerResolver } = await import('../app/pages.server.ts')
    const { SiteLayout } = await import('../app/layout.tsx')
    const errors: unknown[] = []
    const app = createWebApp({
      resolve: eagerResolver(),
      layout: SiteLayout,
      assets: { scripts: [], styles: [] },
      version: 'v1',
      sessions: new SessionStore(),
      adminIndexHtml: '',
      tenantFor: () => 'acme',
      routes: (web, kit) => {
        web.get('/x', (c) => kit.page(c, 'home', { auth: 'spoofed' }, { title: 'x' }))
      },
      api: () => {},
      onError: (error) => errors.push(error),
    })
    const response = await app.fetch(new Request(`${ORIGIN}/x`, { headers: HTML }))
    expect(response.status).toBe(500)
    expect(String(errors[0])).toContain('reserved prop "auth"')
  })
})
