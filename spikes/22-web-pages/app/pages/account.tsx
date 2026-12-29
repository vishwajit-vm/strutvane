// GET /account — the customer portal home (signed-in only).
import type { ReactElement } from 'react'

export default function Account(props: Readonly<Record<string, unknown>>): ReactElement {
  const drafts = (props['drafts'] ?? []) as readonly { slug: string; title: string }[]
  const auth = props['auth'] as { user: { name: string } | null }
  return (
    <section>
      <h1>Hello, {auth.user?.name}</h1>
      <h2>Your drafts</h2>
      <ul>
        {drafts.map((d) => (
          <li key={d.slug}>{d.title}</li>
        ))}
      </ul>
    </section>
  )
}
