import { Suspense, lazy, use, useDeferredValue, useState, useTransition } from 'react'
import { describe, expect, it } from 'vitest'
import { act, click, deferred, mount } from './util'

const Read = ({ p }: { p: Promise<string> }) => <i>{use(p)}</i>

function Counter() {
  const [n, set] = useState(0)
  return <button onClick={() => set(n + 1)}>{n}</button>
}

describe('Suspense', () => {
  it('shows the fallback until the promise resolves', async () => {
    const d = deferred<string>()
    const { c } = await mount(
      <Suspense fallback={<b>loading</b>}>
        <Read p={d.promise} />
      </Suspense>,
    )
    expect(c.innerHTML).toBe('<b>loading</b>')
    await act(async () => d.resolve('done'))
    expect(c.innerHTML).toBe('<i>done</i>')
  })

  it('renders an already resolved promise after one fallback at most', async () => {
    const p = Promise.resolve('ready')
    const { c } = await mount(
      <Suspense fallback="loading">
        <Read p={p} />
      </Suspense>,
    )
    expect(c.innerHTML).toBe('<i>ready</i>')
  })

  it('suspends only the nearest boundary', async () => {
    const d = deferred<string>()
    const { c } = await mount(
      <Suspense fallback="outer">
        <u>shell</u>
        <Suspense fallback={<b>inner</b>}>
          <Read p={d.promise} />
        </Suspense>
      </Suspense>,
    )
    expect(c.innerHTML).toBe('<u>shell</u><b>inner</b>')
    await act(async () => d.resolve('x'))
    expect(c.innerHTML).toBe('<u>shell</u><i>x</i>')
  })

  it('reveals siblings in one boundary together', async () => {
    const a = deferred<string>()
    const b = deferred<string>()
    const { c } = await mount(
      <Suspense fallback="loading">
        <Read p={a.promise} />
        <Read p={b.promise} />
      </Suspense>,
    )
    await act(async () => a.resolve('a'))
    expect(c.innerHTML).toBe('loading')
    await act(async () => b.resolve('b'))
    expect(c.innerHTML).toBe('<i>a</i><i>b</i>')
  })

  it('loads lazy components', async () => {
    const d = deferred<{ default: (props: { v: string }) => any }>()
    const Lazy = lazy(() => d.promise)
    const { c } = await mount(
      <Suspense fallback="loading">
        <Lazy v="lazy" />
      </Suspense>,
    )
    expect(c.innerHTML).toBe('loading')
    await act(async () => d.resolve({ default: ({ v }) => <i>{v}</i> }))
    expect(c.innerHTML).toBe('<i>lazy</i>')
  })

  it('keeps the state of a lazy component when another lazy of the same component takes its place', async () => {
    // As Flight does for each payload it reads: a new lazy for the same client component.
    const A = lazy(async () => ({ default: Counter }))
    const B = lazy(async () => ({ default: Counter }))
    const App = ({ L }: { L: typeof A }) => (
      <Suspense fallback="loading">
        <L />
      </Suspense>
    )
    const { c, render } = await mount(<App L={A} />)
    await act(async () => {})
    const button = c.querySelector('button')!
    await click(button)
    await render(<App L={B} />)
    await act(async () => {})
    expect(c.querySelector('button')).toBe(button)
    expect(button.textContent).toBe('1')
  })

  it('hides existing content without losing its state when an urgent update suspends', async () => {
    const d = deferred<string>()
    const App = ({ p }: { p?: Promise<string> }) => (
      <Suspense fallback={<b>loading</b>}>
        <Counter />
        {p && <Read p={p} />}
      </Suspense>
    )
    const { c, render } = await mount(<App />)
    const button = c.querySelector('button')!
    await click(button)
    await render(<App p={d.promise} />)
    expect(c.querySelector('b')!.textContent).toBe('loading')
    expect(c.querySelector('button')).toBe(button)
    expect(button.style.display).toBe('none')
    await act(async () => d.resolve('x'))
    expect(c.querySelector('button')).toBe(button)
    expect(button.style.display).toBe('')
    expect(c.textContent).toBe('1x')
  })

  it('keeps the old content on screen when a transition suspends', async () => {
    const promises: Record<string, ReturnType<typeof deferred<string>>> = { a: deferred(), b: deferred() }
    promises.a.resolve('A')
    let go!: (k: string) => void
    function App() {
      const [k, setK] = useState('a')
      const [pending, start] = useTransition()
      go = (next) => start(() => setK(next))
      return (
        <>
          <u>{pending ? 'pending' : 'idle'}</u>
          <Suspense fallback={<b>loading</b>}>
            <Read p={promises[k].promise} />
          </Suspense>
        </>
      )
    }
    const { c } = await mount(<App />)
    expect(c.innerHTML).toBe('<u>idle</u><i>A</i>')
    await act(async () => go('b'))
    expect(c.innerHTML).toBe('<u>pending</u><i>A</i>')
    await act(async () => promises.b.resolve('B'))
    expect(c.innerHTML).toBe('<u>idle</u><i>B</i>')
  })

  it('shows the fallback of a boundary that is new in a transition', async () => {
    const d = deferred<string>()
    let go!: () => void
    function App() {
      const [show, setShow] = useState(false)
      const [, start] = useTransition()
      go = () => start(() => setShow(true))
      return show ? (
        <Suspense fallback={<b>loading</b>}>
          <Read p={d.promise} />
        </Suspense>
      ) : (
        <u>start</u>
      )
    }
    const { c } = await mount(<App />)
    await act(async () => go())
    expect(c.innerHTML).toBe('<b>loading</b>')
    await act(async () => d.resolve('x'))
    expect(c.innerHTML).toBe('<i>x</i>')
  })

  it('useDeferredValue keeps showing the old result while the new one loads', async () => {
    const promises: Record<string, ReturnType<typeof deferred<string>>> = { a: deferred(), b: deferred() }
    promises.a.resolve('A')
    function App({ k }: { k: string }) {
      const d = useDeferredValue(k)
      return (
        <>
          <u>{k}</u>
          <Suspense fallback={<b>loading</b>}>
            <Read p={promises[d].promise} />
          </Suspense>
        </>
      )
    }
    const { c, render } = await mount(<App k="a" />)
    await render(<App k="b" />)
    expect(c.innerHTML).toBe('<u>b</u><i>A</i>')
    await act(async () => promises.b.resolve('B'))
    expect(c.innerHTML).toBe('<u>b</u><i>B</i>')
  })

  it('an update outside the boundary is not blocked by suspended content', async () => {
    const d = deferred<string>()
    const App = ({ n }: { n: number }) => (
      <>
        <u>{n}</u>
        <Suspense fallback={<b>loading</b>}>
          <Read p={d.promise} />
        </Suspense>
      </>
    )
    const { c, render } = await mount(<App n={1} />)
    await render(<App n={2} />)
    expect(c.innerHTML).toBe('<u>2</u><b>loading</b>')
    await act(async () => d.resolve('x'))
    expect(c.innerHTML).toBe('<u>2</u><i>x</i>')
  })

  it('does not run effects of content that never appeared, and runs them once it does', async () => {
    const d = deferred<string>()
    const log: string[] = []
    function Child({ p }: { p: Promise<string> }) {
      const v = use(p)
      const [n] = useState(() => (log.push('init'), 0))
      return (
        <i ref={() => void log.push('ref')}>
          {v}
          {n}
        </i>
      )
    }
    const { c } = await mount(
      <Suspense fallback="loading">
        <Child p={d.promise} />
      </Suspense>,
    )
    expect(log).toEqual([])
    await act(async () => d.resolve('x'))
    expect(c.innerHTML).toBe('<i>x0</i>')
    expect(log).toEqual(['init', 'ref'])
  })
})
