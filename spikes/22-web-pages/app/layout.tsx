// The site layout (the app owns it): header, navigation, footer. The admin keeps its own shell
// from the design package; this layout only borrows the design's tokens (design.css).
import type { ReactElement, ReactNode } from 'react'
import { Link } from '../src/client/router.tsx'
import type { PageObject } from '../src/shared/protocol.ts'

export function SiteLayout(props: { readonly page: PageObject; readonly children: ReactNode }): ReactElement {
  const auth = props.page.props['auth'] as { user: { name: string } | null } | undefined
  return (
    <div className="site">
      <header className="site-header">
        <nav aria-label="Main">
          <Link href="/">Home</Link> <Link href="/blog">Blog</Link> <Link href="/contact">Contact</Link>{' '}
          {auth?.user === null || auth === undefined ? (
            <Link href="/login">Sign in</Link>
          ) : (
            <Link href="/account">{auth.user.name}</Link>
          )}
        </nav>
      </header>
      <main>{props.children}</main>
      <footer className="site-footer">Built with Strutvane</footer>
    </div>
  )
}
