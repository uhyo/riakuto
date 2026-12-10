// StrictMode in a development build: renders, initializers and updaters are called twice, and the
// effects and refs of what is mounted are taken down and put up again.
import {
  Component,
  StrictMode,
  Suspense,
  startTransition,
  use,
  useDeferredValue,
  useEffect,
  useInsertionEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { act, click, deferred, mount } from './util'

const log: string[] = []
const take = () => log.splice(0)

function Logger({ name, children }: { name: string; children?: ReactNode }) {
  useInsertionEffect(() => {
    log.push(`${name} insertion`)
    return () => void log.push(`${name} insertion cleanup`)
  }, [])
  useLayoutEffect(() => {
    log.push(`${name} layout`)
    return () => void log.push(`${name} layout cleanup`)
  }, [])
  useEffect(() => {
    log.push(`${name} effect`)
    return () => void log.push(`${name} effect cleanup`)
  }, [])
  return children ?? null
}

describe('StrictMode: rendering', () => {
  it('calls a component twice, and keeps its hooks between the two calls', async () => {
    take()
    const refs = new Set<object>()
    function App() {
      const ref = useRef(null)
      refs.add(ref)
      const [n] = useState(() => (log.push('init'), 1))
      const m = useMemo(() => (log.push('memo'), n * 2), [n])
      log.push(`render ${n} ${m}`)
      return <p>{m}</p>
    }
    const { c } = await mount(
      <StrictMode>
        <App />
      </StrictMode>,
    )
    expect(take()).toEqual(['init', 'init', 'memo', 'memo', 'render 1 2', 'render 1 2'])
    expect(refs.size).toBe(1)
    expect(c.innerHTML).toBe('<p>2</p>')
  })

  it('does not call a component twice outside of it', async () => {
    take()
    const Once = ({ name }: { name: string }) => (log.push(name), null)
    await mount(
      <>
        <Once name="outside" />
        <StrictMode>
          <Once name="inside" />
        </StrictMode>
      </>,
    )
    expect(take()).toEqual(['outside', 'inside', 'inside'])
  })

  it('calls updaters and reducers twice', async () => {
    let set!: (f: (n: number) => number) => void
    let dispatch!: (a: number) => void
    function App() {
      const [n, setN] = useState(0)
      const [sum, d] = useReducer((s: number, a: number) => (log.push(`reduce ${s}+${a}`), s + a), 0)
      set = setN
      dispatch = d
      return <p>{n} {sum}</p>
    }
    const { c } = await mount(
      <StrictMode>
        <App />
      </StrictMode>,
    )
    take()
    await act(async () => {
      set((n) => (log.push(`update ${n}`), n + 1))
      set((n) => (log.push(`update ${n}`), n + 1))
    })
    // The first updater may also have been called when it was dispatched.
    expect(take().filter((x) => x === 'update 1')).toEqual(['update 1', 'update 1'])
    expect(c.textContent).toBe('2 0')
    await act(async () => dispatch(5))
    const l = take()
    expect(l.length).toBeGreaterThanOrEqual(2)
    expect(new Set(l)).toEqual(new Set(['reduce 0+5']))
    expect(c.textContent).toBe('2 5')
  })

  it('renders twice on update too, and recomputes a memo twice when its dependencies change', async () => {
    function App({ v }: { v: number }) {
      const m = useMemo(() => (log.push(`memo ${v}`), v), [v])
      log.push(`render ${v}`)
      return <p>{m}</p>
    }
    const { c, render } = await mount(
      <StrictMode>
        <App v={1} />
      </StrictMode>,
    )
    take()
    await render(
      <StrictMode>
        <App v={2} />
      </StrictMode>,
    )
    expect(take()).toEqual(['memo 2', 'memo 2', 'render 2', 'render 2'])
    expect(c.textContent).toBe('2')
  })

  it('renders the initial value of useDeferredValue first, also in a transition', async () => {
    take()
    function App() {
      const v = useDeferredValue('final', 'initial')
      useEffect(() => void log.push(v), [v])
      return <p>{v}</p>
    }
    const { render } = await mount(null)
    await act(async () =>
      startTransition(() => {
        render(
          <StrictMode>
            <App />
          </StrictMode>,
        )
      }),
    )
    expect(take()).toEqual(['initial', 'initial', 'final'])
  })

  it('applies an update made during render once', async () => {
    take()
    function App({ v }: { v: number }) {
      const [seen, setSeen] = useState(v)
      const [changes, setChanges] = useState(0)
      if (seen !== v) {
        setSeen(v)
        setChanges((n) => n + 1)
      }
      return <p>{changes}</p>
    }
    const { c, render } = await mount(
      <StrictMode>
        <App v={1} />
      </StrictMode>,
    )
    await render(
      <StrictMode>
        <App v={2} />
      </StrictMode>,
    )
    expect(c.textContent).toBe('1')
  })

  it('runs the effects of a component that updates its state during render', async () => {
    take()
    function App() {
      const [n, setN] = useState(0)
      if (n === 0) setN(1)
      useEffect(() => {
        log.push('effect')
        return () => void log.push('cleanup')
      }, [])
      return <p>{n}</p>
    }
    const { c } = await mount(<App />)
    expect(take()).toEqual(['effect'])
    expect(c.textContent).toBe('1')
  })
})

describe('StrictMode: effects', () => {
  it('takes down the effects of what is mounted and runs them again', async () => {
    take()
    await mount(
      <StrictMode>
        <Logger name="parent">
          <Logger name="child" />
        </Logger>
      </StrictMode>,
    )
    expect(take()).toEqual([
      'child insertion', 'parent insertion',
      'child layout', 'parent layout',
      'child effect', 'parent effect',
      'parent layout cleanup', 'child layout cleanup',
      'parent effect cleanup', 'child effect cleanup',
      'child layout', 'parent layout',
      'child effect', 'parent effect',
    ])
  })

  it('does so for each mounted subtree in turn', async () => {
    const { render } = await mount(<StrictMode>{null}</StrictMode>)
    take()
    await render(
      <StrictMode>
        <Logger name="a" />
        <Logger name="b" />
      </StrictMode>,
    )
    expect(take().slice(6)).toEqual([
      'a layout cleanup', 'a effect cleanup', 'a layout', 'a effect',
      'b layout cleanup', 'b effect cleanup', 'b layout', 'b effect',
    ])
  })

  it('does not run effects again on update, nor those of what was already there', async () => {
    take()
    function App({ v, more }: { v: number; more?: boolean }) {
      useEffect(() => {
        log.push(`effect ${v}`)
        return () => void log.push(`cleanup ${v}`)
      }, [v])
      return more ? <Logger name="new" /> : null
    }
    const { render } = await mount(
      <StrictMode>
        <App v={1} />
      </StrictMode>,
    )
    expect(take()).toEqual(['effect 1', 'cleanup 1', 'effect 1'])
    await render(
      <StrictMode>
        <App v={2} />
      </StrictMode>,
    )
    expect(take()).toEqual(['cleanup 1', 'effect 2'])
    await render(
      <StrictMode>
        <App v={2} more />
      </StrictMode>,
    )
    expect(take()).toEqual(['new insertion', 'new layout', 'new effect', 'new layout cleanup', 'new effect cleanup', 'new layout', 'new effect'])
  })

  it('leaves the effects outside of it alone', async () => {
    take()
    await mount(
      <Logger name="outside">
        <StrictMode>
          <Logger name="inside" />
        </StrictMode>
      </Logger>,
    )
    expect(take().filter((x) => x.startsWith('outside'))).toEqual(['outside insertion', 'outside layout', 'outside effect'])
  })

  it('detaches and attaches refs', async () => {
    take()
    const object = { current: null as HTMLParagraphElement | null }
    const seen: (Element | null)[] = []
    function App() {
      useLayoutEffect(() => {
        seen.push(object.current)
        return () => void seen.push(object.current)
      }, [])
      return (
        <p ref={object}>
          <b ref={(el) => void log.push(el ? 'b' : 'null')} />
          <i
            ref={() => {
              log.push('i')
              return () => void log.push('i cleanup')
            }}
          />
        </p>
      )
    }
    const { c } = await mount(
      <StrictMode>
        <App />
      </StrictMode>,
    )
    const p = c.querySelector('p')
    expect(take()).toEqual(['b', 'i', 'null', 'i cleanup', 'b', 'i'])
    // The cleanup of the layout effect runs before the refs of its children are detached.
    expect(seen).toEqual([p, p, p])
    expect(object.current).toBe(p)
  })

  it('runs the effects of content that a Suspense boundary reveals again', async () => {
    take()
    const d = deferred<string>()
    const Data = () => <Logger name={use(d.promise)} />
    const { c } = await mount(
      <StrictMode>
        <Suspense fallback={<Logger name="fallback" />}>
          <Data />
        </Suspense>
      </StrictMode>,
    )
    take()
    await act(async () => d.resolve('data'))
    expect(c.innerHTML).toBe('')
    expect(take().filter((x) => x.startsWith('data'))).toEqual([
      'data insertion', 'data layout', 'data effect',
      'data layout cleanup', 'data effect cleanup',
      'data layout', 'data effect',
    ])
  })

  it('runs the effects of content that was hidden again when it is shown', async () => {
    const Read = ({ p }: { p?: Promise<unknown> }) => (p && use(p), null)
    const App = ({ p }: { p?: Promise<unknown> }) => (
      <StrictMode>
        <Suspense fallback="loading">
          <Logger name="content" />
          <Read p={p} />
        </Suspense>
      </StrictMode>
    )
    const { render } = await mount(<App />)
    const d = deferred()
    await render(<App p={d.promise} />)
    take()
    await act(async () => d.resolve())
    // Shown again, and then once more for the StrictMode. Its passive effects were never taken down.
    expect(take()).toEqual(['content layout', 'content layout cleanup', 'content effect cleanup', 'content layout', 'content effect'])
  })

  it('renders what is hydrated twice, and runs its effects once', async () => {
    take()
    const Text = () => (log.push('render'), (<p>text</p>))
    const App = () => (
      <StrictMode>
        <Logger name="app">
          <Text />
        </Logger>
      </StrictMode>
    )
    const c = document.createElement('div')
    document.body.append(c)
    c.innerHTML = renderToString(<App />)
    take()
    const p = c.querySelector('p')
    let root!: ReturnType<typeof hydrateRoot>
    await act(async () => {
      root = hydrateRoot(c, <App />)
    })
    expect(take()).toEqual(['render', 'render', 'app insertion', 'app layout', 'app effect'])
    expect(c.querySelector('p')).toBe(p)
    await act(async () => root.unmount())
    c.remove()
  })

  it('keeps state through it', async () => {
    function Counter() {
      const [n, setN] = useState(0)
      const [fromEffect, setFromEffect] = useState(0)
      useEffect(() => setFromEffect((x) => x + 1), [])
      return <button onClick={() => setN(n + 1)}>{n} {fromEffect}</button>
    }
    const { c } = await mount(
      <StrictMode>
        <Counter />
      </StrictMode>,
    )
    // The effect has run twice.
    expect(c.textContent).toBe('0 2')
    await click(c.querySelector('button'))
    expect(c.textContent).toBe('1 2')
  })
})

describe('StrictMode: class components', () => {
  it('calls the constructor and render twice, and mounts twice', async () => {
    take()
    class Life extends Component<{ v: number }, { n: number }> {
      constructor(props: { v: number }) {
        super(props)
        log.push('constructor')
        this.state = { n: 0 }
      }
      static getDerivedStateFromProps() {
        log.push('derive')
        return null
      }
      shouldComponentUpdate() {
        log.push('should')
        return true
      }
      componentDidMount() {
        log.push('mount')
      }
      componentDidUpdate() {
        log.push('update')
      }
      componentWillUnmount() {
        log.push('unmount')
      }
      render() {
        log.push('render')
        return this.props.v
      }
    }
    const { c, render } = await mount(
      <StrictMode>
        <Life v={1} />
      </StrictMode>,
    )
    expect(take()).toEqual(['constructor', 'constructor', 'derive', 'derive', 'render', 'render', 'mount', 'unmount', 'mount'])
    await render(
      <StrictMode>
        <Life v={2} />
      </StrictMode>,
    )
    expect(take()).toEqual(['derive', 'derive', 'should', 'should', 'render', 'render', 'update'])
    expect(c.textContent).toBe('2')
  })

  it('calls the legacy lifecycles once', async () => {
    take()
    class Legacy extends Component<{ v: number }> {
      UNSAFE_componentWillMount() {
        log.push('willMount')
      }
      UNSAFE_componentWillReceiveProps() {
        log.push('willReceiveProps')
      }
      UNSAFE_componentWillUpdate() {
        log.push('willUpdate')
      }
      render() {
        return this.props.v
      }
    }
    const { render } = await mount(
      <StrictMode>
        <Legacy v={1} />
      </StrictMode>,
    )
    expect(take()).toEqual(['willMount'])
    await render(
      <StrictMode>
        <Legacy v={2} />
      </StrictMode>,
    )
    expect(take()).toEqual(['willReceiveProps', 'willUpdate'])
  })
})
