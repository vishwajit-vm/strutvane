/**
 * Page props must be plain JSON data, picked by the loader (RFC-0043 §5.5). Checked before
 * anything is sent, in every environment, failing closed with a message that names the prop:
 *
 * - allowed: plain objects (prototype `Object.prototype` or `null`), arrays, strings, finite
 *   numbers, booleans, `null`;
 * - refused: class instances (a model row, a `Date`, a `Map`), anything with `toJSON` (a model's
 *   own serialiser would decide what leaks), getters (they run code on serialisation), functions,
 *   `bigint`, symbols, `undefined` inside arrays, non-finite numbers, cycles, and the keys
 *   `__proto__` / `constructor` / `prototype`;
 * - a size cap on the serialised result (default 512 KB).
 *
 * @module
 */

/** Thrown for props a page may not receive. */
export class PagePropsError extends Error {
  override readonly name = 'PagePropsError'
}

const FORBIDDEN_KEYS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype'])

/** Default cap on the serialised props, in bytes. */
export const MAX_PROPS_BYTES = 512 * 1024

/**
 * Check `props` for page `component`; returns the serialised size in bytes.
 *
 * @example
 * checkProps('blog/show', { post: { title: 'Hi' } }) // 24
 * checkProps('blog/show', { post: new Date() })      // throws: props.post is a Date
 */
export function checkProps(
  component: string,
  props: Readonly<Record<string, unknown>>,
  maxBytes: number = MAX_PROPS_BYTES,
): number {
  walk(component, props, 'props', new Set())
  const bytes = Buffer.byteLength(JSON.stringify(props), 'utf8')
  if (bytes > maxBytes)
    throw new PagePropsError(
      `Page "${component}": props are ${bytes} bytes, over the ${maxBytes}-byte limit. Send fewer rows (paginate) or load the rest after the page.`,
    )
  return bytes
}

function walk(component: string, value: unknown, path: string, seen: Set<object>): void {
  const fail = (what: string): never => {
    throw new PagePropsError(
      `Page "${component}": ${path} is ${what}. Pass plain data: pick the fields you want to show (e.g. { title: post.title }).`,
    )
  }
  switch (typeof value) {
    case 'string':
    case 'boolean':
      return
    case 'number':
      if (!Number.isFinite(value)) fail('not a finite number')
      return
    case 'bigint':
      return fail('a bigint (send it as a string)')
    case 'function':
      return fail('a function')
    case 'symbol':
      return fail('a symbol')
    case 'undefined':
      return fail('undefined (leave the key out instead)')
  }
  if (value === null) return
  const object = value as object
  if (seen.has(object)) fail('a circular reference')
  seen.add(object)
  if (Array.isArray(object)) {
    object.forEach((item, index) => walk(component, item, `${path}[${index}]`, seen))
  } else {
    const proto = Object.getPrototypeOf(object) as object | null
    if (proto !== Object.prototype && proto !== null)
      fail(`a ${(object.constructor as { name?: string } | undefined)?.name ?? 'class'} instance`)
    for (const key of Reflect.ownKeys(object)) {
      if (typeof key === 'symbol') fail('an object with a symbol key')
      const name = String(key)
      if (FORBIDDEN_KEYS.has(name)) fail(`an object with the key "${name}"`)
      const descriptor = Object.getOwnPropertyDescriptor(object, key)
      if (descriptor?.get !== undefined || descriptor?.set !== undefined)
        fail(`an object with an accessor "${name}"`)
      if (name === 'toJSON') fail('an object with toJSON()')
      walk(component, descriptor?.value, `${path}.${name}`, seen)
    }
  }
  seen.delete(object)
}
