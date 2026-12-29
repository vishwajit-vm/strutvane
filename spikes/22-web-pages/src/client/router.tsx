/**
 * The page app: renders the current page inside the site layout, and turns link clicks into
 * in-app visits (fetch the next page object as JSON, swap the component, push a history entry).
 * The same component renders on the server (no visits there) and hydrates in the browser, so the
 * two trees match by construction.
 *
 * @module
 */
import {
  type ComponentType,
  createContext,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react'
import {
  isPageObject,
  LOCATION_HEADER,
  PAGE_HEADER,
  type PageObject,
  VERSION_HEADER,
} from '../shared/protocol.ts'

/** A page component: it receives the page object's props. */
export type PageComponent = ComponentType<Readonly<Record<string, unknown>>>

/** Finds a page component by name (eager on the server, may lazy-load in the browser). */
export type PageResolver = (name: string) => PageComponent | Promise<PageComponent>

/** The site layout around every page. */
export type LayoutComponent = ComponentType<{ readonly page: PageObject; readonly children: ReactNode }>

/** What `visit` needs from the outside world (injectable for tests). */
export interface VisitDeps {
  readonly fetch: typeof fetch
  /** Full page load (used on a 409 asset-version change or a broken answer). */
  readonly hardNavigate: (url: string) => void
  readonly pushState: (url: string) => void
}

interface RouterValue {
  readonly page: PageObject
  readonly visit: (url: string, init?: { readonly method?: 'GET' | 'POST'; readonly body?: FormData }) => Promise<void>
  readonly visiting: boolean
}

const RouterContext = createContext<RouterValue | null>(null)

/** The current page and `visit()`. */
export function useRouter(): RouterValue {
  const value = useContext(RouterContext)
  if (value === null) throw new Error('useRouter() must be used inside <PageApp>.')
  return value
}

/** Props of {@link PageApp}. */
export interface PageAppProps {
  readonly initial: PageObject
  /** The resolved component for `initial` (resolved before hydrating, so the first render matches). */
  readonly initialComponent: PageComponent
  readonly resolve: PageResolver
  readonly layout: LayoutComponent
  readonly deps?: VisitDeps
}

/** The page app. */
export function PageApp(props: PageAppProps): ReactElement {
  const [state, setState] = useState<{ page: PageObject; Component: PageComponent }>({
    page: props.initial,
    Component: props.initialComponent,
  })
  const [visiting, setVisiting] = useState(false)
  const { deps, resolve } = props

  const visit = useCallback<RouterValue['visit']>(
    async (url, init) => {
      if (deps === undefined) return
      setVisiting(true)
      try {
        const response = await deps.fetch(url, {
          method: init?.method ?? 'GET',
          headers: {
            [PAGE_HEADER]: 'true',
            [VERSION_HEADER]: state.page.version,
            accept: 'application/json',
          },
          ...(init?.body === undefined ? {} : { body: init.body }),
          credentials: 'same-origin',
        })
        if (response.status === 409) {
          deps.hardNavigate(response.headers.get(LOCATION_HEADER) ?? url)
          return
        }
        const body: unknown = await response.json().catch(() => undefined)
        if (!isPageObject(body)) {
          // Not a page object (a proxy error page, a problem+json): let the browser show it.
          deps.hardNavigate(url)
          return
        }
        const Component = await resolve(body.component)
        setState({ page: body, Component })
        deps.pushState(body.url)
      } finally {
        setVisiting(false)
      }
    },
    [deps, resolve, state.page.version],
  )

  useEffect(() => {
    if (typeof document !== 'undefined') document.title = state.page.head.title
  }, [state.page.head.title])

  const value = useMemo(() => ({ page: state.page, visit, visiting }), [state.page, visit, visiting])
  const { Component } = state
  const Layout = props.layout
  return (
    <RouterContext.Provider value={value}>
      <Layout page={state.page}>
        <Component {...state.page.props} />
      </Layout>
    </RouterContext.Provider>
  )
}

/** A link that visits in-app (a plain `<a>` without JS, so it works before hydration too). */
export function Link(props: { readonly href: string; readonly children: ReactNode }): ReactElement {
  const { visit } = useRouter()
  const onClick = (event: MouseEvent<HTMLAnchorElement>): void => {
    if (event.defaultPrevented || event.button !== 0) return
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    void visit(props.href)
  }
  return (
    <a href={props.href} onClick={onClick}>
      {props.children}
    </a>
  )
}
