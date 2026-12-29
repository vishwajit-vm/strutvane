// 419: a form posted without a valid token (an old tab, a forged post). HTML, never raw JSON.
import type { ReactElement } from 'react'

export default function PageExpired(): ReactElement {
  return (
    <section>
      <h1>This page expired</h1>
      <p>Go back, reload the page and try again.</p>
    </section>
  )
}
