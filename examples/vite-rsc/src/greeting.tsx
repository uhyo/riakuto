'use client'

import { useActionState } from 'react'

/**
 * `useActionState` with a Server Action. Without JavaScript the browser posts the form, and the page that comes back
 * starts with what the action returned.
 */
export function Greeting({ action }: { action: (previous: string, data: FormData) => Promise<string> }) {
  const [greeting, formAction, pending] = useActionState(action, '')
  return (
    <form action={formAction}>
      <input name="name" aria-label="Name" required />
      <button disabled={pending}>Greet</button>
      <output data-testid="greeting">{greeting}</output>
    </form>
  )
}
