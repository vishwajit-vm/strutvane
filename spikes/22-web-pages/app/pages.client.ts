// The lazy page registry (browser): one chunk per page, loaded on first visit.
import type { PageComponent, PageResolver } from '../src/client/router.tsx'
import { component, NAME, type PageModule, pageName } from './pages.ts'

/** The lazy resolver (browser): one chunk per page, loaded on first use and then cached. */
export function lazyResolver(): PageResolver {
  const loaders = import.meta.glob<PageModule>('./pages/**/*.tsx')
  const byName = new Map(Object.entries(loaders).map(([path, load]) => [pageName(path), load]))
  const cache = new Map<string, PageComponent>()
  return async (name) => {
    if (!NAME.test(name)) throw new Error(`Invalid page name "${name}".`)
    const cached = cache.get(name)
    if (cached !== undefined) return cached
    const load = byName.get(name)
    const resolved = component(name, load === undefined ? undefined : await load())
    cache.set(name, resolved)
    return resolved
  }
}
