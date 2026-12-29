/**
 * The spike's data and policies: a stand-in for the framework's models, `authorize()` and the
 * policy row filter (`http/policy-filter.ts`). Not imported from the framework on purpose: spikes
 * are standalone. What matters is the *shape*: a page loader reads data only through the same
 * deny-by-default policy and the same tenant scope the CRUD API uses (RFC-0045 §6).
 *
 * @module
 */

/** Who is asking. `null` = a guest. */
export interface Actor {
  readonly id: string
  readonly tenantId: string
  readonly name: string
  readonly roles: readonly string[]
}

/** A blog post row. `authorId` and `draftNotes` must never reach a public page. */
export interface PostRow {
  readonly id: string
  readonly tenantId: string
  readonly slug: string
  readonly title: string
  readonly body: string
  readonly published: boolean
  readonly authorId: string
  readonly draftNotes: string
}

/** What a public page may show of a post: an explicit allow-list, never the row. */
export interface PublicPost {
  readonly slug: string
  readonly title: string
  readonly body: string
}

/** Abilities a policy may implement. A missing method means "denied" (deny by default). */
type Ability = 'viewAny' | 'view' | 'viewReports'

/** A policy: optional ability methods. */
export type Policy<TModel> = {
  readonly [A in Ability]?: (actor: Actor | null, model?: TModel) => boolean
}

/** Thrown when a policy says no; the web layer turns it into 403 (or 404, see below). */
export class Forbidden extends Error {
  override readonly name = 'Forbidden'
}

/**
 * Does the policy allow it? A missing ability method is a "no", never an error, and the result
 * must be exactly `true` (two-valued, ADR-0008).
 */
export function allows<TModel>(
  policy: Policy<TModel>,
  ability: Ability,
  actor: Actor | null,
  model?: TModel,
): boolean {
  const check = policy[ability]
  return typeof check === 'function' && check(actor, model) === true
}

/** Like {@link allows}, but throws {@link Forbidden}. */
export function authorize<TModel>(
  policy: Policy<TModel>,
  ability: Ability,
  actor: Actor | null,
  model?: TModel,
): void {
  if (!allows(policy, ability, actor, model)) throw new Forbidden(`${ability} denied`)
}

/** Posts: anyone may list published posts; a draft only by its author. No `viewReports`. */
export const postPolicy: Policy<PostRow> = {
  viewAny: () => true,
  view: (actor, post) =>
    post !== undefined && (post.published || (actor !== null && actor.id === post.authorId)),
}

/** A policy with no methods at all: everything it guards is denied. */
export const reportPolicy: Policy<never> = {}

const ROWS: readonly PostRow[] = [
  row('p1', 'acme', 'hello-world', 'Hello world', 'First post.', true, 'u1'),
  row('p2', 'acme', 'roadmap', 'Our roadmap', 'What comes next.', true, 'u1'),
  row('p3', 'acme', 'secret-draft', 'Secret draft', 'Not yet.', false, 'u1'),
  row('p4', 'globex', 'globex-news', 'Globex news', 'Another tenant.', true, 'u9'),
  row(
    'p5',
    'acme',
    'xss',
    'Tricky </script><script>alert(1)</script>',
    'Line\u2028separator & <b>bold</b>',
    true,
    'u1',
  ),
]

function row(
  id: string,
  tenantId: string,
  slug: string,
  title: string,
  body: string,
  published: boolean,
  authorId: string,
): PostRow {
  return { id, tenantId, slug, title, body, published, authorId, draftNotes: `notes for ${id}` }
}

/**
 * The posts `actor` may see in `tenantId`: the tenant scope first (in the real framework, RLS
 * plus the query scope), then the policy's row filter. The same function serves the API and the
 * pages, so the two can never disagree.
 */
export function visiblePosts(tenantId: string, actor: Actor | null): PostRow[] {
  if (!allows(postPolicy, 'viewAny', actor)) return []
  return ROWS.filter((p) => p.tenantId === tenantId && allows(postPolicy, 'view', actor, p))
}

/**
 * One post by slug, or `undefined` when it does not exist **or** the actor may not see it, so a
 * guest cannot tell a draft (or another tenant's post) from a missing one (no enumeration).
 */
export function findVisiblePost(
  tenantId: string,
  slug: string,
  actor: Actor | null,
): PostRow | undefined {
  return visiblePosts(tenantId, actor).find((p) => p.slug === slug)
}

/** The public projection: the only fields a page receives. */
export function toPublicPost(post: PostRow): PublicPost {
  return { slug: post.slug, title: post.title, body: post.body }
}
