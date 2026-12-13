/** The programs the playground offers. Each one renders into `#root` of the preview. They import `react` and
 * `react-dom/client`, which the playground maps to riakuto/compat, as an application's bundler does; the last one
 * uses riakuto's own API. */
export const examples: { name: string; code: string }[] = [
  {
    name: 'Counter',
    code: `import { useState } from 'react'
import { createRoot } from 'react-dom/client'

function Counter() {
  const [count, setCount] = useState(0)
  return (
    <button onClick={() => setCount((c) => c + 1)}>
      Clicked {count} times
    </button>
  )
}

createRoot(document.getElementById('root')!).render(<Counter />)
`,
  },
  {
    name: 'Transitions',
    code: `import { useState, useTransition } from 'react'
import { createRoot } from 'react-dom/client'

// Rendering 2,000 rows takes a while. The input stays responsive,
// because the list is updated in a transition that typing interrupts.
function SlowList({ query }: { query: string }) {
  const items = []
  for (let i = 0; i < 2000; i++) {
    const start = performance.now()
    while (performance.now() - start < 0.05) {}
    items.push(<li key={i}>{query} #{i}</li>)
  }
  return <ul>{items}</ul>
}

function App() {
  const [text, setText] = useState('')
  const [query, setQuery] = useState('')
  const [isPending, startTransition] = useTransition()
  return (
    <>
      <input
        value={text}
        placeholder="Type here"
        onChange={(e) => {
          setText(e.currentTarget.value)
          startTransition(() => setQuery(e.currentTarget.value))
        }}
      />
      <div style={{ opacity: isPending ? 0.5 : 1 }}>
        <SlowList query={query} />
      </div>
    </>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
`,
  },
  {
    name: 'Suspense and use',
    code: `import { Suspense, use, useState, useTransition } from 'react'
import { createRoot } from 'react-dom/client'

const cache = new Map<number, Promise<string>>()
function fetchUser(id: number) {
  if (!cache.has(id)) {
    cache.set(id, new Promise((resolve) => setTimeout(() => resolve('User #' + id), 800)))
  }
  return cache.get(id)!
}

function User({ id }: { id: number }) {
  const name = use(fetchUser(id))
  return <p>{name}</p>
}

function App() {
  const [id, setId] = useState(1)
  const [isPending, startTransition] = useTransition()
  return (
    <>
      <button onClick={() => startTransition(() => setId(id + 1))}>
        Next user {isPending && '…'}
      </button>
      <Suspense fallback={<p>Loading…</p>}>
        <User id={id} />
      </Suspense>
    </>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
`,
  },
  {
    name: 'Form actions',
    code: `import { useActionState, useOptimistic } from 'react'
import { createRoot } from 'react-dom/client'

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

function Todos() {
  const [todos, add] = useActionState(async (list: string[], data: FormData) => {
    await wait(600)
    return [...list, String(data.get('todo'))]
  }, [])
  const [shown, addShown] = useOptimistic(todos, (list, todo: string) => [...list, todo + ' (saving)'])
  return (
    <form action={(data) => { addShown(String(data.get('todo'))); return add(data) }}>
      <input name="todo" placeholder="New todo" required />
      <button>Add</button>
      <ul>{shown.map((t, i) => <li key={i}>{t}</li>)}</ul>
    </form>
  )
}

createRoot(document.getElementById('root')!).render(<Todos />)
`,
  },
  {
    name: 'Class components',
    code: `// Class components are in riakuto/compat, as libraries written for React need them.
import { Component } from 'react'
import { createRoot } from 'react-dom/client'

class Clock extends Component<{}, { now: Date }> {
  state = { now: new Date() }
  timer?: ReturnType<typeof setInterval>
  componentDidMount() {
    this.timer = setInterval(() => this.setState({ now: new Date() }), 1000)
  }
  componentWillUnmount() {
    clearInterval(this.timer)
  }
  render() {
    return <p>It is {this.state.now.toLocaleTimeString()}.</p>
  }
}

createRoot(document.getElementById('root')!).render(<Clock />)
`,
  },
  {
    name: "riakuto's own API",
    code: `// riakuto can also be used directly, without the React names:
// one entry point, and error boundaries that are a component.
import { createRoot, ErrorBoundary, useState } from 'riakuto'

function Fragile() {
  const [broken, setBroken] = useState(false)
  if (broken) throw new Error('Broken on purpose')
  return <button onClick={() => setBroken(true)}>Break me</button>
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary fallback={(error, reset) => <button onClick={reset}>{String(error)}: try again</button>}>
    <Fragile />
  </ErrorBoundary>,
)
`,
  },
]
