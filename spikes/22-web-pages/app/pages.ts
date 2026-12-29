// The page registry: `app/pages/<name>.tsx` → component `<name>`. Built from the folder by Vite
// (`import.meta.glob`), so adding a file adds a page and there is no list to keep in sync.
// The server loads every page eagerly; the browser loads each page's chunk on first visit.
import type { PageComponent, PageResolver } from '../src/client/router.tsx'

interface PageModule {
  readonly default: unknown
}

/** `./pages/blog/show.tsx` → `blog/show`. */
export function pageName(path: string): string {
  return path.replace(/^\.\/pages\//, '').replace(/\.tsx$/, '')
}

/** Only names that are paths of lowercase segments: never `../x`, never a URL. */
const NAME = /^[a-z0-9-]+(\/[a-z0-9-]+)*$/

function component(name: string, module: PageModule | undefined): PageComponent {
  if (module === undefined || typeof module.default !== 'function')
    throw new Error(`No page "${name}": create app/pages/${name}.tsx with a default export.`)
  return module.default as PageComponent
}

/** The eager resolver (server, prerender, tests). */
export function eagerResolver(): PageResolver {
  const modules = import.meta.glob<PageModule>('./pages/**/*.tsx', { eager: true })
  const byName = new Map(Object.entries(modules).map(([path, mod]) => [pageName(path), mod]))
  return (name) => {
    if (!NAME.test(name)) throw new Error(`Invalid page name "${name}".`)
    return component(name, byName.get(name))
  }
}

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
