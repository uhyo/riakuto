// An application written against `@types/react`, using only what riakuto also has: function
// components, hooks, refs as props, context, and events read through the fields that native events
// share with React's synthetic ones.
//
// It is type-checked twice (`npm run typecheck`): as is, against `@types/react`, and with `react`
// resolved to riakuto. The first run proves the file is valid React; the second proves that such
// code compiles against riakuto when only the import changes.
import * as React from 'react'
import {
  Activity,
  ViewTransition,
  Children,
  Fragment,
  Suspense,
  cloneElement,
  createContext,
  createElement,
  forwardRef,
  isValidElement,
  lazy,
  memo,
  startTransition,
  use,
  useActionState,
  useCallback,
  useContext,
  useDeferredValue,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useOptimistic,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
} from 'react'
import type {
  ButtonHTMLAttributes,
  CSSProperties,
  ChangeEvent,
  ComponentProps,
  ComponentPropsWithoutRef,
  ComponentRef,
  ComponentType,
  Context,
  Dispatch,
  ElementType,
  FC,
  FormEvent,
  FunctionComponent,
  HTMLAttributes,
  JSX,
  KeyboardEvent,
  MouseEvent,
  MouseEventHandler,
  PropsWithChildren,
  ReactElement,
  ReactNode,
  Ref,
  RefObject,
  SVGProps,
  SetStateAction,
} from 'react'

// --- context and reducer ----------------------------------------------------------------------
interface Todo {
  id: number
  text: string
  done: boolean
}
type Action = { type: 'add'; text: string } | { type: 'toggle'; id: number } | { type: 'clear' }

function reducer(todos: Todo[], action: Action): Todo[] {
  switch (action.type) {
    case 'add':
      return [...todos, { id: todos.length, text: action.text, done: false }]
    case 'toggle':
      return todos.map((t) => (t.id === action.id ? { ...t, done: !t.done } : t))
    case 'clear':
      return []
  }
}

interface Store {
  todos: Todo[]
  dispatch: Dispatch<Action>
}
const StoreContext: Context<Store | null> = createContext<Store | null>(null)
const ThemeContext = createContext<'light' | 'dark'>('light')

function useStore(): Store {
  const store = useContext(StoreContext)
  if (!store) throw new Error('no store')
  return store
}

function StoreProvider({ children }: PropsWithChildren) {
  const [todos, dispatch] = useReducer(reducer, [])
  const store = useMemo(() => ({ todos, dispatch }), [todos])
  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>
}

// --- components -------------------------------------------------------------------------------
interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  tone?: 'plain' | 'loud'
  icon?: ReactNode
}
const Button: FC<ButtonProps> = ({ tone = 'plain', icon, children, style, ...rest }) => {
  const merged: CSSProperties = { fontWeight: tone === 'loud' ? 700 : 400, padding: 4, ...style }
  return (
    <button type="button" {...rest} style={merged}>
      {icon}
      {children}
    </button>
  )
}
Button.displayName = 'Button'

const Icon = (props: SVGProps<SVGSVGElement>) => (
  <svg viewBox="0 0 16 16" width={16} height={16} aria-hidden="true" {...props}>
    <path d="M2 8h12" stroke="currentColor" strokeWidth={2} strokeLinecap="round" />
  </svg>
)

interface TextFieldProps extends Omit<ComponentPropsWithoutRef<'input'>, 'onChange'> {
  label: string
  onValue: (value: string) => void
  ref?: Ref<HTMLInputElement>
}
function TextField({ label, onValue, ref, ...rest }: TextFieldProps) {
  const id = useId()
  const handleChange = (e: ChangeEvent<HTMLInputElement>) => onValue(e.target.value)
  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape' && !e.shiftKey) e.currentTarget.blur()
  }
  return (
    <>
      <label htmlFor={id}>{label}</label>
      <input id={id} ref={ref} onChange={handleChange} onKeyDown={handleKeyDown} {...rest} />
    </>
  )
}

interface Handle {
  focus(): void
}
const Legacy = forwardRef<Handle, { placeholder?: string }>(function Legacy(props, ref) {
  const input = useRef<HTMLInputElement>(null)
  useImperativeHandle(ref, () => ({ focus: () => input.current?.focus() }), [])
  return <input ref={input} placeholder={props.placeholder} />
})

const Row = memo(function Row({ todo, onToggle }: { todo: Todo; onToggle: (id: number) => void }) {
  const onClick: MouseEventHandler<HTMLLIElement> = (e) => {
    e.stopPropagation()
    if (e.button === 0 && !e.defaultPrevented) onToggle(todo.id)
  }
  return (
    <li onClick={onClick} className={todo.done ? 'done' : undefined} data-id={todo.id}>
      {todo.text}
    </li>
  )
})

function List<T extends { id: number }>({ items, render }: { items: readonly T[]; render: (item: T) => ReactNode }) {
  return (
    <ul role="list">
      {items.map((item) => (
        <Fragment key={item.id}>{render(item)}</Fragment>
      ))}
    </ul>
  )
}

function Polymorphic<T extends ElementType = 'div'>({ as, ...rest }: { as?: T } & HTMLAttributes<HTMLElement>) {
  const Tag: ElementType = as ?? 'div'
  return <Tag {...rest} />
}

function Decorated({ children }: { children: ReactNode }) {
  return (
    <div>
      {Children.map(children, (child) =>
        isValidElement<{ className?: string }>(child) ? cloneElement(child, { className: 'decorated' }) : child,
      )}
      {Children.count(children)}
    </div>
  )
}

const Settings = lazy(async () => ({ default: Button }))
const withTitle =
  <P extends object>(Inner: ComponentType<P>, title: string): FunctionComponent<P> =>
  (props) => (
    <section title={title}>
      <Inner {...props} />
    </section>
  )
const TitledIcon = withTitle(Icon, 'icon')

// --- hooks ------------------------------------------------------------------------------------
function useOnline(): boolean {
  return useSyncExternalStore(
    (notify) => {
      window.addEventListener('online', notify)
      window.addEventListener('offline', notify)
      return () => {
        window.removeEventListener('online', notify)
        window.removeEventListener('offline', notify)
      }
    },
    () => navigator.onLine,
    () => true,
  )
}

function useToggle(initial = false): [boolean, () => void, Dispatch<SetStateAction<boolean>>] {
  const [on, setOn] = useState(initial)
  const toggle = useCallback(() => setOn((v) => !v), [])
  return [on, toggle, setOn]
}

function useSize(ref: RefObject<HTMLElement | null>) {
  const [size, setSize] = useState<{ width: number; height: number } | null>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const observer = new ResizeObserver(([entry]) => setSize(entry.contentRect))
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref])
  return size
}

// --- the app ----------------------------------------------------------------------------------
function Search({ results }: { results: Promise<string[]> }) {
  const names = use(results)
  const theme = use(ThemeContext)
  return <p className={theme}>{names.join(', ')}</p>
}

function AddForm() {
  const { dispatch } = useStore()
  const [error, submit, pending] = useActionState(async (_prev: string | null, data: FormData) => {
    const text = String(data.get('text') ?? '')
    if (!text) return 'empty'
    dispatch({ type: 'add', text })
    return null
  }, null)
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    if (!e.currentTarget.checkValidity()) e.preventDefault()
  }
  return (
    <form action={submit} onSubmit={onSubmit}>
      <input name="text" required aria-invalid={error != null} />
      <Button type="submit" disabled={pending} tone="loud" icon={<Icon />}>
        Add
      </Button>
      {error && <output role="alert">{error}</output>}
    </form>
  )
}

function App({ results }: { results: Promise<string[]> }) {
  const { todos, dispatch } = useStore()
  const [query, setQuery] = useState('')
  const deferred = useDeferredValue(query)
  const [isPending, start] = useTransition()
  const [optimistic, addOptimistic] = useOptimistic(todos, (state, text: string) => [...state, { id: -1, text, done: false }])
  const [open, toggleOpen] = useToggle()
  const online = useOnline()
  const box = useRef<HTMLDivElement>(null)
  const size = useSize(box)
  const legacy = useRef<Handle>(null)
  const timer = useRef<number | undefined>(undefined)

  useEffect(() => {
    timer.current = window.setTimeout(() => legacy.current?.focus(), 100)
    return () => window.clearTimeout(timer.current)
  }, [])

  const visible = useMemo(() => optimistic.filter((t) => t.text.includes(deferred)), [optimistic, deferred])
  const onMove = (e: MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    e.currentTarget.style.setProperty('--x', `${e.clientX - rect.left}px`)
  }
  const setInput = (node: HTMLInputElement | null) => {
    node?.setAttribute('data-ready', '')
  }

  return (
    <div ref={box} onMouseMove={onMove} style={{ opacity: isPending ? 0.5 : 1, width: size?.width }}>
      <TextField label="Filter" value={query} onValue={(v) => start(() => setQuery(v))} ref={setInput} autoComplete="off" />
      <Legacy ref={legacy} placeholder="legacy" />
      <List items={visible} render={(todo) => <Row todo={todo} onToggle={(id) => dispatch({ type: 'toggle', id })} />} />
      <AddForm />
      <Button
        onClick={(e) => {
          if (e.altKey) return
          startTransition(() => {
            addOptimistic('…')
            dispatch({ type: 'clear' })
          })
        }}
      >
        Clear
      </Button>
      <Button onClick={toggleOpen} aria-expanded={open}>
        {online ? 'Settings' : 'Offline'}
      </Button>
      <Suspense fallback={<span>Loading…</span>}>
        {open && <Settings tone="loud">Close</Settings>}
        <Search results={results} />
      </Suspense>
      <Activity mode={open ? 'visible' : 'hidden'}>
        <span>Kept</span>
      </Activity>
      <ViewTransition name="status" enter={{ default: 'fade', back: 'none' }} onUpdate={(instance, types) => void [instance.name, types.length]}>
        <span>{online ? 'Online' : 'Offline'}</span>
      </ViewTransition>
      <Polymorphic as="section" className="x" />
      <Decorated>
        <TitledIcon width={24} />
        {createElement('hr', { className: 'rule' })}
      </Decorated>
    </div>
  )
}

export function Main(props: ComponentProps<typeof App>): ReactElement {
  return (
    <React.StrictMode>
      <ThemeContext.Provider value="dark">
        <StoreProvider>
          <App {...props} />
        </StoreProvider>
      </ThemeContext.Provider>
    </React.StrictMode>
  )
}

export type RowRef = ComponentRef<typeof Legacy>
export type AppElement = JSX.Element
