// The `react` module surface, on top of riakuto.
import './setup.js'
import { createElement, useMemo } from '../index.js'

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

/** Libraries feature-detect on this; riakuto implements the React 19 API. */
export const version = '19.2.0'

export const createFactory = (type: any) => (createElement as any).bind(null, type)

/** There are no Server Components, so there is nothing for these to memoize across or report. */
export const cache = <F>(fn: F): F => fn
export const captureOwnerStack = () => null
/** Outside of Server Components, React has no signal either. */
export const cacheSignal = (): AbortSignal | null => null
const refresh = () => {}
/**
 * As in React, a function that is the same on every render. React renders the root again with a
 * new cache, which only `cache` of Server Components reads: here there is nothing to throw away.
 */
export const unstable_useCacheRefresh = (): (() => void) => useMemo(() => refresh, [])
