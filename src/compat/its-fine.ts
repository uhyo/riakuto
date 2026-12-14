// its-fine (https://github.com/pmndrs/its-fine) on riakuto: alias `its-fine` to `riakuto/compat/its-fine`.
//
// Renderers that a library brings (react-reconciler, as @react-three/fiber does) use its-fine to carry
// over from the tree they are rendered in what their own tree would not have: the values of its contexts, its
// <StrictMode>, whether an <Activity> above hides it. its-fine finds those in React's fibers: the `_reactInternals`
// of a class instance, the hooks of a fiber. riakuto renders the page and has fibers of its own, so this module does
// the same with them. Each of its functions works as its-fine's does, where riakuto renders the component that calls
// it, and is its-fine's own where another renderer (one that a library brings, which is React's) renders it.
//
// The fibers of riakuto are shown in the shape that its-fine's `Fiber` has, as far as that goes here: `return`,
// `child`, `sibling`, `alternate`, `type` (and `elementType`), `key`, `memoizedProps` and `stateNode` (the DOM node of
// an element; `{ containerInfo }` for a root or a portal). `useFiber` returns the fiber of the component that calls
// it, as its-fine's does. test/renderers/its-fine.test.tsx checks that this module exports what its-fine does.
import { Activity, Component, createContext, createElement as ce, use as u, useId, useLayoutEffect, useInsertionEffect, useMemo, useRef, useState, useSyncExternalStore } from './renderers.js'
import { rendering, type Fiber as RFiber } from '../core.js'
import { S } from '../dom.js'
import { DEV_ } from '../env.js'
import type { Context, FC, PropsWithChildren, ReactNode, RefObject } from '../types.js'

// Loosely typed: the elements and contexts here are any library's.
const createElement: (type: any, props: any, ...children: any[]) => any = ce
const use: (usable: any) => any = u

// The tags of the fibers of riakuto that this reads (`T` in core.ts).
const enum K {
  ROOT = 0,
  HOST = 1,
  PORTAL = 2,
  SINGLE = 11,
}

/** A fiber, React's or one of riakuto's shown as React's (see above). */
export type Fiber<T = any> = {
  return: Fiber | null
  child: Fiber | null
  sibling: Fiber | null
  alternate: Fiber | null
  type: any
  elementType: any
  key: string | null
  memoizedProps: any
  stateNode: T
  [field: string]: any
}
export type FiberSelector<T = any> = (node: Fiber<T | null>) => boolean | void

const views = new WeakMap<RFiber, Fiber>()
/** riakuto's fiber `f` in the shape of React's. The same fiber is shown as the same object. */
const view = (f: RFiber | null): any => {
  if (!f) return null
  let v = views.get(f)
  if (!v)
    views.set(
      f,
      (v = {
        get return() {
          return view(f.parent_)
        },
        get child() {
          return view(f.child_)
        },
        get sibling() {
          return view(f.sibling_)
        },
        get alternate() {
          return view(f.alt_)
        },
        get type() {
          return f.type_
        },
        get elementType() {
          return f.type_
        },
        get key() {
          return f.key_
        },
        get memoizedProps() {
          return f.props_
        },
        get stateNode() {
          const t = f.tag_
          return t === K.HOST || t === K.SINGLE ? f.node_ : t === K.ROOT ? { containerInfo: f.node_.c } : t === K.PORTAL ? { containerInfo: f.node_ } : null
        },
        _r: f,
      }),
    )
  return v
}

/** Traverses up or down a fiber, and returns the first one for which `selector` returns `true`. As its-fine's. */
export function traverseFiber<T = any>(fiber: Fiber | undefined, ascending: boolean, selector: FiberSelector<T>): Fiber<T> | undefined {
  if (!fiber) return
  if (selector(fiber) === true) return fiber
  let child = ascending ? fiber.return : fiber.child
  while (child) {
    const match = traverseFiber(child, ascending, selector)
    if (match) return match
    child = ascending ? null : child.sibling
  }
}

// As its-fine: React warns of a context provided by two renderers at once, which a bridge does on purpose.
const wrapContext = <T>(context: Context<T>): Context<T> => {
  try {
    return Object.defineProperties(context, {
      _currentRenderer: { get: () => null, set() {} },
      _currentRenderer2: { get: () => null, set() {} },
    })
  } catch {
    return context
  }
}

const FiberContext = /* @__PURE__ */ wrapContext(/* @__PURE__ */ createContext<any>(null))

/** What the hooks of this module are called in. Where riakuto renders it, it provides `true`. */
export class FiberProvider extends Component<{ children?: ReactNode }> {
  declare private _reactInternals: any
  render() {
    return createElement(FiberContext.Provider, { value: this._reactInternals || true }, this.props.children)
  }
}

/** The fiber of the component that calls it. */
export function useFiber(): Fiber<null> | undefined {
  const root = use(FiberContext)
  if (root === null) throw new Error('its-fine: useFiber must be called within a <FiberProvider />!')
  const f = rendering
  // riakuto renders it: its own fiber (the same one each time, as the hooks below need).
  if (f) return useMemo(() => view(f), [])
  // Another renderer: its-fine's way, which finds the fiber that has this `useId` among its hooks.
  const id = useId()
  return useMemo(() => {
    for (const maybeFiber of [root, root?.alternate]) {
      if (!maybeFiber) continue
      const fiber = traverseFiber<null>(maybeFiber, false, (node) => {
        let state = node.memoizedState
        while (state) {
          if (state.memoizedState === id) return true
          state = state.next
        }
      })
      if (fiber) return fiber
    }
  }, [root, id])
}

/** The container of the root (or of the portal) that the component that calls it is in. */
export function useContainer<T = any>(): T | undefined {
  const fiber = useFiber()
  const root = useMemo(() => traverseFiber<ContainerInstance<T>>(fiber, true, (node) => node.stateNode?.containerInfo != null), [fiber])
  return root?.stateNode.containerInfo
}
export interface ContainerInstance<T = any> {
  containerInfo: T
}

const useIsomorphicLayoutEffect =
  typeof window !== 'undefined' && (window.document?.createElement || window.navigator?.product === 'ReactNative') ? useLayoutEffect : () => {}

/** The nearest element below that the renderer made, of `type` if one is given. */
export function useNearestChild<T = any>(type?: string): RefObject<T | undefined> {
  return useNearest(false, type)
}
/** The nearest element above that the renderer made, of `type` if one is given. */
export function useNearestParent<T = any>(type?: string): RefObject<T | undefined> {
  return useNearest(true, type)
}
function useNearest(ascending: boolean, type?: string): RefObject<any> {
  const fiber = useFiber()
  const ref = useRef<any>(undefined)
  useIsomorphicLayoutEffect(() => {
    ref.current = traverseFiber(fiber, ascending, (node) => typeof node.type === 'string' && (type === undefined || node.type === type))?.stateNode
  }, [fiber])
  return ref
}

export type ContextMap = Map<Context<any>, any> & { get<T>(context: Context<T>): T | undefined }
const CONTEXT = Symbol.for('react.context')

/** The contexts provided above the component that calls it, with their values. */
export function useContextMap(): ContextMap {
  const fiber = useFiber()
  const [contextMap] = useState(() => new Map() as ContextMap)
  // Collect the live state of the contexts above.
  contextMap.clear()
  let node = fiber
  while (node) {
    const context = node.type
    if (context && context.$$typeof === CONTEXT && context !== FiberContext && !contextMap.has(context))
      contextMap.set(context, use(wrapContext(context)))
    node = node.return!
  }
  return contextMap
}

export type ContextBridge = FC<PropsWithChildren<{}>>

/** A component that provides, in another renderer's tree, the values of the contexts above the one that calls it. */
export function useContextBridge(): ContextBridge {
  const contextMap = useContextMap()
  return useMemo(
    () =>
      Array.from(contextMap.keys()).reduce<any>(
        (Prev, context: any) => (props: any) => createElement(Prev, null, createElement(context.Provider, { ...props, value: contextMap.get(context) })),
        (props: any) => createElement(FiberProvider, { ...props }),
      ),
    [contextMap],
  ) as any
}

const later = (fn: () => void): (() => void) => {
  if (typeof requestAnimationFrame === 'function') {
    const id = requestAnimationFrame(fn)
    return () => cancelAnimationFrame(id)
  }
  const id = setTimeout(fn, 16)
  return () => clearTimeout(id)
}

/**
 * Where riakuto renders it: whether an <Activity> above the fiber `f` is hidden, in the tree that is shown now. That
 * one is found from its root: each fiber above `f` is either the one in that tree or its alternate.
 */
const hiddenAbove = (f: RFiber): boolean => {
  const path: RFiber[] = []
  for (let p: RFiber | null = f; p; p = p.parent_) path.push(p)
  let cur: RFiber | null = path.pop()!.node_.cur_
  for (let i = path.length; cur && i--; ) {
    const want = path[i]
    let c: RFiber | null = cur.child_
    while (c && c !== want && c !== want.alt_) c = c.sibling_
    cur = c
    if (cur && cur.type_ === Activity && cur.props_.mode === 'hidden') return true
  }
  // Not in the tree that is shown: it is gone.
  return !cur
}

/**
 * A component that hides its children, in another renderer's tree, while an <Activity> above the component that
 * calls it is hidden. As its-fine's: its children stay shown while what holds them is hidden for another reason (a
 * Suspense boundary above showing its fallback).
 */
export function useActivityBridge(): FC<PropsWithChildren<{}>> {
  const fiber = useFiber()
  const ours = rendering
  const [bridge] = useState(() => {
    // Another renderer: its-fine's way, with React's <Activity> internals.
    const activities: any[] = []
    let hasSuspenseOffscreen = false
    if (!ours)
      traverseFiber(fiber, true, (node: any) => {
        if (node.elementType === Activity) {
          const instance = node.child?.tag === 22 ? node.child.stateNode : null
          if (typeof instance?._visibility !== 'number') throw new Error('its-fine: unsupported React Activity internals!')
          activities.push(instance)
        } else if (node.tag === 22 && node.return?.elementType !== Activity) hasSuspenseOffscreen = true
      })
    let mode: 'visible' | 'hidden' = 'hidden'
    const listeners = new Set<() => void>()
    let cancel: (() => void) | undefined
    const b = {
      mounted: false,
      connected: false,
      subscribe(listener: () => void) {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
      sync(disconnected: boolean) {
        if (b.mounted && !b.connected && hasSuspenseOffscreen && activities.length > 0) cancel ||= later(() => ((cancel = undefined), b.sync(true)))
        else cancel?.(), (cancel = undefined)
        let next = mode
        if (!b.mounted) next = 'hidden'
        else if (b.connected) next = 'visible'
        else if (disconnected)
          next = (ours ? !hiddenAbove(ours) : activities.every((a) => (a._visibility & 1) !== 0)) ? 'visible' : 'hidden'
        if (mode !== next) {
          mode = next
          for (const listener of listeners) listener()
        }
      },
      Bridge({ children }: PropsWithChildren<{}>) {
        const m = useSyncExternalStore(b.subscribe, () => mode, () => 'hidden' as const)
        return createElement(Activity, { mode: m }, children)
      },
    }
    return b
  })
  useInsertionEffect(() => {
    bridge.mounted = true
    queueMicrotask(() => bridge.sync(false))
    return () => {
      bridge.mounted = false
      queueMicrotask(() => bridge.sync(false))
    }
  }, [bridge])
  useLayoutEffect(() => {
    bridge.connected = true
    bridge.sync(false)
    return () => {
      bridge.connected = false
      // Where riakuto renders it, its tree is read once the commit that hides it is over. In development, inside `act`,
      // that is with the other renderer's work, which `act` runs before it returns, as React's does (see `S.i`): React
      // reads it in the commit, and `act` returns with what that renderer renders from it.
      if (!ours) bridge.sync(true)
      else if (DEV_ && process.env.NODE_ENV !== 'production' && S.i?.actQueue) S.i.actQueue.push(() => (bridge.sync(true), null))
      else queueMicrotask(() => bridge.sync(true))
    }
  }, [bridge])
  return bridge.Bridge
}

