// Class components, for libraries that still ship one (usually an error boundary).
// The core has no notion of classes: it asks `wrap` (through `S.w`) what to call for a component
// type, and each class gets, once, a function component that drives an instance with hooks. State lives in a reducer hook, so class updates take part in
// lanes, transitions and rebasing like any other update.
//
// Supported: constructor, state, setState (object / updater / callback), forceUpdate, render,
// componentDidMount, componentDidUpdate, componentWillUnmount, shouldComponentUpdate,
// getSnapshotBeforeUpdate, PureComponent, static contextType, static defaultProps,
// static getDerivedStateFromProps, static getDerivedStateFromError, componentDidCatch, and `ref`
// to the instance, and the legacy componentWillMount / componentWillReceiveProps /
// componentWillUpdate, with or without the UNSAFE_ prefix.
// Not supported, as in React 19: legacy context, string refs.
import { ErrorBoundary, jsx, jsxs } from '../element'
import { flushSync, strict, useContext, useImperativeHandle, useLayoutEffect, useMemo, useReducer, useRef, useSnapshotEffect } from '../core'

export const Component: any = function (this: any, props: any, context: any) {
  this.props = props
  this.context = context
  this.refs = {}
}
Component.prototype.isReactComponent = {}
Component.prototype.setState = function (update: any, callback?: () => void) {
  const dispatch = this._d
  if (!dispatch) return // called from the constructor
  if (callback) this._cb.push(callback)
  dispatch(update)
  const reset = this._r
  if (reset) {
    // This instance is a boundary that caught an error: a state change retries its content.
    this._r = null
    this._rs = true
    reset()
  }
}
Component.prototype.forceUpdate = function (callback?: () => void) {
  if (!this._f) return
  if (callback) this._cb.push(callback)
  this._f()
}

export const PureComponent: any = function (this: any, props: any, context: any) {
  Component.call(this, props, context)
}
PureComponent.prototype = Object.create(Component.prototype)
PureComponent.prototype.constructor = PureComponent
PureComponent.prototype.isPureReactComponent = true

const is = Object.is
const shallowEqual = (a: any, b: any) => {
  if (is(a, b)) return true
  if (!a || !b) return false
  for (const k in a) if (!(k in b)) return false
  for (const k in b) if (!is(a[k], b[k])) return false
  return true
}
const inc = (x: number) => x + 1

/** Rendered in place of a class boundary's content when something below it threw. */
const Caught = ({ i, e, r, C, s }: any) => {
  // The boundary was just asked to retry and its content failed again: let the error go up.
  if (i._rs) throw e
  useLayoutEffect(() => {
    flushSync(() => {
      i._r = r
      if (C.getDerivedStateFromError) i.setState(C.getDerivedStateFromError(e))
      if (i.componentDidCatch) i.componentDidCatch(e, s)
    })
  }, [e])
  return null
}
/** Committed together with a boundary's content: marks a retry as successful. */
const Ok = ({ i }: any) => {
  useLayoutEffect(() => {
    i._rs = false
  })
  return null
}

/** Calls a legacy lifecycle under both of its names. */
const legacy = (inst: any, name: string, a?: any, b?: any, c?: any) => {
  if (inst[name]) inst[name](a, b, c)
  if (inst[(name = 'UNSAFE_' + name)]) inst[name](a, b, c)
}

function make(C: any) {
  const proto = C.prototype
  // As in React, a class that uses one of the newer lifecycles does not get the legacy ones.
  const old = !C.getDerivedStateFromProps && !proto.getSnapshotBeforeUpdate
  const boundary = C.getDerivedStateFromError || proto.componentDidCatch
  const W = (all: any) => {
    let props: any = {}
    for (const k in all) if (k !== 'ref') props[k] = all[k]
    const defaults = C.defaultProps
    if (defaults) for (const k in defaults) if (props[k] === undefined) props[k] = defaults[k]

    const ctx = C.contextType ? useContext(C.contextType) : undefined
    const holder = useRef<any>(null)
    let inst = holder.current
    if (!inst) {
      inst = holder.current = new C(props, ctx)
      // In a StrictMode, React calls twice what has to be pure: the constructor, getDerivedStateFromProps,
      // shouldComponentUpdate and render. (And the updaters of setState, which the reducer below gets.)
      // `strict` is only set in a development build; env.ts says why the environment is tested too.
      if (strict && process.env.NODE_ENV !== 'production') new C(props, ctx)
      inst._cb = []
      if (old) {
        // Nothing is mounted yet: a setState in componentWillMount goes straight into the first state.
        inst._d = (u: any) => {
          const partial = typeof u === 'function' ? u.call(inst, inst.state, props) : u
          if (partial != null) inst.state = { ...inst.state, ...partial }
        }
        legacy(inst, 'componentWillMount')
      }
    }
    const [tick, force] = useReducer(inc, 0)
    const [base, dispatch] = useReducer(
      (s: any, u: any) => {
        const partial = typeof u === 'function' ? u.call(inst, s, props) : u
        return partial == null ? s : { ...s, ...partial }
      },
      null,
      () => (inst.state === undefined ? null : inst.state),
    )
    inst._d = dispatch
    inst._f = force
    let forced = false
    useMemo(() => {
      forced = true
    }, [tick])

    // getDerivedStateFromProps: derived state is persisted with a render-phase update, which
    // re-runs this function once. `_g` carries what the first pass knew over to the second. The
    // second pass gets the derived state from that update: as in React, getDerivedStateFromProps
    // is called once per render, so it never sees its own result.
    let state = base
    let skip = false
    const derive = C.getDerivedStateFromProps
    const second = inst._g
    inst._g = 0
    if (second === 2) forced = true
    if (derive && !second) {
      const d = derive(props, state)
      if (strict && process.env.NODE_ENV !== 'production') derive(props, state)
      if (d != null && !shallowEqual({ ...state, ...d }, state)) {
        inst._g = forced ? 2 : 1
        skip = true
        dispatch(d)
      }
    }

    const c = inst._c // what is on screen: { a: all, p: props, s: state, x: context, o: output }
    let update = true
    if (c) {
      inst.props = c.p
      inst.state = c.s
      inst.context = c.x
      // componentWillReceiveProps: its setState is a render-phase update like the one above, and
      // the second pass must not call it again.
      if (old && !second && (all !== c.a || ctx !== c.x)) {
        let n = 0
        inst._d = (u: any) => {
          n++
          dispatch(u)
        }
        legacy(inst, 'componentWillReceiveProps', props, ctx)
        inst._d = dispatch
        if (n) {
          inst._g = forced ? 2 : 1
          skip = true
        }
      }
    }
    if (!skip) {
      if (c) {
        if (!forced && ctx === c.x) {
          update = inst.shouldComponentUpdate
            ? !!inst.shouldComponentUpdate(props, state, ctx)
            : !proto.isPureReactComponent || !shallowEqual(c.p, props) || !shallowEqual(c.s, state)
          if (strict && process.env.NODE_ENV !== 'production' && inst.shouldComponentUpdate) inst.shouldComponentUpdate(props, state, ctx)
        }
        if (old && update) legacy(inst, 'componentWillUpdate', props, state, ctx)
      }
      inst.props = props
      inst.state = state
      inst.context = ctx
    }
    let out = skip ? null : update ? inst.render() : c.o
    if (strict && process.env.NODE_ENV !== 'production' && update && !skip) inst.render()
    if (boundary && update && !skip)
      out = jsxs(ErrorBoundary, {
        fallback: (e: any, r: any, s: any) => jsx(Caught, { i: inst, e, r, C, s }),
        children: [out, jsx(Ok, { i: inst })],
      })

    // A render that was thrown away may have left other props on the instance: `sync` puts back
    // the ones being committed.
    const sync = () => {
      inst.props = props
      inst.state = state
      inst.context = ctx
    }
    if (proto.getSnapshotBeforeUpdate)
      useSnapshotEffect(() => {
        const c = inst._c
        if (c && update && !inst._h) {
          sync()
          inst._s = inst.getSnapshotBeforeUpdate(c.p, c.s)
        }
      })
    useLayoutEffect(() => {
      const c = inst._c
      inst._c = { a: all, p: props, s: state, x: ctx, o: out }
      sync()
      if (c && update && !inst._h && inst.componentDidUpdate) inst.componentDidUpdate(c.p, c.s, inst._s)
    })
    // When a Suspense boundary hides the component, layout effects are cleaned up, and they all run
    // again when it is shown. As in React, that is an unmount followed by a mount, not an update:
    // `_h` is set in between.
    useLayoutEffect(() => {
      inst._h = 0
      if (inst.componentDidMount) inst.componentDidMount()
      return () => {
        inst._h = 1
        if (inst.componentWillUnmount) inst.componentWillUnmount()
      }
    }, [])
    useLayoutEffect(() => {
      const callbacks = inst._cb
      inst._cb = []
      for (const cb of callbacks) cb.call(inst)
    })
    useImperativeHandle(all.ref, () => inst, [])
    return out
  }
  W.displayName = C.displayName || C.name
  return W
}

const wrappers = new WeakMap<any, any>()
/** Maps a class component to its function wrapper; everything else is returned as is. */
export const wrap = (type: any) => {
  if (typeof type !== 'function' || !type.prototype || !type.prototype.isReactComponent) return type
  let w = wrappers.get(type)
  if (!w) wrappers.set(type, (w = make(type)))
  return w
}
