// The eager page registry (server, prerender, tests): every page loaded up front.
import type { PageResolver } from '../src/client/router.tsx'
import { component, NAME, type PageModule, pageName } from './pages.ts'

/** The eager resolver (server, prerender, tests). */
export function eagerResolver(): PageResolver {
  const modules = import.meta.glob<PageModule>('./pages/**/*.tsx', { eager: true })
  const byName = new Map(Object.entries(modules).map(([path, mod]) => [pageName(path), mod]))
  return (name) => {
    if (!NAME.test(name)) throw new Error(`Invalid page name "${name}".`)
    return component(name, byName.get(name))
  }
}
