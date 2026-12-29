/**
 * Serving the site's built client files (`/assets/*`): hashed names, so cached for a year as
 * `immutable`; paths are resolved and must stay inside the folder. The framework's hardened
 * handler (`http/static-files.ts`) does more (Windows aliases, fixed content-type table); this is
 * the spike's minimum.
 *
 * @module
 */
import { readFile } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'

const TYPES: Readonly<Record<string, string>> = {
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.map': 'application/json',
}

/** A handler for `/assets/*` under `root`, or `undefined` when no such file exists. */
export function staticAssets(root: string): (pathname: string) => Promise<Response | undefined> {
  const base = resolve(root)
  return async (pathname) => {
    if (!pathname.startsWith('/assets/')) return undefined
    let decoded: string
    try {
      decoded = decodeURIComponent(pathname)
    } catch {
      return undefined
    }
    if (decoded.includes('\0') || decoded.includes('\\')) return undefined
    const file = resolve(base, `.${decoded}`)
    if (!file.startsWith(base + sep)) return undefined
    try {
      const body = await readFile(file)
      return new Response(body, {
        headers: {
          'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
          'cache-control': 'public, max-age=31536000, immutable',
          'x-content-type-options': 'nosniff',
        },
      })
    } catch {
      return undefined
    }
  }
}
