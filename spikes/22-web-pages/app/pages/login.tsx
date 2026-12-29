// GET /login — the sign-in page a guest is sent to (the form itself belongs to @strutvane/auth).
import type { ReactElement } from 'react'

export default function Login(props: Readonly<Record<string, unknown>>): ReactElement {
  const next = typeof props['next'] === 'string' ? props['next'] : '/account'
  return (
    <section>
      <h1>Sign in</h1>
      <p data-next={next}>After signing in you will go to {next}.</p>
    </section>
  )
}
