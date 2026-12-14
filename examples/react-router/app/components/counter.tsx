'use client'

import { useState } from 'react'

/** A Client Component: rendered to HTML on the server, then hydrated, and it keeps its state when the page updates. */
export function Counter() {
  const [count, setCount] = useState(0)
  return (
    <button data-testid="counter" onClick={() => setCount((c) => c + 1)}>
      Count: {count}
    </button>
  )
}
