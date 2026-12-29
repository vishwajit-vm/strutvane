/**
 * Browser start-up: read the page object from `<script type="application/json" id="sv-page">`,
 * load that page's component, and hydrate `#app`. Every input is checked: a missing or malformed
 * page object is an error that says which file to fix, never a blank page.
 *
 * @module
 */
import { hydrateRoot, type Root } from 'react-dom/client'
import { isPageObject, type PageObject } from '../shared/protocol.ts'
import { type LayoutComponent, PageApp, type PageResolver, type VisitDeps } from './router.tsx'

/** Options for {@link boot}. */
export interface BootOptions {
  readonly document: Document
  readonly resolve: PageResolver
  readonly layout: LayoutComponent
  readonly deps: VisitDeps
  /** Called for every hydration mismatch React recovers from (tests count them). */
  readonly onRecoverableError?: (error: unknown) => void
}

/** Read the page object the server embedded. */
export function readPageObject(document: Document): PageObject {
  const element = document.getElementById('sv-page')
  if (element === null || element.textContent === null)
    throw new Error('No <script id="sv-page"> in the page: was it rendered by the page renderer?')
  const parsed: unknown = JSON.parse(element.textContent)
  if (!isPageObject(parsed)) throw new Error('The embedded page object is malformed.')
  return parsed
}

/** Hydrate the server-rendered page. */
export async function boot(options: BootOptions): Promise<Root> {
  const initial = readPageObject(options.document)
  const container = options.document.getElementById('app')
  if (container === null) throw new Error('The page has no <div id="app">.')
  const initialComponent = await options.resolve(initial.component)
  return hydrateRoot(
    container,
    <PageApp
      initial={initial}
      initialComponent={initialComponent}
      resolve={options.resolve}
      layout={options.layout}
      deps={options.deps}
    />,
    options.onRecoverableError === undefined
      ? {}
      : { onRecoverableError: options.onRecoverableError },
  )
}
