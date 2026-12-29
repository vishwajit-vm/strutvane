// A page with a Suspense part that resolves after the shell (streaming), or never (ms = -1).
// Server-only demo: the promise lives per render (keyed by the props object).
import { type ReactElement, Suspense, use } from 'react'

const pending = new WeakMap<object, Promise<string>>()

function dataFor(props: object, ms: number): Promise<string> {
  let promise = pending.get(props)
  if (promise === undefined) {
    promise =
      ms < 0
        ? new Promise<string>(() => {})
        : new Promise<string>((resolve) => setTimeout(() => resolve('late data arrived'), ms))
    pending.set(props, promise)
  }
  return promise
}

function LateData(props: { readonly source: object; readonly ms: number }): ReactElement {
  return <p id="late">{use(dataFor(props.source, props.ms))}</p>
}

export default function Late(props: Readonly<Record<string, unknown>>): ReactElement {
  const ms = typeof props['ms'] === 'number' ? props['ms'] : 30
  return (
    <section>
      <h1>Streaming</h1>
      <Suspense fallback={<p id="late">Loading…</p>}>
        <LateData source={props} ms={ms} />
      </Suspense>
    </section>
  )
}
