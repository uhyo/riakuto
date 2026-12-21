import { expect, test } from 'vitest'
import {
  act, flushSync, lazy, memo, startTransition, Suspense, use, useDeferredValue, useEffect, useLayoutEffect, useState, useTransition,
} from 'riakuto'
import { click, deferred, mount, tick } from './util'

const busy = (ms: number) => { const end = performance.now() + ms; while (performance.now() < end); }

test('Suspense shows the fallback, then the content', async () => {
  const d = deferred<string>()
  const Reader = () => <b>{use(d.promise)}</b>
  const { c } = await mount(<div><Suspense fallback={<i>loading</i>}><Reader /></Suspense>!</div>)
  expect(c.innerHTML).toBe('<div><i>loading</i>!</div>')
  await act(() => d.resolve('data'))
  expect(c.innerHTML).toBe('<div><b>data</b>!</div>')
})

test('an urgent update that suspends hides the content but keeps its state and DOM', async () => {
  const d = deferred<string>()
  let set: any
  const Reader = ({ p }: { p: any }) => <>{p ? use(p) : 'idle'}</>
  function Keeper() { const [id] = useState(() => Math.random()); return <input data-id={id} style={{ display: 'block' }} /> }
  function App() {
    const [p, setP] = useState<any>(null)
    set = setP
    return <Suspense fallback={<i>loading</i>}><Keeper /><span><Reader p={p} /></span></Suspense>
  }
  const { c } = await mount(<App />)
  const input = c.querySelector('input')!
  await act(() => set(d.promise))
  expect(c.querySelector('i')!.textContent).toBe('loading')
  expect(c.querySelector('input')).toBe(input)
  expect(input.style.display).toBe('none')
  await act(() => d.resolve('done'))
  expect(c.querySelector('i')).toBe(null)
  expect(c.querySelector('input')).toBe(input)
  expect(input.style.display).toBe('block')
  expect(c.textContent).toBe('done')
})

test('a transition that suspends keeps the old UI and reports isPending', async () => {
  const d = deferred<string>()
  let go: any
  const Reader = ({ p }: { p: any }) => <>{p ? use(p) : 'old'}</>
  function App() {
    const [p, setP] = useState<any>(null)
    const [pending, start] = useTransition()
    go = () => start(() => setP(d.promise))
    return <div>{pending ? 'pending:' : ''}<Suspense fallback="loading"><Reader p={p} /></Suspense></div>
  }
  const { c } = await mount(<App />)
  await act(() => go())
  expect(c.textContent).toBe('pending:old')
  await act(() => d.resolve('new'))
  expect(c.textContent).toBe('new')
})

test('a suspended transition does not block urgent updates or other transitions', async () => {
  const d = deferred<string>()
  let setP: any, setN: any, setM: any
  const Reader = ({ p }: { p: any }) => <>{p ? use(p) : 'old'}</>
  function App() {
    const [p, sp] = useState<any>(null); setP = sp
    const [n, sn] = useState(0); setN = sn
    const [m, sm] = useState(0); setM = sm
    return <div>{n},{m},<Suspense fallback="loading"><Reader p={p} /></Suspense></div>
  }
  const { c } = await mount(<App />)
  await act(() => startTransition(() => setP(d.promise)))
  expect(c.textContent).toBe('0,0,old')
  await act(() => setN(1))
  expect(c.textContent).toBe('1,0,old')
  await act(() => startTransition(() => setM(1)))
  expect(c.textContent).toBe('1,1,old')
  await act(() => d.resolve('new'))
  expect(c.textContent).toBe('1,1,new')
})

test('transition rendering is time-sliced and can be interrupted by urgent updates', async () => {
  let setN: any, setText: any
  const renders: number[] = []
  const Slow = memo(({ n }: { n: number }) => { busy(1); return <i>{n}</i> })
  function App() {
    const [n, sn] = useState(0); setN = sn
    const [text, st] = useState('a'); setText = st
    renders.push(n)
    return <div><p>{text}</p>{Array.from({ length: 60 }, (_, i) => <Slow key={i} n={n} />)}</div>
  }
  const { c } = await mount(<App />)
  startTransition(() => setN(1))
  await tick()
  await tick()
  // Still rendering in the background: nothing committed yet.
  expect(c.querySelector('i')!.textContent).toBe('0')
  // What an event does (here, flushSync) is rendered first.
  flushSync(() => setText('b'))
  expect(c.querySelector('p')!.textContent).toBe('b')
  expect(c.querySelector('i')!.textContent).toBe('0')
  await act()
  expect(c.querySelector('p')!.textContent).toBe('b')
  expect([...c.querySelectorAll('i')].every((i) => i.textContent === '1')).toBe(true)
})

test('a transition that something urgent interrupted is not rendered again where nothing changed', async () => {
  let setN: any, setText: any
  let rows = 0
  const Slow = memo(({ n }: { n: number }) => { rows++; busy(1); return <i>{n}</i> })
  function App() {
    const [n, sn] = useState(0); setN = sn
    const [text, st] = useState('a'); setText = st
    return <div><p>{text}</p>{Array.from({ length: 60 }, (_, i) => <Slow key={i} n={n} />)}</div>
  }
  const { c } = await mount(<App />)
  rows = 0
  startTransition(() => setN(1))
  await tick()
  await tick()
  const before = rows
  expect(before).toBeGreaterThan(0)
  expect(before).toBeLessThan(60)
  flushSync(() => setText('b'))
  await act()
  // Each row is rendered for the transition once: those that the interrupted render had rendered are taken from it.
  expect(rows).toBe(60)
  expect(c.textContent).toBe('b' + '1'.repeat(60))
})

test('updates are rebased: urgent update on top of a pending transition', async () => {
  let set: any
  function App() {
    const [list, setList] = useState<string[]>([])
    set = setList
    return <p>{list.join('')}</p>
  }
  const { c } = await mount(<App />)
  startTransition(() => set((l: string[]) => [...l, 'T']))
  set((l: string[]) => [...l, 'U'])
  await Promise.resolve()
  await tick()
  await act()
  expect(c.textContent).toBe('TU')
})

test('useDeferredValue lags behind urgent updates', async () => {
  let set: any
  const seen: string[] = []
  function App() {
    const [v, setV] = useState('a'); set = setV
    const d = useDeferredValue(v)
    seen.push(v + d)
    return <p>{v}{d}</p>
  }
  const { c } = await mount(<App />)
  await act(() => set('b'))
  expect(c.textContent).toBe('bb')
  expect(seen).toEqual(['aa', 'ba', 'bb'])
})

test('useDeferredValue keeps stale content while the new value suspends', async () => {
  const cache = new Map<string, any>()
  const load = (q: string) => { if (!cache.has(q)) cache.set(q, deferred<string>()); return cache.get(q) }
  load('a').resolve('A')
  await tick()
  let set: any
  const Results = ({ q }: { q: string }) => <b>{use(load(q).promise)}</b>
  function App() {
    const [q, setQ] = useState('a'); set = setQ
    const dq = useDeferredValue(q)
    return <div>{q}:<Suspense fallback="loading"><Results q={dq} /></Suspense></div>
  }
  const { c } = await mount(<App />)
  expect(c.textContent).toBe('a:A')
  await act(() => set('b'))
  expect(c.textContent).toBe('b:A')
  await act(() => load('b').resolve('B'))
  expect(c.textContent).toBe('b:B')
})

test('nested boundaries reveal independently and siblings start loading together', async () => {
  const a = deferred<string>(), b = deferred<string>()
  const started: string[] = []
  const A = () => { started.push('a'); return <>{use(a.promise)}</> }
  const B = () => { started.push('b'); return <>{use(b.promise)}</> }
  const { c } = await mount(
    <Suspense fallback="outer">
      <A />
      <Suspense fallback="inner"><B /></Suspense>
    </Suspense>,
  )
  expect(c.textContent).toBe('outer')
  await act(() => a.resolve('A'))
  expect(c.textContent).toBe('Ainner')
  await act(() => b.resolve('B'))
  expect(c.textContent).toBe('AB')
})

test('lazy components', async () => {
  const d = deferred<{ default: any }>()
  const Lazy = lazy(() => d.promise)
  const { c } = await mount(<Suspense fallback="loading"><Lazy name="x" /></Suspense>)
  expect(c.textContent).toBe('loading')
  await act(() => d.resolve({ default: ({ name }: { name: string }) => <b>{name}</b> }))
  expect(c.innerHTML).toBe('<b>x</b>')
})

test('effects inside a suspended tree run only once it is revealed', async () => {
  const d = deferred<string>()
  const log: string[] = []
  const Reader = () => { useEffect(() => { log.push('reader') }, []); return <>{use(d.promise)}</> }
  const Sibling = () => { useLayoutEffect(() => { log.push('sibling') }, []); return null }
  await mount(<Suspense fallback="..."><Sibling /><Reader /></Suspense>)
  expect(log).toEqual([])
  await act(() => d.resolve('x'))
  expect(log).toEqual(['sibling', 'reader'])
})

test('state updates inside a transition button click', async () => {
  function App() {
    const [tab, setTab] = useState('a')
    const [pending, start] = useTransition()
    return <button onClick={() => start(() => setTab('b'))}>{tab}{pending ? '…' : ''}</button>
  }
  const { c } = await mount(<App />)
  c.querySelector('button')!.click()
  await Promise.resolve()
  expect(c.textContent).toBe('a…')
  await act()
  expect(c.textContent).toBe('b')
})
