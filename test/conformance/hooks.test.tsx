import {
  cloneElement,
  createContext,
  forwardRef,
  memo,
  use,
  useCallback,
  useContext,
  useDeferredValue,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactElement,
  type ReactNode,
  type Ref,
} from 'react'
import { flushSync } from 'react-dom'
import { describe, expect, it } from 'vitest'
import { act, click, mount } from './util'

describe('state', () => {
  it('runs a lazy initializer once and applies functional updates in order', async () => {
    let inits = 0
    function App() {
      const [n, set] = useState(() => ++inits)
      return (
        <button
          onClick={() => {
            set(10)
            set((x) => x + 1)
            set((x) => x * 2)
          }}
        >
          {n}
        </button>
      )
    }
    const { c } = await mount(<App />)
    await click(c.querySelector('button'))
    expect(c.textContent).toBe('22')
    expect(inits).toBe(1)
  })

  it('does not re-render children or run effects when the state is unchanged', async () => {
    let childRenders = 0
    let effects = 0
    const Child = () => {
      childRenders++
      return null
    }
    function App() {
      const [n, set] = useState(1)
      useEffect(() => {
        effects++
      })
      return (
        <button onClick={() => set(1)}>
          {n}
          <Child />
        </button>
      )
    }
    const { c } = await mount(<App />)
    await click(c.querySelector('button'))
    await click(c.querySelector('button'))
    expect([childRenders, effects]).toEqual([1, 1])
  })

  it('supports updating state during render to derive it from props', async () => {
    let renders = 0
    function App({ id }: { id: number }) {
      const [prev, setPrev] = useState(id)
      const [count, setCount] = useState(0)
      if (prev !== id) {
        setPrev(id)
        setCount(0)
      }
      renders++
      return <button onClick={() => setCount(count + 1)}>{id}:{count}</button>
    }
    const { c, render } = await mount(<App id={1} />)
    await click(c.querySelector('button'))
    expect(c.textContent).toBe('1:1')
    renders = 0
    await render(<App id={2} />)
    expect(c.textContent).toBe('2:0')
    expect(renders).toBe(2)
  })

  it('useReducer supports an init function and keeps dispatch stable', async () => {
    const dispatches = new Set<unknown>()
    function App() {
      const [s, dispatch] = useReducer((s: number, a: { by: number }) => s + a.by, 5, (x) => x * 2)
      dispatches.add(dispatch)
      return <button onClick={() => dispatch({ by: 3 })}>{s}</button>
    }
    const { c } = await mount(<App />)
    await click(c.querySelector('button'))
    expect(c.textContent).toBe('13')
    expect(dispatches.size).toBe(1)
  })

  it('flushSync applies updates before returning', async () => {
    let set!: (n: number) => void
    function App() {
      const [n, s] = useState(0)
      set = s
      return <p>{n}</p>
    }
    const { c } = await mount(<App />)
    let seen = ''
    await act(async () => {
      flushSync(() => set(1))
      seen = c.textContent!
    })
    expect(seen).toBe('1')
  })

  it('ignores updates on unmounted components', async () => {
    let set!: (n: number) => void
    function Child() {
      set = useState(0)[1]
      return <p>child</p>
    }
    const { c, render } = await mount(<Child />)
    await render(<i>gone</i>)
    await act(async () => set(1))
    expect(c.innerHTML).toBe('<i>gone</i>')
  })
})

describe('memoization', () => {
  it('useMemo and useCallback recompute only when dependencies change', async () => {
    let computes = 0
    const seen = new Set<unknown>()
    function App({ a, b }: { a: number; b: number }) {
      const v = useMemo(() => (computes++, a * 2), [a])
      seen.add(useCallback(() => a, [a]))
      return (
        <p>
          {v},{b}
        </p>
      )
    }
    const { c, render } = await mount(<App a={1} b={1} />)
    await render(<App a={1} b={2} />)
    expect([computes, seen.size]).toEqual([1, 1])
    await render(<App a={2} b={2} />)
    expect([computes, seen.size, c.textContent]).toEqual([2, 2, '4,2'])
  })

  it('memo skips rendering for shallowly equal props but not for state or context changes', async () => {
    const Ctx = createContext(0)
    let renders = 0
    const Inner = memo(function Inner({ label }: { label: string }) {
      const ctx = useContext(Ctx)
      const [n, set] = useState(0)
      renders++
      return (
        <button onClick={() => set(n + 1)}>
          {label}
          {ctx}
          {n}
        </button>
      )
    })
    const App = ({ ctx, x }: { ctx: number; x: number }) => (
      <Ctx.Provider value={ctx}>
        <i>{x}</i>
        <Inner label="a" />
      </Ctx.Provider>
    )
    const { c, render } = await mount(<App ctx={1} x={1} />)
    await render(<App ctx={1} x={2} />)
    expect(renders).toBe(1)
    await click(c.querySelector('button'))
    expect(renders).toBe(2)
    await render(<App ctx={2} x={2} />)
    expect(renders).toBe(3)
    expect(c.querySelector('button')!.textContent).toBe('a21')
  })

  it('memo accepts a custom comparison', async () => {
    let renders = 0
    const Inner = memo(
      ({ v }: { v: { id: number } }) => (renders++, (<p>{v.id}</p>)),
      (a, b) => a.v.id === b.v.id,
    )
    const { c, render } = await mount(<Inner v={{ id: 1 }} />)
    await render(<Inner v={{ id: 1 }} />)
    expect(renders).toBe(1)
    await render(<Inner v={{ id: 2 }} />)
    expect([renders, c.textContent]).toEqual([2, '2'])
  })
})

describe('context', () => {
  it('uses the default value, the nearest provider, and the context itself as a provider', async () => {
    const Ctx = createContext('default')
    const Show = () => <i>{useContext(Ctx)}</i>
    const { c } = await mount(
      <>
        <Show />
        <Ctx.Provider value="outer">
          <Show />
          <Ctx value="inner">
            <Show />
            <Ctx.Consumer>{(v) => <b>{v}</b>}</Ctx.Consumer>
          </Ctx>
        </Ctx.Provider>
      </>,
    )
    expect(c.innerHTML).toBe('<i>default</i><i>outer</i><i>inner</i><b>inner</b>')
  })

  it('updates consumers below components that did not re-render', async () => {
    const Ctx = createContext(0)
    let middleRenders = 0
    const Leaf = () => <i>{useContext(Ctx)}</i>
    const Conditional = ({ on }: { on: boolean }) => <b>{on ? use(Ctx) : 'off'}</b>
    const Middle = memo(() => {
      middleRenders++
      return (
        <>
          <Leaf />
          <Conditional on />
          <Ctx.Consumer>{(v) => <u>{v}</u>}</Ctx.Consumer>
        </>
      )
    })
    const App = ({ v }: { v: number }) => (
      <Ctx.Provider value={v}>
        <Middle />
      </Ctx.Provider>
    )
    const { c, render } = await mount(<App v={1} />)
    await render(<App v={2} />)
    expect(c.innerHTML).toBe('<i>2</i><b>2</b><u>2</u>')
    expect(middleRenders).toBe(1)
  })

  it('does not re-render consumers when the provider re-renders with the same value', async () => {
    const Ctx = createContext({ n: 0 })
    const value = { n: 1 }
    let renders = 0
    const Leaf = memo(() => {
      renders++
      return <i>{useContext(Ctx).n}</i>
    })
    const App = ({ x }: { x: number }) => (
      <Ctx.Provider value={value}>
        <b>{x}</b>
        <Leaf />
      </Ctx.Provider>
    )
    const { render } = await mount(<App x={1} />)
    await render(<App x={2} />)
    expect(renders).toBe(1)
  })

  it('lets a consumer whose state ends up unchanged keep its children, unless the value changed', async () => {
    const Ctx = createContext(0)
    let childRenders = 0
    const Child = () => {
      childRenders++
      return null
    }
    let flip!: () => void
    function Reader() {
      const v = useContext(Ctx)
      const [n, set] = useState(1)
      // Two updates that cancel out: the component renders, and finds its state as it was.
      flip = () => (set(2), set(1))
      return (
        <i>
          {v}:{n}
          <Child />
        </i>
      )
    }
    let setV!: (v: number) => void
    function App() {
      const [v, set] = useState(1)
      setV = set
      return (
        <Ctx.Provider value={v}>
          <Reader />
        </Ctx.Provider>
      )
    }
    const { c } = await mount(<App />)
    await act(async () => flip())
    expect([c.textContent, childRenders]).toEqual(['1:1', 1])
    await act(async () => (setV(2), flip()))
    expect([c.textContent, childRenders]).toEqual(['2:1', 2])
  })

  it('settles when a consumer keeps its node in state through a ref that changes on every render', async () => {
    // Radix UI does this: its Slot merges refs into a new function on each render, so the node is
    // detached and attached again in every commit, and the component sets the same node again.
    const Ctx = createContext(0)
    let renders = 0
    const Slot = ({ children, ref }: { children: ReactElement<any>; ref: (n: HTMLElement | null) => void }) => {
      const own = children.props.ref
      return cloneElement(children, {
        ref: (n: HTMLElement | null) => {
          ref(n)
          own?.(n)
        },
      })
    }
    function Layer() {
      renders++
      useContext(Ctx)
      const [, setNode] = useState<HTMLElement | null>(null)
      const ref = useCallback((n: HTMLElement | null) => setNode(n), [])
      return (
        <Slot ref={ref}>
          <div />
        </Slot>
      )
    }
    let bump!: () => void
    function App() {
      const [n, set] = useState(0)
      bump = () => set(n + 1)
      return (
        <Ctx.Provider value={1}>
          <Layer />
          <p>{n}</p>
        </Ctx.Provider>
      )
    }
    const { c } = await mount(<App />)
    renders = 0
    await act(async () => bump())
    expect(c.querySelector('p')!.textContent).toBe('1')
    expect(renders).toBeLessThan(5)
  }, 5000)
})

describe('refs', () => {
  it('attaches object and callback refs, and detaches them on unmount', async () => {
    const obj: { current: HTMLDivElement | null } = { current: null }
    const log: string[] = []
    const App = ({ show }: { show: boolean }) =>
      show ? (
        <div ref={obj}>
          <p ref={(el) => void log.push(el ? el.tagName : 'null')} />
        </div>
      ) : null
    const { render } = await mount(<App show />)
    expect(obj.current!.tagName).toBe('DIV')
    await render(<App show={false} />)
    expect(obj.current).toBe(null)
    expect(log).toEqual(['P', 'null'])
  })

  it('runs the cleanup returned by a callback ref instead of calling it with null', async () => {
    const log: string[] = []
    const ref = (el: HTMLElement | null) => {
      log.push('attach ' + (el && el.tagName))
      return () => void log.push('cleanup')
    }
    const App = ({ show }: { show: boolean }) => (show ? <p ref={ref} /> : null)
    const { render } = await mount(<App show />)
    await render(<App show={false} />)
    expect(log).toEqual(['attach P', 'cleanup'])
  })

  it('re-attaches when the ref changes, and passes ref as a prop', async () => {
    const a = { current: null as HTMLInputElement | null }
    const b = { current: null as HTMLInputElement | null }
    const Input = ({ ref }: { ref: Ref<HTMLInputElement> }) => <input ref={ref} />
    const Old = forwardRef<HTMLInputElement, { children?: ReactNode }>((_props, ref) => <input ref={ref} />)
    const { c, render } = await mount(<Input ref={a} />)
    expect(a.current).toBe(c.querySelector('input'))
    await render(<Input ref={b} />)
    expect([a.current, b.current]).toEqual([null, c.querySelector('input')])
    await render(<Old ref={a} />)
    expect(a.current).toBe(c.querySelector('input'))
  })

  it('forwardRef passes null when no ref is given', async () => {
    const seen: unknown[] = []
    const Old = forwardRef<HTMLInputElement>((_props, ref) => {
      seen.push(ref)
      return null
    })
    await mount(<Old />)
    expect(seen).toEqual([null])
  })

  it('useRef keeps one object, and useImperativeHandle exposes a handle', async () => {
    const handle = { current: null as { get(): number } | null }
    const refs = new Set<unknown>()
    function Child({ ref, n }: { ref: Ref<{ get(): number }>; n: number }) {
      refs.add(useRef(0))
      useImperativeHandle(ref, () => ({ get: () => n }), [n])
      return null
    }
    const { render } = await mount(<Child ref={handle} n={1} />)
    await render(<Child ref={handle} n={2} />)
    expect(handle.current!.get()).toBe(2)
    expect(refs.size).toBe(1)
    await render(null)
    expect(handle.current).toBe(null)
  })
})

describe('other hooks', () => {
  it('useId is stable per component and unique between components', async () => {
    const seen: string[][] = [[], []]
    const A = ({ i }: { i: number }) => {
      seen[i].push(useId())
      return null
    }
    const App = ({ x }: { x: number }) => (
      <>
        <A i={0} key="a" />
        <A i={1} key={'b' + x} />
      </>
    )
    const { render } = await mount(<App x={1} />)
    await render(<App x={1} />)
    expect(seen[0][0]).toBe(seen[0][1])
    expect(seen[1][0]).toBe(seen[1][1])
    expect(seen[0][0]).not.toBe(seen[1][0])
  })

  it('useSyncExternalStore follows the store and unsubscribes', async () => {
    let value = 1
    const subs = new Set<() => void>()
    const subscribe = (cb: () => void) => (subs.add(cb), () => void subs.delete(cb))
    const set = (v: number) => {
      value = v
      subs.forEach((cb) => cb())
    }
    const Show = () => <i>{useSyncExternalStore(subscribe, () => value)}</i>
    const { c, render } = await mount(
      <>
        <Show />
        <Show />
      </>,
    )
    expect(subs.size).toBe(2)
    await act(async () => set(2))
    expect(c.innerHTML).toBe('<i>2</i><i>2</i>')
    await render(null)
    expect(subs.size).toBe(0)
  })

  it('useSyncExternalStore picks up a change made between render and subscription', async () => {
    let value = 1
    const subs = new Set<() => void>()
    const subscribe = (cb: () => void) => (subs.add(cb), () => void subs.delete(cb))
    const Show = () => <i>{useSyncExternalStore(subscribe, () => value)}</i>
    const Mutate = () => {
      useEffect(() => {
        value = 2 // no notification: the first component subscribed after this ran
      }, [])
      return null
    }
    const { c } = await mount(
      <>
        <Mutate />
        <Show />
      </>,
    )
    expect(c.innerHTML).toBe('<i>2</i>')
  })

  it('useSyncExternalStore lets its component keep its children when the store changes and changes back', async () => {
    let value = 1
    const subs = new Set<() => void>()
    const subscribe = (cb: () => void) => (subs.add(cb), () => void subs.delete(cb))
    const set = (v: number) => {
      value = v
      subs.forEach((cb) => cb())
    }
    let childRenders = 0
    const Child = () => {
      childRenders++
      return null
    }
    const Show = () => (
      <i>
        {useSyncExternalStore(subscribe, () => value)}
        <Child />
      </i>
    )
    const { c } = await mount(<Show />)
    // The first change schedules a render, which finds the snapshot as it was.
    await act(async () => (set(2), set(1)))
    expect([c.textContent, childRenders]).toEqual(['1', 1])
    await act(async () => set(3))
    expect([c.textContent, childRenders]).toEqual(['3', 2])
  })

  it('useSyncExternalStore settles when a store holds a node through a ref that changes on every render', async () => {
    // Ariakit does this: a disclosure puts its node into a store through a ref merged with the
    // ref it is given. When that ref is a new function on every render, the store is set to null
    // and back to the node in every commit, and the component that reads the store renders again.
    let node: HTMLElement | null = null
    const subs = new Set<() => void>()
    const subscribe = (cb: () => void) => (subs.add(cb), () => void subs.delete(cb))
    const setNode = (n: HTMLElement | null) => {
      node = n
      subs.forEach((cb) => cb())
    }
    let renders = 0
    const Disclosure = ({ ref }: { ref?: (n: HTMLElement | null) => void }) => {
      const own = useCallback((n: HTMLElement | null) => setNode(n), [])
      const merged = useMemo(() => (ref ? (n: HTMLElement | null) => (own(n), ref(n)) : own), [own, ref])
      return <button ref={merged} />
    }
    let change!: () => void
    function App() {
      renders++
      const [changing, setChanging] = useState(false)
      change = () => setChanging(true)
      const current = useSyncExternalStore(subscribe, () => node)
      return (
        <>
          <Disclosure ref={changing ? () => {} : undefined} />
          <p>{current ? current.localName : 'none'}</p>
        </>
      )
    }
    const { c } = await mount(<App />)
    renders = 0
    await act(async () => change())
    expect(c.querySelector('p')!.textContent).toBe('button')
    expect(renders).toBeLessThan(5)
  }, 5000)

  it('useDeferredValue settles on the latest value', async () => {
    const seen: string[] = []
    function App({ v }: { v: string }) {
      const d = useDeferredValue(v)
      seen.push(v + d)
      return <p>{d}</p>
    }
    const { c, render } = await mount(<App v="a" />)
    await render(<App v="b" />)
    expect(c.textContent).toBe('b')
    expect(seen).toEqual(['aa', 'ba', 'bb'])
  })
})
