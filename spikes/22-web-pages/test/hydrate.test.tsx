// @vitest-environment jsdom
/**
 * The server HTML hydrates without a single mismatch, becomes interactive, and in-app visits swap
 * pages through the JSON protocol (the server answering is the real one-port app).
 */
import { act } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { SiteLayout } from '../app/layout.tsx'
import { eagerResolver } from '../app/pages.server.ts'
import { boot, readPageObject } from '../src/client/boot.tsx'
import type { VisitDeps } from '../src/client/router.tsx'
import { HTML, makeApp } from './support.ts'

declare global {
  // React's flag for act() environments.
  var IS_REACT_ACT_ENVIRONMENT: boolean
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

/** Load a server-rendered document into jsdom's `document`. */
async function loadPage(app: ReturnType<typeof makeApp>, path: string): Promise<void> {
  const html = await (await app.fetch(path, { headers: HTML })).text()
  const parsed = new DOMParser().parseFromString(html, 'text/html')
  document.head.innerHTML = parsed.head.innerHTML
  document.body.innerHTML = parsed.body.innerHTML
}

function depsFor(app: ReturnType<typeof makeApp>, log: string[]): VisitDeps {
  return {
    fetch: async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      log.push(`fetch ${init?.method ?? 'GET'} ${url}`)
      return app.fetch(url, init ?? {})
    },
    hardNavigate: (url) => log.push(`hard ${url}`),
    pushState: (url) => log.push(`push ${url}`),
  }
}

afterEach(() => {
  document.head.innerHTML = ''
  document.body.innerHTML = ''
})

describe('hydration', () => {
  it('hydrates every public page with zero recoverable errors', async () => {
    const app = makeApp()
    for (const path of ['/', '/blog', '/blog/hello-world', '/blog/xss', '/contact', '/nope']) {
      await loadPage(app, path)
      const mismatches: unknown[] = []
      const root = await act(async () =>
        boot({
          document,
          resolve: eagerResolver(),
          layout: SiteLayout,
          deps: depsFor(app, []),
          onRecoverableError: (error) => mismatches.push(error),
        }),
      )
      expect(mismatches, path).toEqual([])
      act(() => root.unmount())
    }
  })

  it('the hydrated island is interactive', async () => {
    const app = makeApp()
    await loadPage(app, '/')
    const root = await act(async () =>
      boot({ document, resolve: eagerResolver(), layout: SiteLayout, deps: depsFor(app, []) }),
    )
    const button = document.querySelector('button')
    expect(button?.textContent).toBe('Clicked 0 times')
    await act(async () => button?.click())
    expect(button?.textContent).toBe('Clicked 1 times')
    act(() => root.unmount())
  })

  it('a link click is an in-app visit: JSON fetch, new page, history entry, title', async () => {
    const app = makeApp()
    await loadPage(app, '/')
    const log: string[] = []
    const root = await act(async () =>
      boot({ document, resolve: eagerResolver(), layout: SiteLayout, deps: depsFor(app, log) }),
    )
    const blogLink = [...document.querySelectorAll('a')].find((a) => a.textContent === 'Blog')
    await act(async () => {
      blogLink?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }))
    })
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    expect(log).toEqual(['fetch GET /blog', 'push /blog'])
    expect(document.querySelector('h1')?.textContent).toBe('Blog')
    expect(document.title).toBe('Blog')
    act(() => root.unmount())
  })

  it('a stale asset version turns the visit into a full page load', async () => {
    const server = makeApp({ version: 'v2' })
    const booted = makeApp({ version: 'v1' })
    await loadPage(booted, '/')
    const log: string[] = []
    const root = await act(async () =>
      boot({ document, resolve: eagerResolver(), layout: SiteLayout, deps: depsFor(server, log) }),
    )
    const blogLink = [...document.querySelectorAll('a')].find((a) => a.textContent === 'Blog')
    await act(async () => {
      blogLink?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }))
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    expect(log).toEqual(['fetch GET /blog', 'hard /blog'])
    act(() => root.unmount())
  })

  it('refuses a document without a page object, with a message that says why', () => {
    document.body.innerHTML = '<div id="app"></div>'
    expect(() => readPageObject(document)).toThrow(/No <script id="sv-page">/)
    document.body.innerHTML = '<script type="application/json" id="sv-page">{"component":1}</script>'
    expect(() => readPageObject(document)).toThrow(/malformed/)
  })
})
