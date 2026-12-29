// GET /blog/:slug — one post (only the public projection reaches this component).
import type { ReactElement } from 'react'
import type { PublicPost } from '../../../src/server/data.ts'

export default function BlogShow(props: Readonly<Record<string, unknown>>): ReactElement {
  const post = props['post'] as PublicPost
  return (
    <article>
      <h1>{post.title}</h1>
      <p>{post.body}</p>
    </article>
  )
}
