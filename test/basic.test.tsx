import { expect, test, vi } from 'vitest'
import {
  act, createContext, createPortal, memo, useContext, useEffect, useLayoutEffect, useInsertionEffect, useMemo,
  useReducer, useRef, useState, useId, useImperativeHandle, useSyncExternalStore, ErrorBoundary, flushSync, Fragment, use,
} from 'riakuto'
import { click, mount } from './util'

test('renders elements, text, attributes and styles', async () => {
  const { c } = await mount(
    <div className="a" id="x" style={{ width: 10, opacity: 0.5 }} data-on={true} aria-hidden={false}>
      hello {1}
      {null}
      {false}
      <span hidden>!</span>
      <svg viewBox="0 0 1 1"><path strokeWidth={2} /></svg>
    </div>,
  )
  const div = c.firstElementChild as HTMLElement
  expect(div.className).toBe('a')
  expect(div.style.width).toBe('10px')
  expect(div.style.opacity).toBe('0.5')
  expect(div.getAttribute('data-on')).toBe('true')
  expect(div.getAttribute('aria-hidden')).toBe('false')
  expect(div.textContent).toBe('hello 1!')
  expect(div.querySelector('span')!.hidden).toBe(true)
  const path = div.querySelector('path')!
  expect(path.namespaceURI).toBe('http://www.w3.org/2000/svg')
  expect(path.getAttribute('stroke-width')).toBe('2')
  expect(div.querySelector('svg')!.getAttribute('viewBox')).toBe('0 0 1 1')
})

test('useState, events and batching', async () => {
  let renders = 0
  function Counter() {
    const [n, setN] = useState(0)
    renders++
    return <button onClick={() => { setN(n + 1); setN((x) => x + 1) }}>{n}</button>
  }
  const { c } = await mount(<Counter />)
  await click(c.querySelector('button'))
  expect(c.textContent).toBe('2')
  expect(renders).toBe(2)
})

test('updates from DOM events are flushed in a microtask', async () => {
  function Counter() {
    const [n, setN] = useState(0)
    return <button onClick={() => setN(n + 1)}>{n}</button>
  }
  const { c } = await mount(<Counter />)
  c.querySelector('button')!.click()
  expect(c.textContent).toBe('0')
  await Promise.resolve()
  expect(c.textContent).toBe('1')
})

test('keyed reorder keeps DOM nodes and state', async () => {
  let set: any
  function Item({ id }: { id: string }) {
    const [n] = useState(() => id + Math.random())
    return <li data-n={n}>{id}</li>
  }
  function List() {
    const [ids, setIds] = useState(['a', 'b', 'c', 'd'])
    set = setIds
    return <ul>{ids.map((id) => <Item key={id} id={id} />)}</ul>
  }
  const { c } = await mount(<List />)
  const before = new Map([...c.querySelectorAll('li')].map((li) => [li.textContent, li]))
  await act(() => set(['d', 'b', 'e', 'a']))
  const after = [...c.querySelectorAll('li')]
  expect(after.map((li) => li.textContent)).toEqual(['d', 'b', 'e', 'a'])
  expect(after[0]).toBe(before.get('d'))
  expect(after[1]).toBe(before.get('b'))
  expect(after[3]).toBe(before.get('a'))
  await act(() => set([]))
  expect(c.querySelectorAll('li').length).toBe(0)
})

test('conditional children and fragments are placed in order', async () => {
  let set: any
  function App() {
    const [on, setOn] = useState(false)
    set = setOn
    return (
      <div>
        <i>1</i>
        {on && <><b>2</b><b>3</b></>}
        {[<u key="x">4</u>]}
        {on ? 'text' : null}
        <i>5</i>
      </div>
    )
  }
  const { c } = await mount(<App />)
  expect(c.textContent).toBe('145')
  await act(() => set(true))
  expect(c.textContent).toBe('1234text5')
  await act(() => set(false))
  expect(c.textContent).toBe('145')
})

test('effect ordering and cleanup', async () => {
  const log: string[] = []
  function Child({ v }: { v: number }) {
    useInsertionEffect(() => { log.push('insertion ' + v); return () => log.push('~insertion ' + v) }, [v])
    useLayoutEffect(() => { log.push('layout ' + v); return () => log.push('~layout ' + v) }, [v])
    useEffect(() => { log.push('effect ' + v); return () => log.push('~effect ' + v) }, [v])
    return null
  }
  function App({ v }: { v: number }) {
    useEffect(() => { log.push('parent effect'); }, [])
    return <Child v={v} />
  }
  const { root } = await mount(<App v={1} />)
  expect(log).toEqual(['insertion 1', 'layout 1', 'effect 1', 'parent effect'])
  log.length = 0
  await act(() => root.render(<App v={2} />))
  expect(log).toEqual(['~insertion 1', 'insertion 2', '~layout 1', 'layout 2', '~effect 1', 'effect 2'])
  log.length = 0
  await act(() => root.unmount())
  expect(log).toEqual(['~insertion 2', '~layout 2', '~effect 2'])
})

test('context reaches consumers through memo bailouts', async () => {
  const Ctx = createContext('default')
  let middleRenders = 0
  const Leaf = () => <span>{useContext(Ctx)}</span>
  const Middle = memo(() => { middleRenders++; return <Leaf /> })
  let set: any
  function App() {
    const [v, setV] = useState('a')
    set = setV
    return <Ctx value={v}><Middle /><Ctx.Consumer>{(x: string) => x.toUpperCase()}</Ctx.Consumer></Ctx>
  }
  const { c } = await mount(<><App /><Leaf /></>)
  expect(c.textContent).toBe('aAdefault')
  await act(() => set('b'))
  expect(c.textContent).toBe('bBdefault')
  expect(middleRenders).toBe(1)
})

test('memo skips re-rendering and setState with the same value bails out', async () => {
  let childRenders = 0, parentRenders = 0, set: any
  const Child = memo(({ v }: { v: number }) => { childRenders++; return <i>{v}</i> })
  function App() {
    const [n, setN] = useState(0)
    set = setN
    parentRenders++
    return <div><Child v={1} />{n}</div>
  }
  await mount(<App />)
  await act(() => set(1))
  await act(() => set(1))
  await act(() => set(1))
  expect(childRenders).toBe(1)
  expect(parentRenders).toBeLessThanOrEqual(3)
})

test('refs: objects, callbacks with cleanup, ref as a prop, imperative handle', async () => {
  const log: any[] = []
  const obj = { current: null as any }
  function Input(props: { ref: any }) {
    const inner = useRef<any>(null)
    useImperativeHandle(props.ref, () => ({ tag: () => inner.current.tagName }), [])
    return <input ref={inner} />
  }
  const handle = { current: null as any }
  function App({ show }: { show: boolean }) {
    return show ? (
      <div ref={obj}>
        <p ref={(n: any) => { log.push('attach ' + n.tagName); return () => log.push('cleanup') }} />
        <Input ref={handle} />
      </div>
    ) : null
  }
  const { root } = await mount(<App show />)
  expect(obj.current.tagName).toBe('DIV')
  expect(handle.current.tag()).toBe('INPUT')
  expect(log).toEqual(['attach P'])
  await act(() => root.render(<App show={false} />))
  expect(obj.current).toBe(null)
  expect(handle.current).toBe(null)
  expect(log).toEqual(['attach P', 'cleanup'])
})

test('useReducer, useMemo, useId and render-phase updates', async () => {
  let dispatch: any
  const ids = new Set<string>()
  function App() {
    const [s, d] = useReducer((s: number, a: number) => s + a, 1)
    dispatch = d
    const [derived, setDerived] = useState(0)
    if (derived !== s * 2) setDerived(s * 2)
    const m = useMemo(() => s * 10, [s])
    ids.add(useId())
    return <p>{s},{derived},{m}</p>
  }
  const { c } = await mount(<><App /><App /></>)
  await act(() => dispatch(4))
  expect(c.textContent).toBe('1,2,105,10,50')
  expect(ids.size).toBe(2)
})

test('portals render elsewhere and clean up', async () => {
  const target = document.createElement('div')
  const { c, root } = await mount(<div>in{createPortal(<b>out</b>, target)}</div>)
  expect(c.textContent).toBe('in')
  expect(target.innerHTML).toBe('<b>out</b>')
  await act(() => root.render(null))
  expect(target.innerHTML).toBe('')
})

test('ErrorBoundary catches render errors and can reset', async () => {
  let fail = true
  const onError = vi.fn()
  const Bomb = () => { if (fail) throw new Error('boom'); return <span>fine</span> }
  const { c } = await mount(
    <ErrorBoundary onError={onError} fallback={(e, reset) => <button onClick={reset}>{(e as Error).message}</button>}>
      <Bomb />
    </ErrorBoundary>,
  )
  expect(c.textContent).toBe('boom')
  expect(onError).toHaveBeenCalledTimes(1)
  fail = false
  await click(c.querySelector('button'))
  expect(c.textContent).toBe('fine')
})

test('ErrorBoundary catches errors thrown by effects and rejected promises', async () => {
  const Bomb = () => { useEffect(() => { throw new Error('late') }, []); return <span>ok</span> }
  const rejected = Promise.reject(new Error('nope'))
  rejected.catch(() => {})
  const Reader = () => use(rejected)
  const { c } = await mount(
    <>
      <ErrorBoundary fallback={(e) => (e as Error).message}><Bomb /></ErrorBoundary>
      <ErrorBoundary fallback={(e) => (e as Error).message}><Reader /></ErrorBoundary>
    </>,
  )
  expect(c.textContent).toBe('latenope')
})

test('controlled inputs follow state', async () => {
  function App() {
    const [v, setV] = useState('a')
    return <input value={v} onChange={(e: any) => setV(e.target.value.toUpperCase().slice(0, 3))} />
  }
  const { c } = await mount(<App />)
  const input = c.querySelector('input')!
  const type = (v: string) => act(() => { input.value = v; input.dispatchEvent(new Event('input', { bubbles: true })) })
  await type('ab')
  expect(input.value).toBe('AB')
  await type('ABCD')
  expect(input.value).toBe('ABC')
})

test('useSyncExternalStore', async () => {
  let value = 1
  const subs = new Set<() => void>()
  const store = {
    subscribe: (cb: () => void) => { subs.add(cb); return () => subs.delete(cb) },
    get: () => value,
    set: (v: number) => { value = v; subs.forEach((s) => s()) },
  }
  const App = () => <p>{useSyncExternalStore(store.subscribe, store.get)}</p>
  const { c, root } = await mount(<App />)
  await act(() => store.set(2))
  expect(c.textContent).toBe('2')
  await act(() => root.unmount())
  expect(subs.size).toBe(0)
})

test('flushSync applies updates synchronously', async () => {
  let set: any
  const App = () => { const [n, setN] = useState(0); set = setN; return <p>{n}</p> }
  const { c } = await mount(<App />)
  flushSync(() => set(5))
  expect(c.textContent).toBe('5')
})

test('keyed Fragment preserves state when moved', async () => {
  let swap: any
  const Stateful = ({ name }: { name: string }) => { const [id] = useState(name); return <i>{id}</i> }
  function App() {
    const [flip, setFlip] = useState(false)
    swap = () => setFlip(true)
    const a = <Fragment key="a"><Stateful name={flip ? 'x' : 'a'} /></Fragment>
    const b = <Fragment key="b"><Stateful name={flip ? 'y' : 'b'} /></Fragment>
    return <div>{flip ? [b, a] : [a, b]}</div>
  }
  const { c } = await mount(<App />)
  await act(() => swap())
  expect(c.textContent).toBe('ba')
})

test('a root tells its options about errors, in place of the console and the browser', async () => {
  const { createRoot } = await import('riakuto')
  type ReactNode = import('riakuto').ReactNode
  const log: string[] = []
  const reported: string[] = []
  const onError = (e: ErrorEvent) => {
    reported.push(e.message)
    e.preventDefault()
  }
  window.addEventListener('error', onError)
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  const Boom = ({ m }: { m: string }): ReactNode => {
    throw Error(m)
  }
  const c = document.createElement('div')
  const root = createRoot(c, {
    onCaughtError: (e, info) => void log.push('caught ' + (e as Error).message + (info.componentStack || '').replace(/\s+at /g, ' < ')),
    onUncaughtError: (e, info) => void log.push('uncaught ' + (e as Error).message + (info.componentStack || '').replace(/\s+at /g, ' < ')),
  })
  await act(() =>
    root.render(
      <ErrorBoundary fallback="caught" onError={(e) => void log.push('boundary ' + (e as Error).message)}>
        <p>
          <Boom m="one" />
        </p>
      </ErrorBoundary>,
    ),
  )
  expect(c.innerHTML).toBe('caught')
  // In development, `act` throws what nothing catches, as React's does: the root is told outside of it.
  const outsideOfAct = async (fn: () => void) => {
    fn()
    await new Promise((r) => setTimeout(r, 10))
  }
  await outsideOfAct(() => root.render(<Boom m="two" />))
  expect(c.innerHTML).toBe('')
  expect(log).toEqual(['caught one < Boom < p', 'boundary one', 'uncaught two < Boom'])
  expect(() => act(() => root.render(<Boom m="five" />))).toThrow('five')
  expect(log).toHaveLength(3)
  expect(error).not.toHaveBeenCalled()
  expect(reported).toEqual([])

  // Without the options: the console for what is caught, the browser for what is not.
  const plain = createRoot(document.createElement('div'))
  await act(() =>
    plain.render(
      <ErrorBoundary fallback="caught">
        <Boom m="three" />
      </ErrorBoundary>,
    ),
  )
  expect(error.mock.calls.map((args) => (args[0] as Error).message)).toEqual(['three'])
  await outsideOfAct(() => plain.render(<Boom m="four" />))
  expect(reported).toEqual(['four'])
  window.removeEventListener('error', onError)
  error.mockRestore()
})
