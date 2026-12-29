// GET /contact — a form that works without JavaScript (a real POST with the CSRF token) and,
// once hydrated, posts as an in-app visit.
import type { FormEvent, ReactElement } from 'react'
import { useRouter } from '../../src/client/router.tsx'

interface Flash {
  readonly status?: string
  readonly errors?: Readonly<Record<string, string>>
}

export default function Contact(props: Readonly<Record<string, unknown>>): ReactElement {
  const { visit } = useRouter()
  const token = typeof props['csrfToken'] === 'string' ? props['csrfToken'] : ''
  const flash = (props['flash'] ?? {}) as Flash
  const onSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    void visit('/contact', { method: 'POST', body: new FormData(event.currentTarget) })
  }
  return (
    <section>
      <h1>Contact us</h1>
      {flash.status === 'sent' ? <p role="status">Thanks, we got your message.</p> : null}
      <form method="post" action="/contact" onSubmit={onSubmit}>
        <input type="hidden" name="_token" value={token} />
        <label>
          Name <input name="name" />
        </label>
        {flash.errors?.['name'] === undefined ? null : <p role="alert">{flash.errors['name']}</p>}
        <label>
          Message <textarea name="message" />
        </label>
        <button type="submit">Send</button>
      </form>
    </section>
  )
}
