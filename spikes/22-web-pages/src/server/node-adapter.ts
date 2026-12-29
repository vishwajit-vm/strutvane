/**
 * A minimal Node `http` adapter for the spike (the framework has its own, `runtime/serve.ts`):
 * Node request → web `Request`, web `Response` → Node response, with streaming both ways and
 * every `Set-Cookie` kept. In development, requests for Vite's own paths go to Vite's
 * middleware first (the framework does this with its UI fallthrough header).
 *
 * @module
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { Readable } from 'node:stream'
import type { ReadableStream as NodeWebStream } from 'node:stream/web'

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

/** Paths Vite answers itself in development. */
const VITE_PATHS = ['/@vite/', '/@react-refresh', '/@fs/', '/@id/', '/node_modules/', '/app/', '/src/']

/** Build a Node request listener around a fetch handler. */
export function nodeListener(options: {
  readonly origin: string
  readonly fetch: (request: Request) => Promise<Response>
  readonly vite?: NodeMiddleware
  readonly onError: (error: unknown) => void
}): (req: IncomingMessage, res: ServerResponse) => void {
  return (req, res) => {
    const path = req.url ?? '/'
    const run = async (): Promise<void> => {
      await sendResponse(res, await options.fetch(toRequest(req, options.origin)))
    }
    const fail = (error: unknown): void => {
      options.onError(error)
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain' })
      res.end('Server error')
    }
    if (options.vite !== undefined && VITE_PATHS.some((p) => path.startsWith(p))) {
      options.vite(req, res, (error) => {
        if (error !== undefined) fail(error)
        else run().catch(fail)
      })
      return
    }
    run().catch(fail)
  }
}
