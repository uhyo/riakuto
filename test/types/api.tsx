// Signatures of hooks and top-level APIs.
import {
  ViewTransition,
  addTransitionType,
  Children,
  ErrorBoundary,
  Fragment,
  Profiler,
  StrictMode,
  Suspense,
  Activity,
  act,
  cloneElement,
  createContext,
  createElement,
  createPortal,
  createRef,
  createRoot,
  hydrateRoot,
  preconnect,
  prefetchDNS,
  preinit,
  preinitModule,
  preload,
  preloadModule,
  flushSync,
  forwardRef,
  isValidElement,
  lazy,
  memo,
  startTransition,
  use,
  useActionState,
  useCallback,
  useContext,
  useDebugValue,
  useDeferredValue,
  useEffect,
  useEffectEvent,
  useFormStatus,
  useId,
  useImperativeHandle,
  useInsertionEffect,
  useLayoutEffect,
  useMemo,
  useOptimistic,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
} from 'riakuto'
import { renderToString } from 'riakuto/server'
import type {
  ComponentProps,
  ComponentRef,
  Context,
  Dispatch,
  FC,
  JSX,
  PropsWithChildren,
  ReactElement,
  ReactNode,
  Ref,
  RefObject,
  SetStateAction,
} from 'riakuto'
import { is } from './helpers'
import type { Equal, Expect } from './helpers'

// --- state ------------------------------------------------------------------------------------
function State() {
  const [n, setN] = useState(0)
  is<number>()(n)
  is<Dispatch<SetStateAction<number>>>()(setN)
  setN(1)
  setN((prev) => prev + 1)
  // @ts-expect-error wrong state type
  setN('1')

  const [lazyValue] = useState(() => 'a')
  is<string>()(lazyValue)
  const [maybe, setMaybe] = useState<string>()
  is<string | undefined>()(maybe)
  setMaybe(undefined)

  type Action = { type: 'add'; by: number } | { type: 'reset' }
  const [count, dispatch] = useReducer((s: number, a: Action) => (a.type === 'add' ? s + a.by : 0), 0)
  is<number>()(count)
  dispatch({ type: 'add', by: 2 })
  // @ts-expect-error not an action
  dispatch({ type: 'nope' })
  // @ts-expect-error an action is required
  dispatch()

  const [tick, bump] = useReducer((x: number) => x + 1, 0)
  is<number>()(tick)
  bump()
  // @ts-expect-error this reducer takes no action
  bump(1)

  const [text] = useReducer((s: string, a: string) => s + a, 3, (i) => String(i))
  is<string>()(text)

  const [list, addOptimistic] = useOptimistic([1, 2], (state: number[], item: number) => [...state, item])
  is<number[]>()(list)
  addOptimistic(3)
  // @ts-expect-error wrong action type
  addOptimistic('3')
  const [flag, setFlag] = useOptimistic(false)
  is<boolean>()(flag)
  setFlag(true)
  setFlag((f) => !f)

  const [state, run, pending] = useActionState(async (prev: number, by: number) => prev + by, 0)
  is<number>()(state)
  is<boolean>()(pending)
  run(1)
  // @ts-expect-error payload is a number
  run('1')
  const [, submit] = useActionState(async (prev: string) => prev, '')
  submit()

  const deferred = useDeferredValue(n, 0)
  is<number>()(deferred)
  is<string>()(useId())
  return null
}

// --- refs -------------------------------------------------------------------------------------
function Refs({ ref }: { ref?: Ref<{ focus(): void }> }) {
  const el = useRef<HTMLInputElement>(null)
  is<RefObject<HTMLInputElement | null>>()(el)
  const counter = useRef(0)
  is<RefObject<number>>()(counter)
  const empty = useRef<number>()
  is<RefObject<number | undefined>>()(empty)
  is<RefObject<HTMLDivElement | null>>()(createRef<HTMLDivElement>())

  useImperativeHandle(ref, () => ({ focus: () => el.current?.focus() }), [])
  // @ts-expect-error the handle must match the ref's type
  useImperativeHandle(ref, () => ({}))

  return (
    <>
      <input ref={el} />
      <input
        ref={(node) => {
          is<HTMLInputElement | null>()(node)
          return () => {}
        }}
      />
      {/* @ts-expect-error a ref to an input cannot be attached to a canvas */}
      <canvas ref={el} />
    </>
  )
}

// --- effects, memo, context, use --------------------------------------------------------------
const Theme = createContext<'light' | 'dark'>('light')
is<Context<'light' | 'dark'>>()(Theme)

function Effects({ promise }: { promise: Promise<string> }) {
  useEffect(() => {}, [])
  useLayoutEffect(() => () => {})
  useInsertionEffect(() => undefined, [1, 'a'])
  // @ts-expect-error an effect returns nothing or a cleanup function
  useEffect(() => 1)
  // @ts-expect-error the cleanup of an async effect would be lost
  useEffect(async () => {})

  is<number>()(useMemo(() => 1, []))
  const cb = useCallback((a: number) => String(a), [])
  is<(a: number) => string>()(cb)
  const ev = useEffectEvent((a: number) => String(a))
  is<(a: number) => string>()(ev)
  useDebugValue(1, (v) => v.toFixed())

  is<'light' | 'dark'>()(useContext(Theme))
  is<'light' | 'dark'>()(use(Theme))
  is<string>()(use(promise))
  // @ts-expect-error not a context or a promise
  use(1)

  const snapshot = useSyncExternalStore(
    (notify) => {
      window.addEventListener('online', notify)
      return () => window.removeEventListener('online', notify)
    },
    () => navigator.onLine,
  )
  is<boolean>()(snapshot)

  const [isPending, start] = useTransition()
  is<boolean>()(isPending)
  start(() => {})
  start(async () => {})
  startTransition(() => {})
  // @ts-expect-error a transition returns nothing (or a promise of nothing)
  startTransition(() => 1)

  const status = useFormStatus()
  is<boolean>()(status.pending)
  is<FormData | null>()(status.data)

  return (
    <Theme value="dark">
      <Theme.Provider value="light">
        <Theme.Consumer>{(theme) => (is<'light' | 'dark'>()(theme), theme)}</Theme.Consumer>
      </Theme.Provider>
      {/* @ts-expect-error not a theme */}
      <Theme value="blue" />
    </Theme>
  )
}

// --- components -------------------------------------------------------------------------------
interface ButtonProps {
  label: string
  tone?: 'plain' | 'loud'
  onPress?: () => void
}
const Button: FC<ButtonProps> = ({ label }) => <button>{label}</button>
Button.displayName = 'Button'
function Card({ title, children }: PropsWithChildren<{ title: string }>) {
  return (
    <section>
      <h1>{title}</h1>
      {children}
    </section>
  )
}
const AsyncComponent = async ({ id }: { id: number }) => <p>{id}</p>
function Generic<T>({ items, render }: { items: T[]; render: (item: T) => ReactNode }) {
  return <>{items.map(render)}</>
}

const MemoButton = memo(Button)
const MemoCompared = memo(Button, (a, b) => a.label === b.label)
const LazyButton = lazy(async () => ({ default: Button }))
const Input = forwardRef<HTMLInputElement, { label: string }>((props, ref) => {
  is<string>()(props.label)
  return <input ref={ref} aria-label={props.label} />
})

type _Props = [
  Expect<Equal<ComponentProps<typeof Button>, ButtonProps>>,
  Expect<Equal<ComponentProps<typeof MemoButton>, ButtonProps>>,
  Expect<Equal<ComponentProps<typeof LazyButton>, ButtonProps>>,
  Expect<Equal<ComponentProps<'a'>['href'], string | undefined>>,
  Expect<Equal<ComponentRef<'input'>, HTMLInputElement>>,
  Expect<Equal<ComponentRef<typeof Input>, HTMLInputElement>>,
  Expect<Equal<JSX.Element, ReactElement<any, any>> extends boolean ? true : false>,
]

function Components() {
  const inputRef = useRef<HTMLInputElement>(null)
  return (
    <StrictMode>
      <Button label="a" tone="loud" key="k" />
      {/* @ts-expect-error label is required */}
      <Button />
      {/* @ts-expect-error unknown prop */}
      <Button label="a" size={1} />
      {/* @ts-expect-error not a tone */}
      <Button label="a" tone="quiet" />
      <MemoButton label="a" />
      <MemoCompared label="a" />
      {/* @ts-expect-error label is required */}
      <MemoButton />
      <Activity mode="hidden" name="tab">
        <i />
      </Activity>
      <Activity>text</Activity>
      <ViewTransition
        name="hero"
        default="plain"
        enter={{ default: 'in', back: 'none' }}
        exit="auto"
        ref={(instance) => void (instance && is<string>()(instance.name))}
        onEnter={(instance, types) => {
          const animation = instance.new.animate({ opacity: [0, 1] }, 200)
          is<string[]>()(types)
          addTransitionType('back')
          return () => animation.cancel()
        }}
        onShare={(instance) => void instance.group.getAnimations()}
      >
        <i />
      </ViewTransition>
      <ViewTransition>text</ViewTransition>
      {/* @ts-expect-error a class is a string, or one for each type */}
      <ViewTransition update={1} />
      {/* @ts-expect-error not a mode */}
      <Activity mode="shown" />
      <Suspense fallback={<i>…</i>}>
        <LazyButton label="a" />
        <AsyncComponent id={1} />
        {/* @ts-expect-error label is a string */}
        <LazyButton label={1} />
      </Suspense>
      <Input label="name" ref={inputRef} />
      <Card title="t">
        text {1} {null} {[<i key="1" />, 'x']}
      </Card>
      {/* @ts-expect-error Card takes no render prop */}
      <Card title="t">{() => 1}</Card>
      <Generic items={[1, 2]} render={(n) => n.toFixed()} />
      <ErrorBoundary
        fallback={(error, reset) => {
          // Anything can be thrown, so the error has to be narrowed before use.
          is<unknown>()(error)
          return <button onClick={reset}>{error instanceof Error ? error.message : String(error)}</button>
        }}
        onError={(e, info) => {
          is<unknown>()(e)
          is<string | null | undefined>()(info.componentStack)
        }}
      >
        <Profiler id="p" onRender={() => {}}>
          <Fragment key="f">x</Fragment>
        </Profiler>
      </ErrorBoundary>
      <ErrorBoundary fallback="failed">x</ErrorBoundary>
      {/* @ts-expect-error the error is unknown, not an Error */}
      <ErrorBoundary fallback={(e: Error) => e.message} />
      {/* @ts-expect-error objects are not renderable */}
      <p>{{ a: 1 }}</p>
    </StrictMode>
  )
}

// --- elements ---------------------------------------------------------------------------------
const anchor = createElement('a', { href: '/' }, 'home')
is<ReactElement<JSX.IntrinsicElements['a'], 'a'>>()(anchor)
// @ts-expect-error href is a string
createElement('a', { href: 1 })
createElement(Button, { label: 'a', key: 1 })
// @ts-expect-error label is required
createElement(Button, {})
createElement('my-element', { anything: 1 })
declare const tag: string
createElement(tag, { id: 'a' }, 'child')
createElement(Fragment, null, 'a', 'b')

const cloned = cloneElement(<Button label="a" />, { label: 'b', key: 'k' })
is<string>()((cloned.props as ButtonProps).label)
const original = createElement(Button, { label: 'a' })
is<ReactElement<ButtonProps>['props']>()(cloneElement(original, { tone: 'loud' }).props)
// @ts-expect-error label is a string
cloneElement(original, { label: 1 })

declare const unknownValue: unknown
if (isValidElement<{ id: string }>(unknownValue)) is<string>()(unknownValue.props.id)

const mapped = Children.map(['a', 'b'] as ReactNode, (child) => <li>{child}</li>)
is<JSX.Element[] | null | undefined>()(mapped as JSX.Element[] | null | undefined)
is<number>()(Children.count(null))
Children.forEach(mapped, () => {})
Children.toArray(mapped).map((child) => child)

// --- roots ------------------------------------------------------------------------------------
const root = createRoot(document.body)
root.render(<Components />)
root.render('text')
// @ts-expect-error a component is not an element
root.render(Components)
root.unmount()
createRoot(document.createDocumentFragment())
createRoot(document.body, {
  identifierPrefix: 'a-',
  onCaughtError: (error: unknown, info) => void [error, info.componentStack],
  onUncaughtError: (error: unknown, info) => void [error, info.componentStack],
})
// @ts-expect-error not an option
createRoot(document.body, { onError: () => {} })
hydrateRoot(document.body, 'text', { onRecoverableError: (error: unknown, info) => void [error, info.componentStack], onCaughtError: () => {} })
// @ts-expect-error not a DOM node
createRoot('#root')
const hydrated = hydrateRoot(document, <Components />, { identifierPrefix: 'a-' })
hydrated.render('text')
hydrated.unmount()
hydrateRoot(document.body, 'text')
// @ts-expect-error what to hydrate is not optional
hydrateRoot(document.body)
createPortal(<p />, document.body, 'key')
is<number>()(flushSync(() => 1))
flushSync()

is<string>()(renderToString(<p />))
renderToString('text')
renderToString([1, null, <p key="p" />])
// @ts-expect-error not a node
renderToString({})
// --- the head ----------------------------------------------------------------------------------
prefetchDNS('https://a.example')
preconnect('https://a.example', { crossOrigin: 'use-credentials' })
preload('/f.woff2', { as: 'font', type: 'font/woff2', crossOrigin: 'anonymous', fetchPriority: 'high' })
// @ts-expect-error what it is has to be said
preload('/f.woff2', {})
preloadModule('/m.js', { integrity: 'sha' })
preinit('/a.css', { as: 'style', precedence: 'high' })
// @ts-expect-error only a stylesheet or a script
preinit('/a.png', { as: 'image' })
preinitModule('/m.js')
is<void>()(preload('/a.css', { as: 'style' }))
const head = (
  <>
    <link rel="stylesheet" href="/a.css" precedence="default" />
    <style href="a" precedence="default">{'p{}'}</style>
    <script async src="/a.js" />
    <title>a</title>
  </>
)

is<Promise<number>>()(act(() => 1))
is<Promise<number>>()(act(async () => 1))
is<Promise<void>>()(act())

export { State, Refs, Effects, head }
