/** The programs the playground offers. Each one renders into `#root` of the preview. */
export const examples: { name: string; code: string }[] = [
  {
    name: 'Counter',
    code: `import { createRoot, useState } from 'riakuto'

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
    code: `import { createRoot, useState, useTransition } from 'riakuto'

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
    code: `import { createRoot, Suspense, use, useState, useTransition } from 'riakuto'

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
    code: `import { createRoot, useActionState, useOptimistic } from 'riakuto'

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
    name: 'React code (compat)',
    code: `// Code written for React runs on riakuto/compat:
// 'react' and 'react-dom/client' are mapped to it in the playground.
import React, { Component } from 'react'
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
]
