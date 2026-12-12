// `act` with a synchronous callback: everything is on screen, and the effects have run, when it
// returns. Awaiting the result is optional.
import { startTransition, useEffect, useLayoutEffect, useState, useTransition } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { act } from './util'

let c: HTMLElement
let root: Root
const setup = () => {
  c = document.createElement('div')
  document.body.append(c)
  root = createRoot(c)
}
afterEach(() => {
  act(() => root.unmount())
  c.remove()
})

it('renders before it returns', () => {
  setup()
  act(() => root.render(<p>hello</p>))
  expect(c.innerHTML).toBe('<p>hello</p>')
  act(() => root.render(<p>bye</p>))
  expect(c.innerHTML).toBe('<p>bye</p>')
})

it('runs effects, and the updates they make, before it returns', () => {
  const log: string[] = []
  function App() {
    const [n, setN] = useState(0)
    useLayoutEffect(() => void log.push(`layout ${n}`))
    useEffect(() => {
      log.push(`effect ${n}`)
      if (n < 2) setN(n + 1)
    })
    return <p>{n}</p>
  }
  setup()
  act(() => root.render(<App />))
  expect(c.textContent).toBe('2')
  expect(log).toEqual(['layout 0', 'effect 0', 'layout 1', 'effect 1', 'layout 2', 'effect 2'])
})

it('runs effect cleanups on unmount before it returns', () => {
  const log: string[] = []
  function App() {
    useEffect(() => () => void log.push('cleanup'))
    return null
  }
  setup()
  act(() => root.render(<App />))
  act(() => root.render(null))
  expect(log).toEqual(['cleanup'])
})

it('flushes the updates of an event handler', () => {
  function App() {
    const [n, setN] = useState(0)
    return <button onClick={() => setN((n) => n + 1)}>{n}</button>
  }
  setup()
  act(() => root.render(<App />))
  const button = c.querySelector('button')!
  act(() => void button.dispatchEvent(new MouseEvent('click', { bubbles: true })))
  expect(button.textContent).toBe('1')
  act(() => {
    button.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    button.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
  expect(button.textContent).toBe('3')
})

it('flushes updates made outside of an event, batched', () => {
  let set!: (n: number) => void
  let renders = 0
  function App() {
    const [n, setN] = useState(0)
    set = setN
    renders++
    return <p>{n}</p>
  }
  setup()
  act(() => root.render(<App />))
  renders = 0
  act(() => {
    set(1)
    set(2)
    expect(c.textContent).toBe('0')
  })
  expect(c.textContent).toBe('2')
  expect(renders).toBe(1)
})

it('flushes transitions', () => {
  let go!: () => void
  function App() {
    const [n, setN] = useState(0)
    const [pending, start] = useTransition()
    go = () => start(() => setN(1))
    return <p>{`${n} ${pending}`}</p>
  }
  setup()
  act(() => root.render(<App />))
  act(() => go())
  expect(c.textContent).toBe('1 false')
  act(() => startTransition(() => root.render(<i>done</i>)))
  expect(c.innerHTML).toBe('<i>done</i>')
})

it('flushes every root', () => {
  setup()
  const c2 = document.createElement('div')
  const root2 = createRoot(c2)
  act(() => {
    root.render(<p>one</p>)
    root2.render(<p>two</p>)
  })
  expect(c.textContent + c2.textContent).toBe('onetwo')
  act(() => root2.unmount())
})

it('can be nested', () => {
  setup()
  act(() => {
    act(() => root.render(<p>inner</p>))
    root.render(<p>outer</p>)
  })
  expect(c.textContent).toBe('outer')
})

it('resolves to the value of the callback when awaited', async () => {
  setup()
  expect(await act(() => 5)).toBe(5)
  expect(await act(async () => 6)).toBe(6)
})

it('waits for an async callback when awaited', async () => {
  let set!: (n: number) => void
  function App() {
    const [n, setN] = useState(0)
    set = setN
    return <p>{n}</p>
  }
  setup()
  act(() => root.render(<App />))
  await act(async () => {
    await new Promise((r) => setTimeout(r, 5))
    set(7)
  })
  expect(c.textContent).toBe('7')
})

// The scheduler does not use the fake timers of a test, which would keep what it schedules: React
// takes the functions that it schedules with when it loads.
it('works under fake timers, and later updates render once the test goes back to real timers', async () => {
  let set!: (n: number) => void
  function App() {
    const [n, setN] = useState(0)
    set = setN
    useEffect(() => {})
    return <p>{n}</p>
  }
  setup()
  vi.useFakeTimers()
  try {
    act(() => root.render(<App />))
    act(() => set(1))
    expect(c.textContent).toBe('1')
    await act(async () => set(2))
    expect(c.textContent).toBe('2')
  } finally {
    vi.useRealTimers()
  }
  // An update outside of `act`, as from a timer or a network response of the app.
  const g = globalThis as any
  g.IS_REACT_ACT_ENVIRONMENT = false
  try {
    set(3)
    await new Promise((r) => setTimeout(r, 50))
  } finally {
    g.IS_REACT_ACT_ENVIRONMENT = true
  }
  expect(c.textContent).toBe('3')
})
