/**
 * Which requests `node strut dev` may hand to Vite (RFC-0045 §5.7).
 *
 * **Spike finding F3:** Vite's own `server.fs.allow` is not enough. Once the SSR module runner has
 * loaded a server-only module (the routes, the loaders), Vite's dev server answers
 * `/@fs/<abs>/server/routes.ts` with that module's source even though its folder is outside
 * `fs.allow` (status 200, Vite 8.3.8). So the framework filters **before** Vite: a request reaches
 * Vite only if it is one of Vite's own endpoints, or names a file inside the site root or an
 * allowed client folder (the page kit's browser half, `node_modules`). Everything else is a 404.
 *
 * @module
 */
import { isAbsolute, relative, resolve } from 'node:path'

/** Vite's own virtual endpoints (no file behind them). */
const VITE_ENDPOINTS = ['/@vite/client', '/@vite/env', '/@react-refresh', '/@id/__x00__']

function inside(file: string, dir: string): boolean {
  const rel = relative(dir, file)
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

/**
 * Build the guard.
 *
 * @param root - the site's Vite root (`resources/site`)
 * @param allow - more folders whose files the browser may load (absolute paths)
 */
export function devPathGuard(root: string, allow: readonly string[]): (url: string) => boolean {
  const dirs = [resolve(root), ...allow.map((dir) => resolve(dir))]
  return (url) => {
    const pathname = url.split(/[?#]/, 1)[0] ?? ''
    let decoded: string
    try {
      decoded = decodeURIComponent(pathname)
    } catch {
      return false
    }
    if (decoded.includes('\0')) return false
    if (VITE_ENDPOINTS.some((endpoint) => decoded === endpoint || decoded.startsWith(`${endpoint}/`)))
      return true
    // Dot-files (.env, .git) never, wherever they are.
    if (decoded.split(/[\\/]/).some((segment) => segment.startsWith('.') && segment !== '.' && segment !== '..'))
      return false
    const file = decoded.startsWith('/@fs/')
      ? resolve(decoded.slice('/@fs/'.length))
      : resolve(root, `.${decoded.startsWith('/') ? decoded : `/${decoded}`}`)
    return dirs.some((dir) => inside(file, dir))
  }
}
