// The page registry's shared rules: `app/pages/<name>.tsx` → component `<name>`. The two
// resolvers live in their own files ON PURPOSE: one module holding both an eager and a lazy
// `import.meta.glob` puts every page in the browser's entry chunk (spike finding: 2 chunks
// instead of one per page). pages.server.ts is eager; pages.client.ts lazy-loads per page.
import type { PageComponent } from '../src/client/router.tsx'

export interface PageModule {
  readonly default: unknown
}

/** `./pages/blog/show.tsx` → `blog/show`. */
export function pageName(path: string): string {
  return path.replace(/^\.\/pages\//, '').replace(/\.tsx$/, '')
}

/** Only names that are paths of lowercase segments: never `../x`, never a URL. */
export const NAME = /^[a-z0-9-]+(\/[a-z0-9-]+)*$/

export function component(name: string, module: PageModule | undefined): PageComponent {
  if (module === undefined || typeof module.default !== 'function')
    throw new Error(`No page "${name}": create app/pages/${name}.tsx with a default export.`)
  return module.default as PageComponent
}
