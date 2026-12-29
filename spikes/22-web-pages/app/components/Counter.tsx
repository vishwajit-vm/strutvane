// A small interactive island: it proves the server HTML hydrates and becomes live.
import { type ReactElement, useState } from 'react'

export function Counter(props: { readonly start: number }): ReactElement {
  const [count, setCount] = useState(props.start)
  return (
    <button type="button" onClick={() => setCount((n) => n + 1)}>
      Clicked {count} times
    </button>
  )
}
