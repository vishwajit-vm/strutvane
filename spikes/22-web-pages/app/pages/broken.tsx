// A page that throws while rendering: the server must answer a generic 500, never a stack trace.
import type { ReactElement } from 'react'

export default function Broken(): ReactElement {
  throw new Error('render failed: secret detail that must not reach the browser')
}
