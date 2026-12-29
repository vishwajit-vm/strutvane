/**
 * Serialising the page object into HTML.
 *
 * The page object travels in `<script type="application/json" id="sv-page">`. A JSON script is
 * never executed, so the Content-Security-Policy needs no nonce or hash for it, and a prerendered
 * page stays a static, cacheable file (RFC-0043 §5.6). The danger is breaking out of the element:
 * a prop holding `</script><script>…` would end the JSON early. `<`, `>` and `&` are written as
 * `\u003c`, `\u003e`, `\u0026` (still the same JSON for `JSON.parse`), and U+2028/U+2029 are
 * escaped too so the text is also safe if a page ever evaluates it as JavaScript.
 *
 * @module
 */

/** JSON for inside a `<script type="application/json">` element. */
export function serializeForScript(value: unknown): string {
  const json = JSON.stringify(value)
  if (json === undefined) throw new TypeError('The page object is not JSON-serialisable.')
  return json
    .replaceAll('<', '\\u003c')
    .replaceAll('>', '\\u003e')
    .replaceAll('&', '\\u0026')
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029')
}

/** Escape text for an HTML text node or a double-quoted attribute. */
export function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}
