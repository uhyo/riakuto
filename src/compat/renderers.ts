// `riakuto/compat/renderers`: alias `react` to this module, instead of `riakuto/compat`, where a library brings a
// renderer of its own: React's react-reconciler, which @react-three/fiber has, rendering its part of the page inside
// riakuto's root.
//
// Such a renderer uses React's internals, which `react` exports, as it would on React: it puts its hooks there while
// it renders one of its components, and reads there the transition that `startTransition` runs. This module is
// `riakuto/compat` with those internals, and with what reads them: the hooks are riakuto's while riakuto renders a
// component and that renderer's while it renders one of its own, as React's are always the ones in the internals.
// An application without such a renderer pays nothing for this in `riakuto/compat`.
import * as React from './renderers.js'
import * as R from '../index.js'
import { rendering } from '../core.js'
import { Component } from './component.js'
import { DEV_ } from '../env.js'
import { S } from '../dom.js'

/** This module's own copy of the flag: see env.ts. */
const DEV = DEV_

export * from './index.js'
export default React as typeof import('./renderers.js')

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
  // `act` sets `actQueue` and runs what that renderer puts there (see core.ts), as React's does.
  S.i = Object.assign(internals, {
    actQueue: null,
    asyncTransitions: 0,
    isBatchingLegacy: false,
    didScheduleLegacyUpdate: false,
    didUsePromise: false,
    thrownErrors: [],
    getCurrentStack: null,
    recentlyCreatedOwnerStacks: 0,
  })

/** Whether another renderer, not riakuto, is rendering a component: then the hooks are its own. */
const theirs = () => !rendering && internals.H

// The hooks: those of riakuto while it renders a component, and otherwise, while another renderer renders one of
// its components (`internals.H` is set), those of that renderer.
const hook = (f: any, k: string): any => (...a: any[]) => (theirs() ? internals.H[k] : f)(...a)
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

const refresh = () => {}
/** As riakuto/compat's, and that renderer's in one of its components. */
export const unstable_useCacheRefresh = (): (() => void) => (theirs() ? internals.H.useCacheRefresh() : R.useMemo(() => refresh, []))

// A transition that the other renderer sees as one too, as on React (see `internals`).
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
  if (theirs()) return internals.H.useTransition()
  const [pending, start]: [boolean, any] = R.useTransition()
  // The same function on each render, as `start` is.
  return [pending, (start.t ||= inTransition(start))]
}

/**
 * As riakuto's, with what React's renderer reads and sets on a context: `_currentValue` (and `_currentValue2`,
 * `_threadCount`, the Consumer's `_context`). The other renderer renders riakuto's contexts with them. riakuto itself
 * reads the providers above and the default value that it keeps.
 */
export const createContext: typeof R.createContext = (defaultValue) => {
  const ctx: any = R.createContext(defaultValue)
  ctx._currentValue = ctx._currentValue2 = defaultValue
  ctx._threadCount = 0
  ctx.Consumer._context = ctx
  return ctx
}

// A class component that the other renderer renders: it gives the instance an `updater`, as React does, and
// `setState` and `forceUpdate` go to it.
const proto = Component.prototype
const { setState, forceUpdate } = proto
proto.setState = function (this: any, update: any, callback?: () => void) {
  if (this._d || !this.updater) return setState.call(this, update, callback)
  this.updater.enqueueSetState(this, update, callback, 'setState')
}
proto.forceUpdate = function (this: any, callback?: () => void) {
  if (this._f || !this.updater) return forceUpdate.call(this, callback)
  this.updater.enqueueForceUpdate(this, callback, 'forceUpdate')
}
