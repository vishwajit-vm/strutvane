// GET /blog — the list of published posts this visitor may see.
import type { ReactElement } from 'react'
import { Link } from '../../../src/client/router.tsx'
import type { PublicPost } from '../../../src/server/data.ts'

export default function BlogIndex(props: Readonly<Record<string, unknown>>): ReactElement {
  const posts = (props['posts'] ?? []) as readonly PublicPost[]
  return (
    <section>
      <h1>Blog</h1>
      <ul>
        {posts.map((post) => (
          <li key={post.slug}>
            <Link href={`/blog/${post.slug}`}>{post.title}</Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
