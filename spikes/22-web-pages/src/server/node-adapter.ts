/**
 * A minimal Node `http` adapter for the spike (the framework has its own, `runtime/serve.ts`):
 * Node request → web `Request`, web `Response` → Node response, with streaming both ways and
 * every `Set-Cookie` kept. In development, the app answers first; a request no route matched
 * and that is not a page navigation comes back marked with `FALLTHROUGH_HEADER` and goes to
 * Vite's middleware (the framework does the same with its UI fallthrough header), so a route
 * always wins and Vite only sees what the app left.
 *
 * @module
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { Readable } from 'node:stream'
import type { ReadableStream as NodeWebStream } from 'node:stream/web'
import { FALLTHROUGH_HEADER } from './web.ts'

/** Connect-style middleware (Vite's `server.middlewares`). */
export type NodeMiddleware = (
  req: IncomingMessage,
  res: ServerResponse,
  next: (error?: unknown) => void,
) => void

/** Convert a Node request to a web `Request`. */
export function toRequest(req: IncomingMessage, origin: string): Request {
  const headers = new Headers()
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined) continue
    for (const v of Array.isArray(value) ? value : [value]) headers.append(name, v)
  }
  const method = req.method ?? 'GET'
  const hasBody = method !== 'GET' && method !== 'HEAD'
  return new Request(new URL(req.url ?? '/', origin), {
    method,
    headers,
    ...(hasBody ? { body: Readable.toWeb(req) as ReadableStream<Uint8Array>, duplex: 'half' } : {}),
  })
}

/** Write a web `Response` to a Node response (streams the body). */
export async function sendResponse(res: ServerResponse, response: Response): Promise<void> {
  const headers: Record<string, string | string[]> = {}
  response.headers.forEach((value, name) => {
    if (name !== 'set-cookie') headers[name] = value
  })
  const cookies = response.headers.getSetCookie()
  if (cookies.length > 0) headers['set-cookie'] = cookies
  res.writeHead(response.status, headers)
  if (response.body === null) {
    res.end()
    return
  }
  const body = Readable.fromWeb(response.body as NodeWebStream<Uint8Array>)
  await new Promise<void>((resolve, reject) => {
    body.on('error', reject)
    res.on('close', () => {
      body.destroy()
      resolve()
    })
    body.pipe(res)
  })
}

/** Build a Node request listener around a fetch handler. */
export function nodeListener(options: {
  readonly origin: string
  readonly fetch: (request: Request) => Promise<Response>
  readonly vite?: NodeMiddleware
  /** Which fallthrough requests Vite may see (see dev-guard.ts); the rest are 404. */
  readonly viteAllows?: (url: string) => boolean
  readonly onError: (error: unknown) => void
}): (req: IncomingMessage, res: ServerResponse) => void {
  return (req, res) => {
    const fail = (error: unknown): void => {
      options.onError(error)
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain' })
      res.end('Server error')
    }
    const run = async (): Promise<void> => {
      const response = await options.fetch(toRequest(req, options.origin))
      const vite = options.vite
      if (vite !== undefined && response.headers.has(FALLTHROUGH_HEADER)) {
        if (options.viteAllows !== undefined && !options.viteAllows(req.url ?? '/')) {
          res.writeHead(404, { 'content-type': 'text/plain' })
          res.end('Not found')
          return
        }
        vite(req, res, (error) => {
          if (error !== undefined) fail(error)
          else {
            res.writeHead(404, { 'content-type': 'text/plain' })
            res.end('Not found')
          }
        })
        return
      }
      await sendResponse(res, response)
    }
    run().catch(fail)
  }
}
