/**
 * Server rendering of one page object to an HTML document (RFC-0043 §5.4).
 *
 * - React 19 `renderToReadableStream`: the head goes out at once, the body streams; crawlers (and
 *   prerendering) wait for `allReady` so they get the whole page.
 * - The page object travels in a `type="application/json"` script, which the CSP does not treat as
 *   script, and the client entry is an external module from the same origin. So a fully rendered
 *   page (crawlers, prerender) has **no inline executable script** and needs no nonce. When a
 *   `Suspense` part resolves after the shell, React streams small inline scripts to put it in
 *   place: those carry the response's nonce (`nonce` option). `node strut dev` adds one more
 *   inline module (Vite's React Refresh preamble), also with the nonce.
 * - The head (`<title>`, description, canonical, robots) is built from plain strings, escaped
 *   here; it is the same data the client uses to update `document.title` after a visit.
 *
 * @module
 */
import { renderToReadableStream } from 'react-dom/server'
import { type LayoutComponent, PageApp, type PageResolver } from '../client/router.tsx'
import type { PageObject } from '../shared/protocol.ts'
import { escapeHtml, serializeForScript } from '../shared/serialize.ts'

/** The client build's files for the `<head>` and the end of `<body>`. */
export interface PageAssets {
  /** External module scripts, e.g. `/assets/client-1a2b.js` (or `/@vite/client` in dev). */
  readonly scripts: readonly string[]
  readonly styles: readonly string[]
  /** `node strut dev` only: emit Vite's React Refresh preamble (inline, with the nonce). */
  readonly reactRefreshPreamble?: boolean
}

/** What {@link renderDocument} needs. */
export interface RenderInput {
  readonly page: PageObject
  readonly resolve: PageResolver
  readonly layout: LayoutComponent
  readonly assets: PageAssets
  readonly nonce: string | undefined
  /** Wait for the whole tree (crawlers, prerender) instead of streaming. */
  readonly waitForAll: boolean
  readonly lang: string
  /** Where render errors go (the framework's logger; never the response). */
  readonly onError: (error: unknown) => void
  /**
   * Abort rendering after this many ms (default 10 000): pending `Suspense` parts are given up
   * (React sends their fallbacks and lets the client finish them), so a never-resolving data call
   * cannot hold a request, or force full buffering for a bot, forever.
   */
  readonly timeoutMs?: number
}

const encoder = new TextEncoder()

/** The `<head>` and the opening of `<body>`. */
function documentStart(input: RenderInput): string {
  const { head } = input.page
  const nonceAttr = input.nonce === undefined ? '' : ` nonce="${escapeHtml(input.nonce)}"`
  const parts = [
    '<!doctype html>',
    `<html lang="${escapeHtml(input.lang)}">`,
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtml(head.title)}</title>`,
  ]
  if (head.description !== undefined)
    parts.push(`<meta name="description" content="${escapeHtml(head.description)}">`)
  if (head.canonical !== undefined)
    parts.push(`<link rel="canonical" href="${escapeHtml(head.canonical)}">`)
  if (head.robots === 'noindex') parts.push('<meta name="robots" content="noindex">')
  for (const href of input.assets.styles)
    parts.push(`<link rel="stylesheet" href="${escapeHtml(href)}">`)
  if (input.assets.reactRefreshPreamble === true)
    parts.push(
      `<script type="module"${nonceAttr}>import RefreshRuntime from "/@react-refresh";` +
        'RefreshRuntime.injectIntoGlobalHook(window);window.$RefreshReg$=()=>{};' +
        'window.$RefreshSig$=()=>(type)=>type;window.__vite_plugin_react_preamble_installed__=true</script>',
    )
  parts.push('</head>', '<body>', '<div id="app">')
  return parts.join('')
}

/** The page object and the client scripts, then the end of the document. */
function documentEnd(input: RenderInput): string {
  const nonceAttr = input.nonce === undefined ? '' : ` nonce="${escapeHtml(input.nonce)}"`
  const scripts = input.assets.scripts
    .map((src) => `<script type="module" src="${escapeHtml(src)}"${nonceAttr}></script>`)
    .join('')
  return (
    '</div>' +
    `<script type="application/json" id="sv-page">${serializeForScript(input.page)}</script>` +
    scripts +
    '</body></html>'
  )
}

/**
 * Render a page object to a streamed HTML document.
 *
 * Failure scenarios: an unknown component name, or an error thrown while rendering the shell,
 * rejects (the caller answers 500 with the generic error page); an error inside a `Suspense`
 * boundary is reported to `onError` and React finishes that part on the client.
 */
export async function renderDocument(input: RenderInput): Promise<ReadableStream<Uint8Array>> {
  const Component = await input.resolve(input.page.component)
  const tree = (
    <PageApp
      initial={input.page}
      initialComponent={Component}
      resolve={input.resolve}
      layout={input.layout}
    />
  )
  const abort = new AbortController()
  const timer = setTimeout(
    () => abort.abort(new Error(`Render of "${input.page.component}" timed out`)),
    input.timeoutMs ?? 10_000,
  )
  let body: Awaited<ReturnType<typeof renderToReadableStream>>
  try {
    body = await renderToReadableStream(tree, {
      ...(input.nonce === undefined ? {} : { nonce: input.nonce }),
      onError: input.onError,
      signal: abort.signal,
    })
    if (input.waitForAll) await body.allReady
  } catch (error) {
    clearTimeout(timer)
    throw error
  }
  const start = encoder.encode(documentStart(input))
  const end = encoder.encode(documentEnd(input))
  const reader = body.getReader()
  let phase: 'start' | 'body' | 'done' = 'start'
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (phase === 'start') {
        controller.enqueue(start)
        phase = 'body'
        return
      }
      if (phase === 'done') return
      const chunk = await reader.read()
      if (chunk.done) {
        clearTimeout(timer)
        controller.enqueue(end)
        controller.close()
        phase = 'done'
        return
      }
      controller.enqueue(chunk.value)
    },
    async cancel(reason) {
      // The client went away: stop React's work too, so nothing renders for nobody.
      clearTimeout(timer)
      abort.abort(reason)
      await reader.cancel(reason)
    },
  })
}

/** Render a whole document to a string (prerendering and tests). */
export async function renderDocumentToString(input: RenderInput): Promise<string> {
  const stream = await renderDocument({ ...input, waitForAll: true })
  return new Response(stream).text()
}
