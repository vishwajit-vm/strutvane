// The app's web routes: the spike's `routes/web.ts` (server-only: outside the site's Vite root). Each route loads data through the same
// policies and tenant scope as the API, then answers with `kit.page(component, props, head)`.
import type { Hono } from 'hono'
import {
  authorize,
  findVisiblePost,
  reportPolicy,
  toPublicPost,
  visiblePosts,
} from '../src/server/data.ts'
import { safeNext } from '../src/server/session.ts'
import type { WebEnv, WebKit } from '../src/server/web.ts'

export function webRoutes(app: Hono<WebEnv>, kit: WebKit): void {
  app.get('/', (c) =>
    kit.page(c, 'home', { headline: 'Welcome to Acme' }, {
      title: 'Acme',
      description: 'Acme builds things.',
      canonical: '/',
    }),
  )

  app.get('/blog', (c) => {
    const posts = visiblePosts(c.get('tenant'), c.get('actor')).map(toPublicPost)
    return kit.page(c, 'blog/index', { posts }, { title: 'Blog' })
  })

  app.get('/blog/:slug', async (c) => {
    const post = findVisiblePost(c.get('tenant'), c.req.param('slug'), c.get('actor'))
    // Missing, another tenant's, or a draft the visitor may not see: all the same 404 (a record
    // denial is never a 403, which would tell "exists" from "missing").
    if (post === undefined) return kit.notFoundPage(c)
    return kit.page(c, 'blog/show', { post: toPublicPost(post) }, {
      title: post.title,
      description: post.body.slice(0, 150),
      canonical: `/blog/${post.slug}`,
    })
  })

  app.get('/account', (c) => {
    const actor = kit.requireUser(c)
    if (actor instanceof Response) return actor
    const drafts = visiblePosts(c.get('tenant'), actor)
      .filter((p) => !p.published)
      .map((p) => ({ slug: p.slug, title: p.title }))
    return kit.page(c, 'account', { drafts }, { title: 'Your account', robots: 'noindex' })
  })

  // A page whose policy has no method: denied by default, for everyone.
  app.get('/reports', (c) => {
    authorize(reportPolicy, 'viewReports', c.get('actor'))
    return kit.page(c, 'home', { headline: 'never' }, { title: 'never' })
  })

  app.get('/login', (c) =>
    kit.page(c, 'login', { next: safeNext(c.req.query('next'), new URL(c.req.url).origin) }, { title: 'Sign in', robots: 'noindex' }, {
      session: true,
    }),
  )

  app.get('/contact', (c) => kit.page(c, 'contact', {}, { title: 'Contact us' }, { session: true }))

  app.post('/contact', async (c) => {
    const body = await c.req.parseBody()
    const name = typeof body['name'] === 'string' ? body['name'].trim() : ''
    const message = typeof body['message'] === 'string' ? body['message'].trim() : ''
    const errors: Record<string, string> = {}
    if (name.length === 0 || name.length > 100) errors['name'] = 'Enter your name (1–100 characters).'
    if (message.length === 0 || message.length > 2000) errors['message'] = 'Enter a message (1–2000 characters).'
    if (Object.keys(errors).length > 0) return kit.redirect(c, '/contact', { errors })
    return kit.redirect(c, '/contact', { status: 'sent' })
  })

  app.get('/broken', (c) => kit.page(c, 'broken', {}, { title: 'Broken' }))

  // Streaming: a Suspense part that resolves after the shell (`ms`), or never (`ms` = -1).
  app.get('/late', (c) => {
    const ms = Number(c.req.query('ms') ?? '30')
    return kit.page(c, 'late', { ms: Number.isFinite(ms) ? ms : 30 }, { title: 'Late' })
  })
}

/** The API: the same data functions, JSON only. */
export function apiRoutes(app: Hono<WebEnv>): void {
  app.get('/posts', (c) => c.json({ data: visiblePosts(c.get('tenant'), c.get('actor')).map(toPublicPost) }))
}
