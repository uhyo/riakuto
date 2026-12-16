// Element model. Symbols match React's so elements are recognisable by the ecosystem.
import type {
  Attributes,
  ComponentProps,
  Context,
  ErrorBoundaryProps,
  ExoticComponent,
  ForwardRefExoticComponent,
  ForwardRefRenderFunction,
  FunctionComponent,
  JSX,
  JSXElementConstructor,
  LazyExoticComponent,
  MemoExoticComponent,
  NamedExoticComponent,
  ProfilerProps,
  PropsWithoutRef,
  ReactElement,
  ReactNode,
  RefAttributes,
  RefObject,
  SuspenseProps,
  ActivityProps,
  BrowserUsable,
} from './types.js'

export const ELEMENT = Symbol.for('react.transitional.element')
export const PORTAL = Symbol.for('react.portal')
export const CONTEXT = Symbol.for('react.context')
export const CONSUMER = Symbol.for('react.consumer')
export const MEMO = Symbol.for('react.memo')
export const LAZY = Symbol.for('react.lazy')
/** What `browser()` returns. */
export const RECOVERABLE = Symbol.for('react.recoverable')

/**
 * `use(browser(reason))` renders the component only in the browser: the server leaves the nearest
 * Suspense boundary to the client, which renders it without reporting an error. In the browser,
 * `use` of it returns undefined. `reason`, or what it returns when it is a function, is the
 * `cause` of what the server gives `onBrowserBailout`.
 */
export const browser = (reason?: string | (() => unknown)): BrowserUsable => ({ $$typeof: RECOVERABLE, _reason: reason }) as any

export const Fragment: ExoticComponent<{ children?: ReactNode | undefined }> = <any> Symbol.for('react.fragment')
export const Suspense: ExoticComponent<SuspenseProps> = <any> Symbol.for('react.suspense')
/** `<Activity mode="hidden">` hides its content and keeps the state of it. */
export const Activity: ExoticComponent<ActivityProps> = <any> Symbol.for('react.activity')
/** The type of a `<ViewTransition>`: the component itself is in transition.ts, with what it does. */
export const VIEW_TRANSITION = Symbol.for('react.view_transition')
export const StrictMode: ExoticComponent<{ children?: ReactNode | undefined }> = <any> Symbol.for('react.strict_mode')
export const Profiler: ExoticComponent<ProfilerProps> = <any> Symbol.for('react.profiler')
/**
 * Built-in error boundary (riakuto has no class components).
 * `<ErrorBoundary fallback={(error, reset, info) => ...} onError={(error, info) => ...}>`
 */
export const ErrorBoundary: ExoticComponent<ErrorBoundaryProps> = <any> Symbol.for('riakuto.error_boundary')

import { DEV_ } from './env.js'
import { spreadKey, staticChildren } from './dev.js'

/** This module's own copy of the flag: see env.ts. */
const DEV = DEV_

export const jsx = (type: any, props: any, key?: any): ReactElement<any, any> => {
  // A key spread into the props (`<Row {...item} />`) is the element's key, and not a prop, as in React. It
  // takes the place of one given apart: `key` is the default of the destructuring.
  if ('key' in props) {
    if (DEV && process.env.NODE_ENV !== 'production') spreadKey(type, props)
    ;({ key = key, ...props } = props)
  }
  return <any>{
    $$typeof: ELEMENT,
    type,
    key: key === undefined ? null : '' + key,
    props,
  }
}
/** `isStatic`: the children are written in the element one by one, so those need no keys. */
export const jsxDEV = (type: any, props: any, key?: any, isStatic?: boolean): ReactElement<any, any> => {
  if (DEV && process.env.NODE_ENV !== 'production' && isStatic) staticChildren(props.children)
  return jsx(type, props, key)
}
export const jsxs = (type: any, props: any, key?: any): ReactElement<any, any> => jsxDEV(type, props, key, true)

export function createElement<K extends keyof JSX.IntrinsicElements>(
  type: K,
  props?: JSX.IntrinsicElements[K] | null,
  ...children: ReactNode[]
): ReactElement<JSX.IntrinsicElements[K], K>
export function createElement<P extends {}>(
  type: JSXElementConstructor<P>,
  props?: (Attributes & P) | null,
  ...children: ReactNode[]
): ReactElement<P, JSXElementConstructor<P>>
/** Tags that are not in `JSX.IntrinsicElements` (custom elements, or a tag only known at runtime) take any props. */
export function createElement<P extends {}, T extends string>(
  type: T extends keyof JSX.IntrinsicElements ? never : T,
  props?: (RefAttributes<Element> & P) | null,
  ...children: ReactNode[]
): ReactElement<P, T>
export function createElement(type: any, config?: any, ...children: any[]): any {
  const props: any = {}
  let key
  for (const k in config) k === 'key' ? (key = config[k]) : (props[k] = config[k])
  if (children.length) props.children = children.length > 1 ? children : children[0]
  if (DEV && process.env.NODE_ENV !== 'production') staticChildren(children)
  return jsx(type, props, key)
}

export const isValidElement = <P>(x: {} | null | undefined): x is ReactElement<P> => !!x && (<any>x).$$typeof === ELEMENT

export function cloneElement<P, T extends string | JSXElementConstructor<any>>(
  element: ReactElement<P, T>,
  props?: (Partial<P> & RefAttributes<any>) | null,
  ...children: ReactNode[]
): ReactElement<P, T>
export function cloneElement(el: any, config?: any, ...children: any[]): any {
  const props = { ...el.props }
  let key = el.key ?? undefined
  // As in React, a key or a ref that is undefined leaves the element's own, and a key that is null is "null".
  for (const k in config) (config[k] === undefined && (k === 'key' || k === 'ref')) || (k === 'key' ? (key = config[k]) : (props[k] = config[k]))
  if (children.length) props.children = children.length > 1 ? children : children[0]
  if (DEV && process.env.NODE_ENV !== 'production') staticChildren(children)
  return jsx(el.type, props, key)
}

export function createContext<T>(defaultValue: T): Context<T> {
  const ctx: any = { $$typeof: CONTEXT, _v: defaultValue }
  ctx.Provider = ctx
  ctx.Consumer = { $$typeof: CONSUMER, _c: ctx }
  return ctx
}

export const createRef = <T>(): RefObject<T | null> => ({ current: null })

interface Memo {
  <P extends object>(
    component: FunctionComponent<P>,
    propsAreEqual?: (prevProps: Readonly<P>, nextProps: Readonly<P>) => boolean,
  ): NamedExoticComponent<P>
  <T extends JSXElementConstructor<any>>(
    component: T,
    propsAreEqual?: (prevProps: Readonly<ComponentProps<T>>, nextProps: Readonly<ComponentProps<T>>) => boolean,
  ): MemoExoticComponent<T>
}
const shallowEqual = (a: any, b: any) => {
  for (const k in a) if (!(k in b)) return false
  for (const k in b) if (!Object.is(a[k], b[k])) return false
  return true
}
// `_e` tells whether two sets of props are equal. The reconciler has no comparison of its own, so
// that a bundle without `memo` has none. `_r` is what the reconciler renders: the component, or, as in React, for a type
// that is not one (a context, a host element), a component that renders it, so that a bundle without `memo` has no
// code for that either.
export const memo: Memo = (type: any, compare?: any): any => ({
  $$typeof: MEMO,
  type,
  compare,
  _e: compare || shallowEqual,
  _r: typeof type === 'function' || type?.$$typeof === MEMO || type?._init ? type : (props: any) => jsx(type, props),
})

/** Kept only for compatibility: `ref` is a regular prop. */
export const forwardRef =
  <T, P = {}>(render: ForwardRefRenderFunction<T, PropsWithoutRef<P>>): ForwardRefExoticComponent<PropsWithoutRef<P> & RefAttributes<T>> => {
    // As in React, the props that it is given have no `ref`: spread on an element, they would put it there.
    const f: ForwardRefExoticComponent<any> = ({ ref = null, ...props }: any) => render(props, ref)
    // Development: what it is called in a warning or a component stack, unless it is given another name.
    // `_fwd`: what React calls it where it says what was updated (see `updateNotInAct` in dev.ts).
    if (DEV && process.env.NODE_ENV !== 'production') (f as any)._fwd = f.displayName = render.displayName || render.name
    return f
  }

/** The component of a lazy one that is loaded. Otherwise, throws what is waited for, or why it failed. */
const readLazy = (t: any) => {
  // A thenable may call back at once, in `then`: it is loaded then, as in React.
  if (!t._p)
    (t._p = t._l()).then(
      (m: any) => { t._s = 1; t._r = m.default },
      (e: any) => { t._s = 2; t._r = e },
    )
  if (t._s === 1) return t._r
  if (t._s === 2) throw t._r
  throw t._p
}
// React's shape, which Flight also makes (as a component, or as a child that is still to come): the
// reconciler calls `_init` with `_payload`, so that a bundle without `lazy` has no code to load one.
export const lazy = <T extends JSXElementConstructor<any>>(load: () => Promise<{ default: T }>): LazyExoticComponent<T> =>
  (<any>{ $$typeof: LAZY, _payload: { _l: load }, _init: readLazy })

// Children: keys are assigned the way React does it, so that what a component maps over keeps its
// identity. A child at index 2 of an array at index 1 is `.1:2`, an explicit key `k` is `.$k`,
// and a key set by the callback goes in front: `new/.$k`.
const escapeSlash = (key: string) => key.replace(/\/+/g, '$&/')
const keyOf = (c: any, i: number): string =>
  c && typeof c === 'object' && c.key != null ? '$' + ('' + c.key).replace(/[=:]/g, (m) => (m === '=' ? '=0' : '=2')) : i.toString(36)

function walk(c: any, out: any[], prefix: string, name: string, fn: (child: any) => any) {
  // A lazy child (of Flight) is what it resolves to, as in React.
  while (c && c.$$typeof === LAZY) c = c._init(c._payload)
  if (c == null || typeof c === 'boolean') c = null
  else if (typeof c === 'object' && c.$$typeof !== ELEMENT && c.$$typeof !== PORTAL) {
    if (!c[Symbol.iterator]) throw Error('Objects are not valid as a child')
    let i = 0
    for (const x of c) walk(x, out, prefix, (name ? name + ':' : '.') + keyOf(x, i++), fn)
    return
  }
  let m = fn(c)
  name ||= '.' + keyOf(c, 0)
  if (Array.isArray(m)) walk(m, out, escapeSlash(name) + '/', '', (x) => x)
  else if (m != null) {
    if (isValidElement(m)) m = jsx(m.type, m.props, prefix + (m.key != null && (!c || c.key !== m.key) ? escapeSlash(m.key) + '/' : '') + name)
    out.push(m)
  }
}
const map = (c: any, fn: (child: any, i: number) => any, self?: any) => {
  if (c == null) return c
  const out: any[] = []
  let i = 0
  walk(c, out, '', '', (x) => fn.call(self, x, i++))
  return out
}
const count = (c: any) => {
  let n = 0
  map(c, () => void n++)
  return n
}
type Rendered<T> = Exclude<T, boolean | null | undefined>
export const Children: {
  toArray(children: ReactNode | ReactNode[]): Rendered<ReactNode>[]
  map<T, C>(children: C | readonly C[], fn: (child: C, index: number) => T): C extends null | undefined ? C : Rendered<T>[]
  forEach<C>(children: C | readonly C[], fn: (child: C, index: number) => void): void
  count(children: any): number
  only<C>(children: C): C extends any[] ? never : C
} = {
  toArray: (c: any) => map(c, (x) => x) || [],
  map,
  forEach: (c: any, fn: (child: any, i: number) => void, self?: any) => void map(c, fn, self),
  count,
  only: (c: any): any => {
    if (!isValidElement(c)) throw Error('Children.only expects a single element')
    return c
  },
}
