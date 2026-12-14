// The `react` module surface, on top of riakuto.
import './setup.js'
import * as R from '../index.js'
import { renderingFiber } from '../core.js'
import { DEV_ } from '../env.js'

/** This module's own copy of the flag: see env.ts. */
const DEV = DEV_

// What `react` has, and no more: what is of `react-dom` (`createRoot`, `hydrateRoot`, `createPortal`,
// the preloads), and riakuto's own `ErrorBoundary`, would be kept in a bundle by an application's
// `import React from 'react'`, which takes all of this module.
export type * from '../index.js'
export {
  Fragment,
  Suspense,
  Activity,
  StrictMode,
  Profiler,
  Children,
  createElement,
  cloneElement,
  isValidElement,
  createRef,
  forwardRef,
  memo,
  lazy,
  act,
  ViewTransition,
  addTransitionType,
} from '../index.js'
export { Component, PureComponent } from './component.js'

export { version } from './version.js'

/**
 * As riakuto's, with what React's renderer reads and sets on a context: `_currentValue` (and `_currentValue2`,
 * `_threadCount`, the Consumer's `_context`). A renderer that a library brings (see `internals`) renders riakuto's
 * contexts with them. riakuto itself reads the providers above and the default value that it keeps.
 */
export const createContext: typeof R.createContext = (defaultValue) => {
  const ctx: any = R.createContext(defaultValue)
  ctx._currentValue = ctx._currentValue2 = defaultValue
  ctx._threadCount = 0
  ctx.Consumer._context = ctx
  return ctx
}

export const createFactory = (type: any) => (R.createElement as any).bind(null, type)

/**
 * As in React, `cache` memoizes only in Server Components (react.react-server.ts, for the `react-server`
 * condition): here, as in React's client, the function is called every time.
 */
export const cache = <F>(fn: F): F => fn
export const captureOwnerStack = () => null
/** Outside of Server Components, React has no signal either. */
export const cacheSignal = (): AbortSignal | null => null
const refresh = () => {}
/**
 * As in React, a function that is the same on every render. React renders the root again with a
 * new cache, which only `cache` of Server Components reads, and their server is not in the client.
 * (In a component of another renderer, that renderer's: see `hook` below.)
 */
export const unstable_useCacheRefresh = (): (() => void) =>
  renderingFiber() || !internals.H ? R.useMemo(() => refresh, []) : internals.H.useCacheRefresh()

/**
 * React's shared internals, as `react` exports them: what a react-reconciler that a library brings (as
 * @react-three/fiber does) reads and sets, as it would on React. `H` holds its hooks while it renders one
 * of its components (the hooks below call them then), `T` the transition that `startTransition` is running, so that
 * what is set in it is a transition there too, and `S` is told of each such transition and what its function returned
 * (an async action). `A` is not used here. Development adds what React's has there in development, which such a
 * renderer reads too, and on which the development build of React Server Components' client (`react-server-dom-*`)
 * puts a function while it replays what a Server Component wrote to the console.
 */
const internals: { H: any; A: any; T: any; S: any } = { H: null, A: null, T: null, S: null }
export const __CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE: {} = internals
if (DEV && process.env.NODE_ENV !== 'production')
  Object.assign(internals, {
    actQueue: null,
    asyncTransitions: 0,
    isBatchingLegacy: false,
    didScheduleLegacyUpdate: false,
    didUsePromise: false,
    thrownErrors: [],
    getCurrentStack: null,
    recentlyCreatedOwnerStacks: 0,
  })

// The hooks: those of riakuto while it renders a component, and otherwise, while another renderer renders one of
// its components (`internals.H` is set), those of that renderer, as React's hooks are always the ones in `H`.
const hook = (f: any, k: string): any => (...a: any[]) => (renderingFiber() || !internals.H ? f : internals.H[k])(...a)
export const use: typeof R.use = /* @__PURE__ */ hook(R.use, 'use')
export const useActionState: typeof R.useActionState = /* @__PURE__ */ hook(R.useActionState, 'useActionState')
export const useCallback: typeof R.useCallback = /* @__PURE__ */ hook(R.useCallback, 'useCallback')
export const useContext: typeof R.useContext = /* @__PURE__ */ hook(R.useContext, 'useContext')
export const useDebugValue: typeof R.useDebugValue = /* @__PURE__ */ hook(R.useDebugValue, 'useDebugValue')
export const useDeferredValue: typeof R.useDeferredValue = /* @__PURE__ */ hook(R.useDeferredValue, 'useDeferredValue')
export const useEffect: typeof R.useEffect = /* @__PURE__ */ hook(R.useEffect, 'useEffect')
export const useEffectEvent: typeof R.useEffectEvent = /* @__PURE__ */ hook(R.useEffectEvent, 'useEffectEvent')
export const useId: typeof R.useId = /* @__PURE__ */ hook(R.useId, 'useId')
export const useImperativeHandle: typeof R.useImperativeHandle = /* @__PURE__ */ hook(R.useImperativeHandle, 'useImperativeHandle')
export const useInsertionEffect: typeof R.useInsertionEffect = /* @__PURE__ */ hook(R.useInsertionEffect, 'useInsertionEffect')
export const useLayoutEffect: typeof R.useLayoutEffect = /* @__PURE__ */ hook(R.useLayoutEffect, 'useLayoutEffect')
export const useMemo: typeof R.useMemo = /* @__PURE__ */ hook(R.useMemo, 'useMemo')
export const useOptimistic: typeof R.useOptimistic = /* @__PURE__ */ hook(R.useOptimistic, 'useOptimistic')
export const useReducer: typeof R.useReducer = /* @__PURE__ */ hook(R.useReducer, 'useReducer')
export const useRef: typeof R.useRef = /* @__PURE__ */ hook(R.useRef, 'useRef')
export const useState: typeof R.useState = /* @__PURE__ */ hook(R.useState, 'useState')
export const useSyncExternalStore: typeof R.useSyncExternalStore = /* @__PURE__ */ hook(R.useSyncExternalStore, 'useSyncExternalStore')

// A transition that another renderer sees as one too, as on React (see `internals`).
const inTransition = (start: (fn: () => any) => void) => (fn: () => any) => {
  const prev = internals.T
  const t = (internals.T = { types: null })
  try {
    start(() => {
      const r = fn()
      if (internals.S) internals.S(t, r)
      return r
    })
  } finally {
    internals.T = prev
  }
}
export const startTransition: typeof R.startTransition = /* @__PURE__ */ inTransition(R.startTransition)
export const useTransition: typeof R.useTransition = () => {
  if (!renderingFiber() && internals.H) return internals.H.useTransition()
  const [pending, start]: [boolean, any] = R.useTransition()
  // The same function on each render, as `start` is.
  return [pending, (start.t ||= inTransition(start))]
}
