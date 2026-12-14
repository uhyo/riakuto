// `riakuto/compat` in an environment with the `react-server` condition, where React Server
// Components run: what `react` has there, and no more. The server of React Server Components
// (`react-server-dom-*`) renders the components, and puts its dispatchers on the internals below,
// as it does on React's own: the hooks that a Server Component has, and the cache of a request.
// Nothing of the client renderer is in this module.
import {
  Fragment,
  Suspense,
  Activity,
  StrictMode,
  Profiler,
  VIEW_TRANSITION,
  Children as children,
  ELEMENT,
  createElement as create,
  cloneElement as clone,
  isValidElement,
  createRef,
  forwardRef,
  memo,
  lazy,
  jsx as plain,
} from '../element.js'
import { DEV_ } from '../env.js'
import { version } from './version.js'
import * as React from './react.react-server.js'

/** This module's own copy of the flag: see env.ts. */
const DEV = DEV_

/** What the server of React Server Components sets: `H` while it renders a component, `A` for a request. */
export const __SERVER_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE: { H: any; A: any } = { H: null, A: null }
const I = __SERVER_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE

// Development: the server reads what React's development elements have (it says so when an element
// has none of it): the component that made it, where, and whether its key has been checked. A
// child that is written in the element itself needs no key; one of an array that is built may.
// `stack` is made by the function that the application called, which the server takes off it.
const dev = (e: any, kids?: any[] | null, stack?: Error): any => {
  if (!e._store) {
    e._owner = I.A && I.A.getOwner ? I.A.getOwner() : null
    Object.defineProperty(e, '_store', { value: { validated: 0 }, writable: true })
    Object.defineProperty(e, '_debugStack', { value: stack || Error('react-stack-top-frame'), writable: true })
    Object.defineProperty(e, '_debugTask', { value: null, writable: true })
  }
  if (kids) for (const c of kids) if (c && c.$$typeof === ELEMENT && c._store) c._store.validated = 1
  return e
}
const elements = (out: any) => {
  if (out) for (const e of out) if (e && e.$$typeof === ELEMENT) dev(e)
  return out
}

export const jsx = (type: any, props: any, key?: any) => {
  const e = plain(type, props, key)
  return DEV && process.env.NODE_ENV !== 'production' ? dev(e, Array.isArray(props.children) ? null : [props.children], Error('react-stack-top-frame')) : e
}
export const jsxs = (type: any, props: any, key?: any) => {
  const e = plain(type, props, key)
  return DEV && process.env.NODE_ENV !== 'production' ? dev(e, Array.isArray(props.children) ? props.children : [props.children], Error('react-stack-top-frame')) : e
}
export const jsxDEV = (type: any, props: any, key?: any, isStatic?: boolean) => {
  const e = plain(type, props, key)
  return DEV && process.env.NODE_ENV !== 'production'
    ? dev(e, Array.isArray(props.children) ? (isStatic ? props.children : null) : [props.children], Error('react-stack-top-frame'))
    : e
}
export const createElement: typeof create = (type: any, config?: any, ...kids: any[]): any => {
  const e = create(type, config, ...kids)
  return DEV && process.env.NODE_ENV !== 'production' ? dev(e, kids, Error('react-stack-top-frame')) : e
}
export const cloneElement: typeof clone = (el: any, config?: any, ...kids: any[]): any => {
  const e = clone(el, config, ...kids)
  return DEV && process.env.NODE_ENV !== 'production' ? dev(e, kids, Error('react-stack-top-frame')) : e
}
// What `map` and `toArray` return are other elements (with other keys), which development marks too.
export const Children: typeof children =
  DEV && process.env.NODE_ENV !== 'production'
    ? {
        ...children,
        map: (c: any, fn: any, self?: any): any => elements((children.map as any)(c, fn, self)),
        toArray: (c: any): any => elements(children.toArray(c)),
      }
    : children

export { Fragment, Suspense, Activity, StrictMode, Profiler, isValidElement, createRef, forwardRef, memo, lazy, version }
export const ViewTransition = VIEW_TRANSITION

export const use = <T>(usable: any): T => I.H.use(usable)
export const useId = (): string => I.H.useId()
export const useMemo = <T>(create: () => T, deps: readonly unknown[] | undefined): T => I.H.useMemo(create, deps)
export const useCallback = <T extends Function>(fn: T, deps: readonly unknown[]): T => I.H.useCallback(fn, deps)
export const useDebugValue = (_value: unknown, _format?: (value: any) => any) => {}
export const captureOwnerStack = (): string | null => null
/** The signal of the request that is rendered, which is aborted when the request ends. */
export const cacheSignal = (): AbortSignal | null => (I.A ? I.A.cacheSignal() : null)

// The cache of a request: a tree of the arguments, compared as `Object.is` does (an object, or a
// function, by identity), with the result or the error at its leaf. `s` is 1 once it has a
// result, 2 once it has thrown. Outside of a request there is none, and the function is called.
interface Node { s: 0 | 1 | 2; v: unknown; o: WeakMap<object, Node> | null; p: Map<unknown, Node> | null }
const node = (): Node => ({ s: 0, v: undefined, o: null, p: null })
const root = () => new WeakMap<Function, Node>()
export function cache<F extends (...args: any[]) => any>(fn: F): F {
  return function (this: any, ...args: any[]) {
    const a = I.A
    if (!a) return fn.apply(this, args)
    const fns: WeakMap<Function, Node> = a.getCacheForType(root)
    let n = fns.get(fn)!
    if (!n) fns.set(fn, (n = node()))
    for (const x of args) {
      const weak = typeof x === 'function' || (typeof x === 'object' && x !== null)
      const m: any = weak ? (n.o ||= new WeakMap()) : (n.p ||= new Map())
      let next = m.get(x)
      if (!next) m.set(x, (next = node()))
      n = next
    }
    if (n.s === 1) return n.v
    if (n.s === 2) throw n.v
    try {
      n.v = fn.apply(this, args)
      n.s = 1
      return n.v
    } catch (e) {
      n.s = 2
      n.v = e
      throw e
    }
  } as F
}

/** The module itself, as with `react` (index.ts). */
export default React as Omit<typeof import('./react.react-server.js'), 'default'>
