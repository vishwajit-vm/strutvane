/**
 * The page protocol shared by the server and the browser (RFC-0043 §5.3).
 *
 * It is the Inertia protocol's shape (a page object of component + props + url + version, a JSON
 * answer for in-app visits, 409 on an asset-version change), with our own header names so a
 * future switch to `@inertiajs/react` is a rename, not a redesign.
 *
 * @module
 */

/** Request header: "this is an in-app visit, answer with the page object as JSON". */
export const PAGE_HEADER = 'x-strut-page'
/** Request header: the asset version the browser booted with. */
export const VERSION_HEADER = 'x-strut-page-version'
/** Response header on a 409: where the browser must do a full load (new assets were deployed). */
export const LOCATION_HEADER = 'x-strut-location'

/** Metadata a page puts in `<head>`; plain strings only, escaped by the server. */
export interface PageHead {
  readonly title: string
  readonly description?: string
  /** Absolute or root-relative canonical URL. */
  readonly canonical?: string
  /** `noindex` for private pages (account, checkout). */
  readonly robots?: 'index' | 'noindex'
}

/** Everything one page needs: which component, its props, where it lives, which build. */
export interface PageObject {
  /** Page component name, e.g. `blog/show` (the file `app/pages/blog/show.tsx`). */
  readonly component: string
  /** JSON-safe props, already filtered by the loader (never a raw model). */
  readonly props: Readonly<Record<string, unknown>>
  /** The URL the page answers (path + query), for history entries. */
  readonly url: string
  /** The asset version (the client build's hash). */
  readonly version: string
  readonly head: PageHead
}

/** Is `value` a {@link PageObject}? Used by the client to refuse a malformed answer. */
export function isPageObject(value: unknown): value is PageObject {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Record<string, unknown>
  const head = v['head'] as Record<string, unknown> | null | undefined
  return (
    typeof v['component'] === 'string' &&
    typeof v['url'] === 'string' &&
    typeof v['version'] === 'string' &&
    typeof v['props'] === 'object' &&
    v['props'] !== null &&
    typeof head === 'object' &&
    head !== null &&
    typeof head['title'] === 'string'
  )
}
