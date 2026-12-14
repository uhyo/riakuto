// React Three Fiber: a renderer of its own (react-reconciler, which it bundles) inside the page's root. It renders
// the components below <Canvas> with React's hooks, so the hooks that `react` exports (riakuto/compat/renderers on
// riakuto) must work there too, and it bridges the contexts, <StrictMode> and <Activity> above <Canvas> into its tree with its-fine
// (riakuto/compat/its-fine on riakuto). The WebGL renderer is a stand-in: jsdom has no WebGL.
import {
  Activity,
  Component,
  createContext,
  forwardRef,
  lazy,
  memo,
  StrictMode,
  startTransition,
  Suspense,
  use,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  useTransition,
  type ReactNode,
} from 'react'
import { act, cleanup, render } from '@testing-library/react'
import { Canvas, useFrame, useThree, type RootState } from '@react-three/fiber'
import type { Group, Mesh, Scene } from 'three'
import { afterEach, beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest'

// What R3F calls on a renderer that it is given (`gl`), and nothing else: it renders nothing.
const fakeRenderer = (canvas: HTMLCanvasElement) => ({
  domElement: canvas,
  render() {},
  setSize() {},
  setPixelRatio() {},
  getPixelRatio: () => 1,
  setAnimationLoop() {},
  dispose() {},
  forceContextLoss() {},
  renderLists: { dispose() {} },
  shadowMap: { enabled: false, type: 0, needsUpdate: false },
  xr: { enabled: false, isPresenting: false, addEventListener() {}, removeEventListener() {}, setAnimationLoop() {} },
  info: { render: {}, memory: {} },
  outputColorSpace: 'srgb',
  toneMapping: 0,
})

beforeAll(() => {
  // <Canvas> measures its container, which jsdom does not lay out. (A browser measures 400 by 300.)
  if (!navigator.userAgent.includes('jsdom')) return
  globalThis.ResizeObserver ??= class {
    constructor(private cb: ResizeObserverCallback) {}
    observe(target: Element) {
      setTimeout(() => this.cb([{ target, contentRect: { width: 400, height: 300, top: 0, left: 0 } } as any], this as any))
    }
    unobserve() {}
    disconnect() {}
  } as any
  HTMLElement.prototype.getBoundingClientRect = function () {
    return { x: 0, y: 0, width: 400, height: 300, top: 0, left: 0, right: 400, bottom: 300, toJSON() {} } as DOMRect
  }
})

afterEach(cleanup)

/** Renders `children` in a <Canvas> of its own size, and gives the state of its R3F root once its scene has them. */
let state: RootState
function Probe() {
  state = useThree()
  return null
}
const canvas = (children: ReactNode) => (
  <div style={{ width: 400, height: 300 }}>
    <Canvas frameloop="never" gl={fakeRenderer as any}>
      <Probe />
      {children}
    </Canvas>
  </div>
)
const names = (scene: Scene = state.scene) => scene.children.map((c) => c.name).filter(Boolean)
// For what <Canvas> does once it has measured its container (a timer of ResizeObserver here), which `act` does not
// wait for, on React either. What follows in `act` is done when `act` returns, as on React: in development, `act`
// runs R3F's work too (riakuto/compat/renderers).
const settle = async (check: () => void) => vi.waitFor(check, { timeout: 2000, interval: 10 })
/** Runs `fn` in `act`, and checks that R3F did not warn of an update that was not wrapped in `act`. */
const inAct = (fn: () => void) => {
  const error = vi.spyOn(console, 'error')
  const before = error.mock.calls.length
  act(fn)
  expect(error.mock.calls.slice(before).filter((c) => String(c[0]).includes('not wrapped in act'))).toEqual([])
}

describe('React Three Fiber', () => {
  it('renders objects from the page, with the contexts above <Canvas>, and updates and unmounts them', async () => {
    const Theme = createContext('default')
    let setLabel!: (s: string) => void
    function Box({ label }: { label: string }) {
      const theme = useContext(Theme)
      return <mesh name={`${label}:${theme}`} position={[1, 2, 3]} />
    }
    function App() {
      const [label, set] = useState('first')
      setLabel = set
      return <Theme.Provider value="dark">{canvas(<Box label={label} />)}</Theme.Provider>
    }
    const { unmount } = render(<App />)
    await settle(() => expect(names()).toEqual(['first:dark']))
    const mesh = state.scene.children.find((c) => c.name) as Mesh
    expect(mesh.type).toBe('Mesh')
    expect(mesh.position.toArray()).toEqual([1, 2, 3])

    inAct(() => setLabel('second'))
    expect(names()).toEqual(['second:dark'])
    const scene = state.scene
    unmount()
    expect(names(scene)).toEqual([])
  })

  it('runs the hooks of components in its tree: state, effects, frames, and events', async () => {
    const log: string[] = []
    function Spinner() {
      const ref = useRef<Mesh>(null)
      const [clicks, click] = useReducer((n: number) => n + 1, 0)
      const [hovered, setHovered] = useState(false)
      const id = useId()
      const width = useThree((s) => s.size.width)
      useFrame((_, delta) => {
        ref.current!.rotation.x += delta
      })
      useLayoutEffect(() => {
        log.push(`layout ${ref.current?.type}`)
      }, [])
      useEffect(() => {
        log.push(`effect ${clicks}`)
        return () => void log.push(`cleanup ${clicks}`)
      }, [clicks])
      return (
        <mesh ref={ref} name="spinner" userData={{ id, width }} onClick={click} onPointerOver={() => setHovered(true)}>
          {clicks > 0 && <group name={`clicked ${clicks} ${hovered}`} />}
        </mesh>
      )
    }
    render(canvas(<Spinner />))
    await settle(() => expect(log).toEqual(['layout Mesh', 'effect 0']))
    const mesh = state.scene.getObjectByName('spinner') as Mesh
    expect(typeof mesh.userData.id).toBe('string')
    expect(mesh.userData.width).toBe(400)

    const handlers = (mesh as any).__r3f.handlers
    inAct(() => handlers.onPointerOver({}))
    inAct(() => handlers.onClick({}))
    expect(mesh.children.map((c) => c.name)).toEqual(['clicked 1 true'])
    expect(log).toEqual(['layout Mesh', 'effect 0', 'cleanup 0', 'effect 1'])

    act(() => {
      state.advance(1000)
      state.advance(1500)
    })
    expect(mesh.rotation.x).toBeGreaterThan(0)
  })

  it('runs class components, error boundaries, memo, forwardRef, lazy and Suspense in its tree', async () => {
    let bump!: () => void
    class Counter extends Component<{}, { n: number }> {
      state = { n: 0 }
      render() {
        bump = () => this.setState((s) => ({ n: s.n + 1 }))
        return <group name={`n${this.state.n}`} />
      }
    }
    class Boundary extends Component<{ children: ReactNode }, { error: string | null }> {
      state = { error: null as string | null }
      static getDerivedStateFromError(e: Error) {
        return { error: e.message }
      }
      render() {
        return this.state.error ? <group name={`caught ${this.state.error}`} /> : this.props.children
      }
    }
    function Thrower(): ReactNode {
      throw new Error('boom')
    }
    const Memoed = memo(() => <group name="memo" />)
    let forwarded: Group | null = null
    const Forwarded = forwardRef<Group>((_, ref) => <group ref={ref} name="forwarded" />)
    let load!: (m: { default: () => ReactNode }) => void
    const Lazy = lazy(() => new Promise<{ default: () => ReactNode }>((r) => (load = r)))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    // R3F reports the errors that a boundary caught with reportError(), as uncaught ones.
    const reported: string[] = []
    const onError = (e: ErrorEvent) => {
      reported.push(e.error?.message)
      e.preventDefault()
    }
    window.addEventListener('error', onError)
    onTestFinished(() => window.removeEventListener('error', onError))

    render(
      canvas(
        <>
          <Counter />
          <Boundary>
            <Thrower />
          </Boundary>
          <Memoed />
          <Forwarded ref={(g) => void (forwarded = g)} />
          <Suspense fallback={<group name="fallback" />}>
            <Lazy />
          </Suspense>
        </>,
      ),
    )
    await settle(() => expect(names()).toEqual(['n0', 'caught boom', 'memo', 'forwarded', 'fallback']))
    expect(forwarded!.name).toBe('forwarded')
    expect(reported).toContain('boom')

    inAct(() => bump())
    expect(names()).toEqual(['n1', 'caught boom', 'memo', 'forwarded', 'fallback'])
    await act(async () => load({ default: () => <group name="lazy" /> }))
    expect(names()).toEqual(['n1', 'caught boom', 'memo', 'forwarded', 'lazy'])
  })

  it('reads a promise with use() in its tree', async () => {
    let resolve!: (s: string) => void
    const p = new Promise<string>((r) => (resolve = r))
    function Reader() {
      return <group name={use(p)} />
    }
    render(
      canvas(
        <Suspense fallback={<group name="waiting" />}>
          <Reader />
        </Suspense>,
      ),
    )
    await settle(() => expect(names()).toEqual(['waiting']))
    await act(async () => resolve('read'))
    expect(names()).toEqual(['read'])
  })

  it.each(['startTransition', 'useTransition'])(
    'takes an update in %s as a transition: it keeps what is shown while the new one suspends',
    async (how) => {
      const ready = Object.assign(Promise.resolve('old'), { status: 'fulfilled', value: 'old' })
      let resolve!: (s: string) => void
      const later = new Promise<string>((r) => (resolve = r))
      let setPromise!: (p: Promise<string>) => void
      let start!: (fn: () => void) => void
      function Reader() {
        const [p, set] = useState<Promise<string>>(ready)
        setPromise = set
        return <group name={use(p)} />
      }
      function App() {
        // A transition that a component of the page starts, or one that `react` exports.
        start = how === 'useTransition' ? useTransition()[1] : startTransition
        return canvas(
          <Suspense fallback={<group name="fallback" />}>
            <Reader />
          </Suspense>,
        )
      }
      render(<App />)
      await settle(() => expect(names()).toEqual(['old']))
      start(() => setPromise(later))
      await new Promise((r) => setTimeout(r, 50))
      expect(names()).toEqual(['old'])
      await act(async () => resolve('new'))
      expect(names()).toEqual(['new'])
    },
  )

  it('hides its tree while an <Activity> above <Canvas> is hidden', async () => {
    const log: string[] = []
    function Watched() {
      useEffect(() => {
        log.push('mount')
        return () => void log.push('unmount')
      }, [])
      return <group name="watched" />
    }
    let setMode!: (m: 'visible' | 'hidden') => void
    function App() {
      const [mode, set] = useState<'visible' | 'hidden'>('visible')
      setMode = set
      return <Activity mode={mode}>{canvas(<Watched />)}</Activity>
    }
    render(<App />)
    await settle(() => expect(log).toEqual(['mount']))
    inAct(() => setMode('hidden'))
    expect(log).toEqual(['mount', 'unmount'])
    inAct(() => setMode('visible'))
    expect(log).toEqual(['mount', 'unmount', 'mount'])
  })

  it('throws from act what its tree throws and nothing catches, as React does', async () => {
    let fail!: () => void
    function Breaks() {
      const [broken, set] = useState(false)
      fail = () => set(true)
      if (broken) throw Error('scene broke')
      return <group name="whole" />
    }
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    onTestFinished(() => error.mockRestore())
    render(canvas(<Breaks />))
    await settle(() => expect(names()).toEqual(['whole']))
    // R3F's own root reports what its error boundary catches (`onCaughtError`), before <Canvas> throws it again.
    const reported: string[] = []
    const onError = (e: ErrorEvent) => {
      reported.push(e.error?.message) // a browser's `message` says "Uncaught Error: …"
      e.preventDefault()
    }
    window.addEventListener('error', onError)
    onTestFinished(() => window.removeEventListener('error', onError))
    expect(() => act(() => fail())).toThrow('scene broke')
    expect(reported).toEqual(['scene broke'])
  })

  it('takes <StrictMode> above <Canvas> into its tree', async () => {
    const renders = { strict: 0, loose: 0 }
    function Counted({ kind }: { kind: 'strict' | 'loose' }) {
      renders[kind]++
      return <group name={kind} />
    }
    render(<StrictMode>{canvas(<Counted kind="strict" />)}</StrictMode>)
    await settle(() => expect(names()).toEqual(['strict']))
    cleanup()
    render(canvas(<Counted kind="loose" />))
    await settle(() => expect(names()).toEqual(['loose']))
    // Development builds render twice under <StrictMode>, in R3F's renderer as in the page's.
    if (process.env.NODE_ENV !== 'production') expect(renders.strict).toBe(2 * renders.loose)
  })
})
