// GET / — the marketing home page.
import type { ReactElement } from 'react'
import { Counter } from '../components/Counter.tsx'

export default function Home(props: Readonly<Record<string, unknown>>): ReactElement {
  const headline = typeof props['headline'] === 'string' ? props['headline'] : ''
  return (
    <section>
      <h1>{headline}</h1>
      <p>Public pages, server-rendered, on the same port as the admin and the API.</p>
      <Counter start={0} />
    </section>
  )
}
