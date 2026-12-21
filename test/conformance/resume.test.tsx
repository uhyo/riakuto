// A transition that something urgent interrupts while it is being rendered, then rendered to the end: what it shows,
// and which effects run, checked against React and riakuto/compat alike. (riakuto takes what the interrupted render
// gave for the components that nothing has changed since: test/concurrent.test.tsx.)
import { createContext, memo, startTransition, useContext, useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it } from 'vitest'

const g = globalThis as any
beforeEach(() => (g.IS_REACT_ACT_ENVIRONMENT = false))
afterEach(() => (g.IS_REACT_ACT_ENVIRONMENT = true))

const busy = (ms: number) => {
  const end = performance.now() + ms
  while (performance.now() < end);
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const N = 60

async function run(App: () => any, transition: () => void, urgent: () => void, done: (c: HTMLElement) => boolean) {
  const c = document.createElement('div')
  document.body.append(c)
  const root = createRoot(c)
  flushSync(() => root.render(<App />))
  startTransition(transition)
  await wait(25)
  flushSync(urgent)
  for (let i = 0; i < 200 && !done(c); i++) await wait(10)
  const text = c.textContent
  flushSync(() => root.unmount())
  c.remove()
  return text
}

it('keeps an update of a row that the interrupted render had rendered', async () => {
  const sets: any[] = []
  const Row = memo(({ i, label }: { i: number; label: string }) => {
    const [n, set] = useState(0)
    sets[i] = set
    busy(1)
    return <i>{label + n}</i>
  })
  let setLabel: any
  function App() {
    const [label, sl] = useState('a')
    setLabel = sl
    return <div>{Array.from({ length: N }, (_, i) => <Row key={i} i={i} label={label} />)}</div>
  }
  const text = await run(App, () => setLabel('b'), () => (sets[0]((n: number) => n + 1), sets[N - 1]((n: number) => n + 1)), (c) => c.textContent!.startsWith('b1b0'))
  expect(text).toBe('b1' + 'b0'.repeat(N - 2) + 'b1')
})

it('reads a context that the urgent update changed', async () => {
  const Theme = createContext('light')
  const Cell = () => <b>{useContext(Theme)}</b>
  const Row = memo(({ label }: { label: string }) => {
    busy(1)
    return (
      <i>
        {label}
        <Cell />
      </i>
    )
  })
  let setLabel: any, setTheme: any
  function App() {
    const [label, sl] = useState('a')
    const [theme, st] = useState('light')
    setLabel = sl
    setTheme = st
    return <Theme.Provider value={theme}>{Array.from({ length: N }, (_, i) => <Row key={i} label={label} />)}</Theme.Provider>
  }
  const text = await run(App, () => setLabel('b'), () => setTheme('dark'), (c) => c.textContent!.startsWith('b'))
  expect(text).toBe('bdark'.repeat(N))
})

it('reads a store that the urgent update changed', async () => {
  let value = 'x'
  const listeners = new Set<() => void>()
  const store = {
    subscribe: (l: () => void) => (listeners.add(l), () => listeners.delete(l)),
    get: () => value,
    set: (v: string) => ((value = v), listeners.forEach((l) => l())),
  }
  const Row = memo(({ label }: { label: string }) => {
    const v = useSyncExternalStore(store.subscribe, store.get)
    busy(1)
    return <i>{label + v}</i>
  })
  let setLabel: any
  function App() {
    const [label, sl] = useState('a')
    setLabel = sl
    return <div>{Array.from({ length: N }, (_, i) => <Row key={i} label={label} />)}</div>
  }
  const text = await run(App, () => setLabel('b'), () => store.set('y'), (c) => c.textContent!.startsWith('b'))
  expect(text).toBe('by'.repeat(N))
})

it('runs the effects of the transition once, with what it shows', async () => {
  const log: string[] = []
  const Row = memo(({ i, label }: { i: number; label: string }) => {
    useLayoutEffect(() => void log.push('layout ' + i + label), [label])
    useEffect(() => void log.push('passive ' + i + label), [label])
    busy(1)
    return <i>{label}</i>
  })
  let setLabel: any, setOther: any
  function App() {
    const [label, sl] = useState('a')
    const [other, so] = useState(0)
    setLabel = sl
    setOther = so
    return (
      <div>
        <p>{other}</p>
        {Array.from({ length: N }, (_, i) => <Row key={i} i={i} label={label} />)}
      </div>
    )
  }
  let text: any
  const c = document.createElement('div')
  document.body.append(c)
  const root = createRoot(c)
  flushSync(() => root.render(<App />))
  log.length = 0
  startTransition(() => setLabel('b'))
  await wait(25)
  flushSync(() => setOther(1))
  for (let i = 0; i < 200 && c.querySelector('i')!.textContent !== 'b'; i++) await wait(10)
  await wait(20)
  text = c.textContent
  flushSync(() => root.unmount())
  c.remove()
  expect(text).toBe('1' + 'b'.repeat(N))
  expect(log.filter((l) => l.startsWith('layout'))).toEqual(Array.from({ length: N }, (_, i) => 'layout ' + i + 'b'))
  expect(log.filter((l) => l.startsWith('passive'))).toEqual(Array.from({ length: N }, (_, i) => 'passive ' + i + 'b'))
})

it('renders again a row that the urgent update gave other props', async () => {
  const Row = memo(({ label, mark }: { label: string; mark: string }) => {
    const [seen] = useState(() => mark)
    busy(1)
    return <i>{label + mark + seen}</i>
  })
  let setLabel: any, setMark: any
  function App() {
    const [label, sl] = useState('a')
    const [mark, sm] = useState('-')
    setLabel = sl
    setMark = sm
    return <div>{Array.from({ length: N }, (_, i) => <Row key={i} label={label} mark={i === 0 ? mark : '-'} />)}</div>
  }
  const text = await run(App, () => setLabel('b'), () => setMark('+'), (c) => c.textContent!.startsWith('b'))
  expect(text).toBe('b+-' + 'b--'.repeat(N - 1))
})
