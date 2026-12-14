// The warnings of a development build, where riakuto has something of its own to say. What it
// shares with React is in test/conformance/warnings.test.tsx.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import {
  StrictMode,
  act,
  createRoot,
  useActionState,
  useCallback,
  useDeferredValue,
  useEffect,
  useEffectEvent,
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
import { mount } from './util'

let errors: string[] = []
beforeEach(() => {
  errors = []
  vi.spyOn(console, 'error').mockImplementation((message: string) => void errors.push(message))
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  vi.resetModules()
})

/** The rows of the table in a warning about hooks, as `[previous, next]`. */
const rows = (message: string) => [...message.matchAll(/^\d+\. (\S+)\s+(\S+)$/gm)].map((m) => [m[1], m[2]])

const subscribe = () => () => {}
const noop = () => {}

test('the table names each hook as it was written, whatever it is made of', async () => {
  function Every({ more }: { more?: boolean }) {
    useState(0)
    useReducer((s: number) => s, 0)
    useOptimistic(0)
    useEffect(noop)
    useLayoutEffect(noop)
    useInsertionEffect(noop)
    useMemo(() => 0, [])
    useCallback(noop, [])
    useRef(0)
    useId()
    useImperativeHandle({ current: 0 }, () => 0)
    useEffectEvent(noop)
    useDeferredValue(0)
    useSyncExternalStore(subscribe, () => 0)
    useTransition()
    useActionState(() => 0, 0)
    // eslint-disable-next-line react-hooks/rules-of-hooks
    if (more) useRef(0)
    return null
  }
  const c = document.createElement('div')
  const root = createRoot(c)
  await act(() => root.render(<Every />))
  expect(errors).toEqual([])
  await act(() => root.render(<Every more />))
  expect(errors).toHaveLength(1)
  expect(errors[0]).toContain('riakuto has detected a change in the order of Hooks called by Every.')
  const names = [
    'useState', 'useReducer', 'useOptimistic', 'useEffect', 'useLayoutEffect', 'useInsertionEffect', 'useMemo', 'useCallback', 'useRef',
    'useId', 'useImperativeHandle', 'useEffectEvent', 'useDeferredValue', 'useSyncExternalStore', 'useTransition', 'useActionState',
  ]
  expect(rows(errors[0])).toEqual([...names.map((n) => [n, n]), ['undefined', 'useRef']])
})

test('warns about a hook that is no longer called, once', async () => {
  function Fewer({ less }: { less?: boolean }) {
    useState(0)
    // eslint-disable-next-line react-hooks/rules-of-hooks
    if (!less) useEffect(noop)
    return null
  }
  const c = document.createElement('div')
  const root = createRoot(c)
  await act(() => root.render(<Fewer />))
  await act(() => root.render(<Fewer less />))
  expect(errors).toHaveLength(1)
  expect(rows(errors[0])).toEqual([['useState', 'useState'], ['useEffect', 'undefined']])
  // Another one of it does the same.
  const other = createRoot(document.createElement('div'))
  await act(() => other.render(<Fewer />))
  await act(() => other.render(<Fewer less />))
  expect(errors).toHaveLength(1)
})

test('a component may get hooks when it had none, and a StrictMode calls the same hooks twice', async () => {
  function Late({ on }: { on?: boolean }) {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    if (on) useState(0)
    return null
  }
  function Twice() {
    const [n, set] = useState(0)
    useEffect(noop)
    if (!n) set(1)
    return <p>{n}</p>
  }
  const c = document.createElement('div')
  const root = createRoot(c)
  await act(() => root.render(<Late />))
  await act(() =>
    root.render(
      <StrictMode>
        <Late on />
        <Twice />
      </StrictMode>,
    ),
  )
  expect(c.innerHTML).toBe('<p>1</p>')
  expect(errors).toEqual([])
})

test('warns about what is hydrated too', async () => {
  const { hydrateRoot } = await import('riakuto')
  const c = document.createElement('div')
  c.innerHTML = '<p></p><div></div><p></p>' // what a parser makes of <p><div></div></p>
  const Bad = () => (
    <p>
      <div />
    </p>
  )
  await act(() => void hydrateRoot(c, <Bad />))
  // And about what it causes: the markup is not what the client renders.
  const [nesting, ...rest] = errors.filter((e) => !e.startsWith('Hydration failed'))
  expect(nesting).toBe('In HTML, <div> cannot be a descendant of <p>.\nThis will cause a hydration error.')
  expect(rest).toEqual([])
  expect(errors.length).toBeGreaterThan(1)
})

test('a production build warns about nothing', async () => {
  vi.stubEnv('NODE_ENV', 'production')
  vi.resetModules()
  // Another instance of riakuto, which reads the environment when it is loaded.
  const production = await import('riakuto')
  function Bad({ flip }: { flip?: boolean }) {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    if (flip) production.useRef(0)
    production.useState(0)
    return production.createElement('p', null, [production.createElement('div', null), production.createElement('div', { key: 'a' }), production.createElement('div', { key: 'a' })])
  }
  const c = document.createElement('div')
  const root = production.createRoot(c)
  await production.act(() => root.render(production.createElement(Bad)))
  await production.act(() => root.render(production.createElement(Bad, { flip: true })))
  expect(c.innerHTML).toBe('<p><div></div><div></div><div></div></p>')
  expect(errors).toEqual([])
})

test('the same in a development build warns about all of it', async () => {
  function Bad({ flip }: { flip?: boolean }) {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    if (flip) useRef(0)
    useState(0)
    return <p>{[<div />, <div key="a" />, <div key="a" />]}</p>
  }
  const { c, root } = await mount(<Bad />)
  await act(() => root.render(<Bad flip />))
  expect(c.innerHTML).toBe('<p><div></div><div></div><div></div></p>')
  expect(errors.map((e) => e.slice(0, 40))).toEqual([
    'Each child in a list should have a uniqu',
    'Encountered two children with the same k',
    'In HTML, <div> cannot be a descendant of',
    'riakuto has detected a change in the ord',
  ])
})

test('a class without the class support of compat says how to load it', async () => {
  // As a class from outside the `react` alias would be: compat's Component was never imported.
  const Outside: any = class Outside {
    props: any
    constructor(props: any) {
      this.props = props
    }
    render() {
      return null
    }
  }
  Outside.prototype.isReactComponent = {}
  const caught: string[] = []
  const c = document.createElement('div')
  const root = createRoot(c, { onUncaughtError: (e: any) => void caught.push(e.message) })
  await act(() => root.render(<Outside />))
  expect(caught).toEqual([
    "Outside is a class component, but class support is not loaded. Extend Component or PureComponent from the same 'react' as the app, or import 'riakuto/compat/external-classes' once before rendering.",
  ])
  expect(() => renderToString(<Outside />)).toThrow('Outside is a class component, but class support is not loaded.')
})

test('warns about what React throws for: content of a void element, and inner HTML that is not { __html }', async () => {
  await mount(
    <div>
      <input>x</input>
      <br dangerouslySetInnerHTML={{ __html: 'x' }} />
      {/* @ts-expect-error: not { __html } */}
      <p dangerouslySetInnerHTML="x" />
      <p dangerouslySetInnerHTML={{ __html: 'x' }}>y</p>
      <textarea>{['a', 'b']}</textarea>
    </div>,
  )
  expect(errors).toEqual([
    'input is a void element tag and must neither have `children` nor use `dangerouslySetInnerHTML`.',
    'br is a void element tag and must neither have `children` nor use `dangerouslySetInnerHTML`.',
    '`props.dangerouslySetInnerHTML` must be in the form `{__html: ...}`. Please visit https://react.dev/link/dangerously-set-inner-html for more information.',
    'Can only set one of `children` or `props.dangerouslySetInnerHTML`.',
    'Use the `defaultValue` or `value` props instead of setting children on <textarea>.',
    '<textarea> can only have at most one child.',
  ])
})

test('also on an update', async () => {
  const { root } = await mount(<div className="a" />)
  await act(() => root.render(<div className={false as any} />))
  expect(errors).toEqual([
    'Received `false` for a non-boolean attribute `className`.\n\nIf you want to write it to the DOM, pass a string instead: className="false" or className={value.toString()}.\n\nIf you used to conditionally omit it with className={condition && value}, pass className={condition ? value : undefined} instead.',
  ])
})

test('a renderer that a library brings, on riakuto/compat, says to use riakuto/compat/renderers', async () => {
  // react-reconciler (as @react-three/fiber bundles it) sets `S` on React's internals as it is loaded.
  const compat: any = await import('../src/compat/index.js')
  compat.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE.S = () => {}
  expect(errors).toEqual([
    "riakuto: a library has brought a renderer of its own (react-reconciler, as @react-three/fiber has), which needs React's internals. Alias `react` to `riakuto/compat/renderers` instead of `riakuto/compat`: https://uhyo.github.io/riakuto/#libraries-that-bring-a-renderer-of-their-own",
  ])
  // riakuto/compat/renderers has those internals.
  const renderers: any = await import('../src/compat/renderers.js')
  renderers.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE.S = () => {}
  expect(errors).toHaveLength(1)
})
