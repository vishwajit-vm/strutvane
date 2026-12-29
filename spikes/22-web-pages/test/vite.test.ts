/**
 * The real toolchain, end to end on one port:
 *
 * - **dev**: the project's Vite in middleware mode on the app's HTTP server; pages are loaded
 *   through Vite's SSR module runner on each request, so an edited page shows on the next
 *   request without a restart; Vite serves the client modules and HMR on the same port.
 * - **build**: `vite build` (client, with manifest) + `vite build --ssr` (server entry); the
 *   server imports the SSR bundle, names the hashed assets from the manifest, serves them.
 * - **prerender**: static HTML for public pages from the same bundle, with no inline script.
 *
 * Timings are written to `.tmp/results.json` for REPORT.md.
 */
import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build, createServer as createViteServer, isRunnableDevEnvironment, type ViteDevServer } from 'vite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { devPathGuard } from '../src/server/dev-guard.ts'
import { nodeListener } from '../src/server/node-adapter.ts'
import type { PageAssets } from '../src/server/render.tsx'
import { staticAssets } from '../src/server/static.ts'

type EntryModule = typeof import('../server/entry-server.ts')

const ROOT = resolve(import.meta.dirname, '..')
const SITE = join(ROOT, 'app')
const ENTRY = join(ROOT, 'server', 'entry-server.ts')
/** The folders the browser may load from in dev: the site, the kit's client half, node_modules. */
const CLIENT_DIRS = [SITE, join(ROOT, 'src', 'client'), join(ROOT, 'src', 'shared'), join(ROOT, 'node_modules')]
const TMP = join(ROOT, '.tmp')
const RESULTS = join(TMP, 'results.json')
const results: Record<string, unknown> = {}

function listen(server: Server): Promise<string> {
  return new Promise((done) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo
      done(`http://127.0.0.1:${port}`)
    })
  })
}

function close(server: Server): Promise<void> {
  return new Promise((done) => {
    server.closeAllConnections()
    server.close(() => done())
  })
}

function percentile(sorted: readonly number[], p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] ?? Number.NaN
}

async function timeRequests(url: string, count: number): Promise<{ p50: number; p95: number; rps: number }> {
  const times: number[] = []
  const started = performance.now()
  for (let i = 0; i < count; i += 1) {
    const t0 = performance.now()
    const response = await fetch(url, { headers: { accept: 'text/html' } })
    await response.text()
    times.push(performance.now() - t0)
  }
  const total = performance.now() - started
  times.sort((a, b) => a - b)
  const round = (n: number): number => Math.round(n * 100) / 100
  return { p50: round(percentile(times, 50)), p95: round(percentile(times, 95)), rps: Math.round((count / total) * 1000) }
}

afterAll(async () => {
  await mkdir(TMP, { recursive: true })
  let previous: Record<string, unknown> = {}
  try {
    previous = JSON.parse(await readFile(RESULTS, 'utf8')) as Record<string, unknown>
  } catch {
    // first run
  }
  await writeFile(RESULTS, `${JSON.stringify({ ...previous, ...results }, null, 2)}\n`)
})

describe('dev: Vite middleware mode on the app port', () => {
  let vite: ViteDevServer
  let http: Server
  let base: string
  const probe = join(SITE, 'pages', 'hmr-probe.tsx')
  const errors: unknown[] = []

  beforeAll(async () => {
    const t0 = performance.now()
    http = createServer()
    // What `node strut dev` would pass (the framework's devUiServerOptions, extended): the site
    // root plus the client half of the page kit and node_modules are the only readable folders.
    vite = await createViteServer({
      configFile: join(ROOT, 'vite.config.ts'),
      appType: 'custom',
      logLevel: 'silent',
      server: {
        middlewareMode: true,
        hmr: { server: http },
        fs: { strict: true, allow: CLIENT_DIRS },
      },
    })
    const ssr = vite.environments['ssr']
    if (ssr === undefined || !isRunnableDevEnvironment(ssr)) throw new Error('No runnable SSR environment.')
    const runner = ssr.runner
    const load = async (): Promise<EntryModule> => (await runner.import(ENTRY)) as EntryModule
    const first = await load()
    const sessions = new first.SessionStore()
    const assets: PageAssets = { scripts: ['/@vite/client', '/client.tsx'], styles: ['/design.css'], reactRefreshPreamble: true }
    http.on(
      'request',
      nodeListener({
        origin: 'http://localhost:3000',
        vite: vite.middlewares,
        viteAllows: devPathGuard(SITE, CLIENT_DIRS.slice(1)),
        onError: (error) => errors.push(error),
        fetch: async (request) => {
          // A fresh module graph view per request: an edited page is picked up at once.
          const m = await load()
          const app = m.createWebApp({
            resolve: m.eagerResolver(),
            layout: m.SiteLayout,
            assets,
            version: 'dev',
            sessions,
            adminIndexHtml: '<!doctype html><title>Admin</title>',
            tenantFor: () => 'acme',
            routes: (web, kit) => {
              m.webRoutes(web, kit)
              web.get('/__probe', (c) => kit.page(c, 'hmr-probe', {}, { title: 'probe' }))
            },
            api: m.apiRoutes,
            onError: (error) => errors.push(error),
            dev: true,
          })
          return app.fetch(request)
        },
      }),
    )
    base = await listen(http)
    results['devStartMs'] = Math.round(performance.now() - t0)
  })

  afterAll(async () => {
    await rm(probe, { force: true })
    await vite?.close()
    if (http !== undefined) await close(http)
  })

  it('renders a page through the SSR module runner, with the dev preamble and Vite client', async () => {
    const t0 = performance.now()
    const response = await fetch(`${base}/blog/hello-world`, { headers: { accept: 'text/html' } })
    const html = await response.text()
    results['devFirstRenderMs'] = Math.round(performance.now() - t0)
    expect(response.status).toBe(200)
    expect(html).toContain('<h1>Hello world</h1>')
    expect(html).toContain('import RefreshRuntime from "/@react-refresh"')
    expect(html).toContain('<script type="module" src="/@vite/client"')
    expect(errors).toEqual([])
  })

  it('serves the client entry, the Vite client and React Refresh on the same port', async () => {
    for (const path of ['/client.tsx', '/pages/home.tsx', '/@vite/client', '/@react-refresh']) {
      const response = await fetch(`${base}${path}`)
      expect(response.status, path).toBe(200)
      expect(response.headers.get('content-type') ?? '', path).toContain('javascript')
      await response.text()
    }
  })

  it('an edited page shows on the next request, without a restart', async () => {
    const page = (text: string): string =>
      `export default function Probe() { return <p id="probe">${text}</p> }\n`
    await writeFile(probe, page('version one'))
    const read = async (): Promise<string> => (await fetch(`${base}/__probe`, { headers: { accept: 'text/html' } })).text()
    const waitFor = async (text: string): Promise<number> => {
      const t0 = performance.now()
      for (let i = 0; i < 200; i += 1) {
        if ((await read()).includes(text)) return Math.round(performance.now() - t0)
        await new Promise((r) => setTimeout(r, 100))
      }
      throw new Error(`Never saw "${text}"`)
    }
    await waitFor('version one')
    // Let the watcher settle after the file was created (a create and a change within the same
    // few ms can reach Windows' fs.watch as one event; one full-suite run in four missed it).
    await new Promise((r) => setTimeout(r, 300))
    await writeFile(probe, page('version two'))
    results['devEditVisibleMs'] = await waitFor('version two')
  })

  it('warm dev SSR latency', async () => {
    await fetch(`${base}/blog`, { headers: { accept: 'text/html' } }).then((r) => r.text())
    results['devSsr'] = await timeRequests(`${base}/blog`, 50)
  })

  it('never serves server-only files, config or .env in dev (any spelling)', async () => {
    const abs = ROOT.replaceAll('\\', '/')
    const paths = [
      '/server/routes.ts',
      '/../server/routes.ts',
      '/%2e%2e/server/routes.ts',
      `/@fs/${abs}/server/routes.ts`,
      `/@fs/${abs}/server/routes.ts?raw`,
      `/@fs/${abs}/server/routes.ts?import`,
      `/@fs/${abs}/src/server/session.ts`,
      `/@fs/${abs}/package.json`,
      `/@fs/${abs}/.env`,
      '/.env',
      `/@fs/${abs}/vite.config.ts?raw`,
    ]
    const statuses: Record<string, number> = {}
    for (const path of paths) {
      const response = await fetch(`${base}${path}`)
      const body = await response.text()
      statuses[path.replace(abs, '<root>')] = response.status
      expect(body, path).not.toContain('webRoutes')
      expect(body, path).not.toContain('timingSafeEqual')
      expect(response.status, path).not.toBe(200)
    }
    results['devServerOnlyStatuses'] = statuses
  })

  it('records finding F3: without the guard, Vite itself serves a server module the SSR runner loaded', async () => {
    const abs = ROOT.replaceAll('\\', '/')
    const raw = createServer((req, res) => vite.middlewares(req, res, () => {
      res.writeHead(404)
      res.end()
    }))
    const rawBase = await listen(raw)
    try {
      const response = await fetch(`${rawBase}/@fs/${abs}/server/routes.ts`)
      const body = await response.text()
      results['f3ViteAloneStatus'] = response.status
      results['f3ViteAloneLeaksSource'] = body.includes('webRoutes')
      expect([200, 403, 404]).toContain(response.status)
    } finally {
      await close(raw)
    }
  })
})

describe('production: client + SSR build, served on one port', () => {
  const out = join(TMP, 'dist')
  let http: Server
  let base: string
  let entry: EntryModule
  let assets: PageAssets
  let version: string

  beforeAll(async () => {
    await rm(out, { recursive: true, force: true })
    const t0 = performance.now()
    await build({
      configFile: join(ROOT, 'vite.config.ts'),
      logLevel: 'silent',
      build: { outDir: join(out, 'client'), emptyOutDir: true },
    })
    const t1 = performance.now()
    await build({
      configFile: join(ROOT, 'vite.config.ts'),
      logLevel: 'silent',
      build: { ssr: ENTRY, outDir: join(out, 'server'), emptyOutDir: true, manifest: false },
    })
    const t2 = performance.now()
    results['buildClientMs'] = Math.round(t1 - t0)
    results['buildServerMs'] = Math.round(t2 - t1)

    const manifestText = await readFile(join(out, 'client', '.vite', 'manifest.json'), 'utf8')
    const manifest = JSON.parse(manifestText) as Record<string, { file: string; css?: string[] }>
    const client = manifest['client.tsx']
    if (client === undefined) throw new Error('No client entry in the manifest.')
    assets = { scripts: [`/${client.file}`], styles: (client.css ?? []).map((f) => `/${f}`) }
    version = createHash('sha256').update(manifestText).digest('hex').slice(0, 12)
    const serverFile = (await readdir(join(out, 'server'))).find((f) => f.startsWith('entry-server'))
    if (serverFile === undefined) throw new Error('No SSR bundle.')
    entry = (await import(pathToFileURL(join(out, 'server', serverFile)).href)) as EntryModule

    const sessions = new entry.SessionStore()
    const app = entry.createWebApp({
      resolve: entry.eagerResolver(),
      layout: entry.SiteLayout,
      assets,
      version,
      sessions,
      adminIndexHtml: '<!doctype html><title>Admin</title>',
      tenantFor: () => 'acme',
      routes: entry.webRoutes,
      api: entry.apiRoutes,
      onError: () => {},
    })
    const files = staticAssets(join(out, 'client'))
    http = createServer(
      nodeListener({
        origin: 'http://localhost:3000',
        onError: () => {},
        fetch: async (request) => (await files(new URL(request.url).pathname)) ?? app.fetch(request),
      }),
    )
    base = await listen(http)
  })

  afterAll(async () => {
    if (http !== undefined) await close(http)
  })

  it('serves SSR pages that name the hashed client entry and CSS', async () => {
    const html = await (await fetch(`${base}/`, { headers: { accept: 'text/html' } })).text()
    expect(html).toContain('<h1>Welcome to Acme</h1>')
    expect(assets.scripts[0]).toMatch(/^\/assets\/client-[\w-]+\.js$/)
    expect(html).toContain(`src="${assets.scripts[0]}"`)
    expect(assets.styles.length).toBe(1)
    expect(html).toContain(`href="${assets.styles[0]}"`)
    expect(html).toContain(`"version":"${version}"`)
  })

  it('serves the hashed assets as immutable, and refuses traversal', async () => {
    const js = await fetch(`${base}${assets.scripts[0]}`)
    expect(js.status).toBe(200)
    expect(js.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
    await js.text()
    const traversal = await fetch(`${base}/assets/..%2F..%2Fpackage.json`, { headers: { accept: 'application/json' } })
    expect(traversal.status).toBe(404)
    await traversal.text()
  })

  it('splits the client per page, and the client bundle holds no server-only data', async () => {
    const files = await readdir(join(out, 'client', 'assets'))
    const js = files.filter((f) => f.endsWith('.js'))
    results['clientChunks'] = js.length
    // One chunk per page file at least (11 pages incl. errors), plus the entry.
    expect(js.length).toBeGreaterThanOrEqual(10)
    let total = 0
    for (const f of js) {
      const text = await readFile(join(out, 'client', 'assets', f), 'utf8')
      total += text.length
      expect(text, f).not.toContain('notes for p')
      expect(text, f).not.toContain('draftNotes')
      expect(text, f).not.toContain('timingSafeEqual')
    }
    results['clientJsBytes'] = total
  })

  it('production SSR latency over real HTTP', async () => {
    await fetch(`${base}/blog/hello-world`).then((r) => r.text())
    results['prodSsr'] = await timeRequests(`${base}/blog/hello-world`, 300)
  })

  it('prerenders public pages to static HTML with no inline script and no session token', async () => {
    const pages = [
      { path: '/', component: 'home', props: { headline: 'Welcome to Acme' }, title: 'Acme' },
      { path: '/blog/hello-world', component: 'blog/show', props: { post: { slug: 'hello-world', title: 'Hello world', body: 'First post.' } }, title: 'Hello world' },
    ]
    const dir = join(out, 'static')
    await mkdir(dir, { recursive: true })
    const t0 = performance.now()
    for (const p of pages) {
      const html = await entry.renderDocumentToString({
        page: { component: p.component, props: { ...p.props, auth: { user: null } }, url: p.path, version, head: { title: p.title } },
        resolve: entry.eagerResolver(),
        layout: entry.SiteLayout,
        assets,
        nonce: undefined,
        waitForAll: true,
        lang: 'en',
        onError: (error) => {
          throw error
        },
      })
      expect(html).toContain(`<title>${p.title}</title>`)
      expect(html).not.toContain('nonce=')
      expect(html).not.toContain('csrfToken')
      const inline = [...html.matchAll(/<script([^>]*)>([^<]+)<\/script>/g)].filter(
        ([, attrs]) => attrs?.includes('application/json') !== true,
      )
      expect(inline).toEqual([])
      await writeFile(join(dir, `${p.path === '/' ? 'index' : p.path.slice(1).replaceAll('/', '-')}.html`), html)
    }
    results['prerenderMsPerPage'] = Math.round(((performance.now() - t0) / pages.length) * 100) / 100
  })
})
