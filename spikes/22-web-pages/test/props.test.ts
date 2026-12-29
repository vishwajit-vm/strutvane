/**
 * Page props are plain JSON data picked by the loader: everything else is refused, naming the
 * prop, before anything is sent (RFC-0045 §5.5).
 */
import { describe, expect, it } from 'vitest'
import { checkProps, MAX_PROPS_BYTES, PagePropsError } from '../src/server/props.ts'
import { HTML, makeCustomApp, ORIGIN } from './support.ts'

class PostModel {
  readonly title: string
  readonly passwordHash: string
  constructor(title: string, passwordHash: string) {
    this.title = title
    this.passwordHash = passwordHash
  }
}

describe('checkProps', () => {
  it('accepts plain data, nested, with null-prototype objects', () => {
    const bare = Object.create(null) as Record<string, unknown>
    bare['x'] = 1
    expect(checkProps('p', { a: [1, 'two', true, null, { b: bare }] })).toBeGreaterThan(0)
  })

  const cycle: Record<string, unknown> = {}
  cycle['self'] = cycle
  const withGetter = Object.defineProperty({}, 'secret', { get: () => 'x', enumerable: true })
  const withProto = JSON.parse('{"__proto__": {"admin": true}}') as Record<string, unknown>

  it.each([
    ['a model instance', { post: new PostModel('t', 'hash') }, /props\.post is a PostModel instance/],
    ['a Date', { at: new Date(0) }, /props\.at is a Date instance/],
    ['a Map', { m: new Map() }, /props\.m is a Map instance/],
    ['an object with toJSON()', { post: { toJSON: () => ({}) } }, /toJSON/],
    ['a getter', { user: withGetter }, /accessor "secret"/],
    ['a function', { f: () => 1 }, /props\.f is a function/],
    ['a bigint', { n: 10n }, /bigint/],
    ['a symbol', { s: Symbol('x') }, /symbol/],
    ['undefined', { u: undefined }, /undefined/],
    ['NaN', { n: Number.NaN }, /finite/],
    ['Infinity in an array', { list: [1, Number.POSITIVE_INFINITY] }, /props\.list\[1\]/],
    ['a cycle', { c: cycle }, /circular/],
    ['a __proto__ key', { body: withProto }, /"__proto__"/],
    ['a constructor key', { body: { constructor: 'x' } }, /"constructor"/],
  ])('refuses %s', (_label, props, message) => {
    expect(() => checkProps('blog/show', props as Record<string, unknown>)).toThrow(message)
    expect(() => checkProps('blog/show', props as Record<string, unknown>)).toThrow(PagePropsError)
  })

  it('refuses props over the size cap, naming the page', () => {
    const big = { rows: 'x'.repeat(MAX_PROPS_BYTES) }
    expect(() => checkProps('reports/all', big)).toThrow(/Page "reports\/all": props are \d+ bytes, over the 524288-byte limit/)
  })

  it('a page answering with a model instance is a 500, and nothing of the model is sent', async () => {
    const errors: unknown[] = []
    const app = makeCustomApp((web, kit) => {
      web.get('/leak', (c) =>
        kit.page(c, 'blog/show', { post: new PostModel('t', 'argon2-hash') as unknown as Record<string, unknown> }, { title: 'x' }),
      )
    }, errors)
    const response = await app.fetch(new Request(`${ORIGIN}/leak`, { headers: HTML }))
    expect(response.status).toBe(500)
    expect(await response.text()).not.toContain('argon2-hash')
    expect(errors[0]).toBeInstanceOf(PagePropsError)
  })
})
