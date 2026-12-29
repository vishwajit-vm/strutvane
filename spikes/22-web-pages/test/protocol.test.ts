/**
 * The page protocol on one port: first load = server-rendered HTML with the page object embedded;
 * in-app visit = the page object as JSON; a stale client = 409; the admin SPA and the API keep
 * their own answers.
 */
import { describe, expect, it } from 'vitest'
import { LOCATION_HEADER, PAGE_HEADER, VERSION_HEADER } from '../src/shared/protocol.ts'
import { serializeForScript } from '../src/shared/serialize.ts'
import { ADMIN_HTML, embeddedPage, HTML, makeApp } from './support.ts'

const VISIT = { [PAGE_HEADER]: 'true', [VERSION_HEADER]: 'v1', accept: 'application/json' }

describe('first load: server-rendered HTML', () => {
  it('renders the page inside the layout, with head metadata and the embedded page object', async () => {
    const app = makeApp()
    const response = await app.fetch('/', { headers: HTML })
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8')
    const html = await response.text()
    expect(html.startsWith('<!doctype html><html lang="en"><head>')).toBe(true)
    expect(html).toContain('<title>Acme</title>')
    expect(html).toContain('<meta name="description" content="Acme builds things.">')
    expect(html).toContain('<link rel="canonical" href="/">')
    expect(html).toContain('<link rel="stylesheet" href="/assets/client-abc.css">')
    expect(html).toMatch(/<div id="app">.*<h1>Welcome to Acme<\/h1>.*<\/div>/s)
    expect(html).toContain('Clicked <!-- -->0<!-- --> times')
    const page = embeddedPage(html)
    expect(page).toMatchObject({ component: 'home', url: '/', version: 'v1' })
    expect(page['props']).toEqual({ headline: 'Welcome to Acme', auth: { user: null } })
  })

  it('has no inline executable script in production: only the JSON page object and external modules', async () => {
    const app = makeApp()
    const html = await (await app.fetch('/blog', { headers: HTML })).text()
    const scripts = [...html.matchAll(/<script([^>]*)>([^<]*)<\/script>/g)]
    expect(scripts.length).toBe(2)
    for (const [, attrs, body] of scripts) {
      const isJson = attrs?.includes('type="application/json"') === true
      const isExternal = attrs?.includes('src="') === true && body === ''
      expect(isJson || isExternal).toBe(true)
    }
  })

  it('puts the response nonce on the module scripts, matching the CSP header', async () => {
    const app = makeApp()
    const response = await app.fetch('/', { headers: HTML })
    const csp = response.headers.get('content-security-policy') ?? ''
    const nonce = /'nonce-([^']+)'/.exec(csp)?.[1]
    expect(nonce).toBeDefined()
    expect(csp).toContain("script-src 'self' 'nonce-")
    expect(csp).toContain("frame-ancestors 'none'")
    const html = await response.text()
    expect(html).toContain(`<script type="module" src="/assets/client-abc.js" nonce="${nonce}"></script>`)
  })

  it('a fresh nonce for every response', async () => {
    const app = makeApp()
    const a = (await app.fetch('/', { headers: HTML })).headers.get('content-security-policy')
    const b = (await app.fetch('/', { headers: HTML })).headers.get('content-security-policy')
    expect(a).not.toBe(b)
  })

  it('dev adds the React Refresh preamble inline, carrying the nonce, and allows the HMR socket', async () => {
    const app = makeApp({
      dev: true,
      version: 'dev',
      assets: { scripts: ['/@vite/client', '/app/client.tsx'], styles: [], reactRefreshPreamble: true },
    })
    const response = await app.fetch('/', { headers: HTML })
    const csp = response.headers.get('content-security-policy') ?? ''
    const nonce = /'nonce-([^']+)'/.exec(csp)?.[1] ?? 'missing'
    expect(csp).toContain("connect-src 'self' ws: wss:")
    const html = await response.text()
    expect(html).toContain(`<script type="module" nonce="${nonce}">import RefreshRuntime from "/@react-refresh"`)
  })

  it('crawlers get the whole document (allReady) with the same markup', async () => {
    const app = makeApp()
    const human = await (await app.fetch('/blog/hello-world', { headers: HTML })).text()
    const bot = await (
      await app.fetch('/blog/hello-world', { headers: { ...HTML, 'user-agent': 'Googlebot/2.1' } })
    ).text()
    const strip = (html: string): string => html.replace(/nonce="[^"]+"/g, '')
    expect(strip(bot)).toBe(strip(human))
    expect(bot).toContain('<title>Hello world</title>')
  })
})

describe('streaming: Suspense parts after the shell', () => {
  it('streams the shell first; the inline scripts React adds to place late parts all carry the nonce', async () => {
    const app = makeApp()
    const response = await app.fetch('/late?ms=40', { headers: HTML })
    const nonce = /'nonce-([^']+)'/.exec(response.headers.get('content-security-policy') ?? '')?.[1]
    const html = await response.text()
    expect(html).toContain('late data arrived')
    const executable = [...html.matchAll(/<script([^>]*)>/g)]
      .map(([, attrs]) => attrs ?? '')
      .filter((attrs) => !attrs.includes('type="application/json"'))
    const inline = executable.filter((attrs) => !attrs.includes('src='))
    // React 19 streams inline boundary scripts for a late part: they exist, and each has the nonce.
    expect(inline.length).toBeGreaterThan(0)
    for (const attrs of executable) expect(attrs).toContain(`nonce="${nonce}"`)
  })

  it('a crawler waits for the whole tree: the late part is in place, with no inline script', async () => {
    const app = makeApp()
    const html = await (
      await app.fetch('/late?ms=40', { headers: { ...HTML, 'user-agent': 'Googlebot/2.1' } })
    ).text()
    expect(html).toContain('<p id="late">late data arrived</p>')
    const inline = [...html.matchAll(/<script([^>]*)>([^<]+)<\/script>/g)].filter(
      ([, attrs]) => attrs?.includes('application/json') !== true,
    )
    expect(inline).toEqual([])
  })

  it('a part that never resolves is given up at the render timeout, even for a crawler', async () => {
    const app = makeApp({ renderTimeoutMs: 200 })
    const t0 = performance.now()
    const response = await app.fetch('/late?ms=-1', { headers: { ...HTML, 'user-agent': 'Googlebot/2.1' } })
    const html = await response.text()
    const elapsed = performance.now() - t0
    expect(response.status).toBe(200)
    expect(html).toContain('Loading…')
    expect(html).not.toContain('late data arrived')
    expect(elapsed).toBeLessThan(3000)
    expect(app.errors.some((e) => String(e).includes('timed out'))).toBe(true)
  })
})

describe('in-app visits: the page object as JSON', () => {
  it('answers JSON with Vary, never HTML', async () => {
    const app = makeApp()
    const response = await app.fetch('/blog', { headers: VISIT })
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('application/json')
    expect(response.headers.get('vary')).toBe(`${PAGE_HEADER}, Cookie`)
    expect(response.headers.get(PAGE_HEADER)).toBe('true')
    const page = (await response.json()) as Record<string, unknown>
    expect(page['component']).toBe('blog/index')
    expect(page['head']).toEqual({ title: 'Blog' })
  })

  it('409 with the location when the client booted with another asset version', async () => {
    const app = makeApp({ version: 'v2' })
    const response = await app.fetch('/blog?page=2', { headers: VISIT })
    expect(response.status).toBe(409)
    expect(response.headers.get(LOCATION_HEADER)).toBe('/blog?page=2')
    expect(await response.text()).toBe('')
  })

  it('an unknown page is the 404 page object for a visit, the 404 page for a navigation', async () => {
    const app = makeApp()
    const visit = await app.fetch('/nope', { headers: VISIT })
    expect(visit.status).toBe(404)
    expect(((await visit.json()) as Record<string, unknown>)['component']).toBe('errors/not-found')
    const nav = await app.fetch('/nope', { headers: HTML })
    expect(nav.status).toBe(404)
    const html = await nav.text()
    expect(html).toContain('<h1>Page not found</h1>')
    expect(html).toContain('<meta name="robots" content="noindex">')
  })
})

describe('one port: admin SPA and API keep their own answers', () => {
  it('serves the admin SPA under /admin with its static CSP', async () => {
    const app = makeApp()
    for (const path of ['/admin', '/admin/posts/1/edit']) {
      const response = await app.fetch(path, { headers: HTML })
      expect(response.status).toBe(200)
      expect(await response.text()).toBe(ADMIN_HTML)
      expect(response.headers.get('content-security-policy')).toContain("script-src 'self';")
    }
  })

  it('an unknown API path stays problem+json, even for a browser navigation', async () => {
    const app = makeApp()
    const response = await app.fetch('/api/nope', { headers: HTML })
    expect(response.status).toBe(404)
    expect(response.headers.get('content-type')).toBe('application/problem+json')
  })

  it('the API and the page read the same rows through the same policy', async () => {
    const app = makeApp()
    const api = (await (await app.fetch('/api/posts')).json()) as { data: { slug: string }[] }
    const page = (await (await app.fetch('/blog', { headers: VISIT })).json()) as {
      props: { posts: { slug: string }[] }
    }
    expect(page.props.posts.map((p) => p.slug)).toEqual(api.data.map((p) => p.slug))
  })

  it('a non-HTML request to an unknown path is problem+json', async () => {
    const app = makeApp()
    const response = await app.fetch('/nope', { headers: { accept: 'application/json' } })
    expect(response.headers.get('content-type')).toBe('application/problem+json')
  })
})

describe('serialising the page object', () => {
  it('cannot break out of the script element, and parses back to the same value', () => {
    const value = { t: '</script><script>alert(1)</script><!--', u: 'a\u2028b\u2029c', amp: '&' }
    const text = serializeForScript(value)
    expect(text).not.toContain('<')
    expect(text).not.toContain('>')
    expect(text).not.toContain('\u2028')
    expect(JSON.parse(text)).toEqual(value)
  })

  it('fuzz: 5,000 random strings never contain a raw <, >, &, U+2028/9, and always round-trip', () => {
    // Characters that matter for breaking out of HTML/JS, plus random code points.
    const alphabet = ['<', '>', '&', '/', '!', '-', '"', "'", '\\', '\u2028', '\u2029', '\u0000', 's', 'c', 'r', 'i', 'p', 't']
    let seed = 22
    const random = (n: number): number => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648
      return seed % n
    }
    for (let i = 0; i < 5000; i += 1) {
      let text = ''
      const length = random(40)
      for (let j = 0; j < length; j += 1)
        text += random(4) === 0 ? String.fromCodePoint(random(0x2_ffff)) : (alphabet[random(alphabet.length)] ?? '')
      const out = serializeForScript({ text })
      expect(out).not.toMatch(/[<>&\u2028\u2029]/)
      expect((JSON.parse(out) as { text: string }).text).toBe(text)
    }
  })

  it('refuses a value JSON cannot represent', () => {
    expect(() => serializeForScript(undefined)).toThrow(/not JSON-serialisable/)
  })

  it('a hostile post title renders escaped in the body and the head, and inert in the JSON', async () => {
    const app = makeApp()
    const html = await (await app.fetch('/blog/xss', { headers: HTML })).text()
    expect(html).not.toContain('<script>alert(1)</script>')
    expect(html).toContain('<title>Tricky &lt;/script&gt;&lt;script&gt;alert(1)&lt;/script&gt;</title>')
    const page = embeddedPage(html) as { props: { post: { title: string } } }
    expect(page.props.post.title).toBe('Tricky </script><script>alert(1)</script>')
  })
})
