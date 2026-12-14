// The Client Components of rsc.test.tsx, which the payload of server.tsx refers to.
import { useActionState, useState, type ReactNode } from 'react'

export function Counter({ start, children }: { start: number; children: ReactNode }) {
  const [n, setN] = useState(start)
  return (
    <button id="counter" onClick={() => setN(n + 1)}>
      {n}
      {children}
    </button>
  )
}

export function ActionForm({ add }: { add: (prev: number, data: FormData) => Promise<number> }) {
  const [n, dispatch] = useActionState(add, 0)
  return (
    <form id="add" action={dispatch}>
      <input name="by" defaultValue="2" />
      <button>add</button>
      <output>{n}</output>
    </form>
  )
}

export function PlainForm({ note }: { note: (data: FormData) => Promise<void> }) {
  return (
    <form id="note">
      <input name="text" defaultValue="hello" />
      <button formAction={note}>note</button>
    </form>
  )
}
