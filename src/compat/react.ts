// The `react` module surface, on top of riakuto.
import './setup.js'
import { createElement, useMemo } from '../index.js'
import { DEV_ } from '../env.js'
import { warn } from '../dev.js'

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
  createContext,
  createRef,
  forwardRef,
  memo,
  lazy,
  use,
  useActionState,
  useCallback,
  useContext,
  useDebugValue,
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
  startTransition,
  act,
  ViewTransition,
  addTransitionType,
} from '../index.js'
export { Component, PureComponent } from './component.js'

export { version } from './version.js'

export const createFactory = (type: any) => (createElement as any).bind(null, type)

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
 */
export const unstable_useCacheRefresh = (): (() => void) => useMemo(() => refresh, [])

/**
 * Development: the development build of React Server Components' client (`react-server-dom-*`)
 * puts a function on this while it replays what a Server Component wrote to the console. riakuto
 * has nothing else of React's internals, and production has none.
 *
 * A renderer that a library brings (react-reconciler, as @react-three/fiber has) sets `S` here as it is loaded,
 * and needs the rest of React's internals: riakuto/compat/renderers has them, and development says so.
 */
export const __CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE: {} | undefined =
  DEV && process.env.NODE_ENV !== 'production'
    ? Object.defineProperty({}, 'S', {
        set: () =>
          warn(
            "riakuto: a library has brought a renderer of its own (react-reconciler, as @react-three/fiber has), which needs React's internals. Alias `react` to `riakuto/compat/renderers` instead of `riakuto/compat`: https://uhyo.github.io/riakuto/#libraries-that-bring-a-renderer-of-their-own",
          ),
      })
    : undefined
