// The reconciler: fibers, lanes, the interruptible work loop, commit, and hooks.
//
// Design notes
// - Double-buffered fiber tree (`alt_`), so a render never touches what is on screen and can be
//   thrown away or resumed at any point.
// - Lanes: Sync (DOM events, flushed in a microtask), Default (everything else urgent),
//   16 transition lanes, Retry (Suspense retries), Deferred (useDeferredValue) and Idle (what a
//   hidden <Activity> has in it).
//   Only non-urgent lanes are time-sliced.
// - Context is read by walking up the fiber parents, so there is no stack to unwind.
import { ELEMENT, PORTAL, Fragment, Suspense, Activity, StrictMode, Profiler, ErrorBoundary, VIEW_TRANSITION, CONTEXT, CONSUMER, MEMO, LAZY, RECOVERABLE } from './element.js'
import { S, SINGLE, acquire, body, clear, createNode, hoist, isResource, report, single, toHead, updateProps } from './dom.js'
import { DEV_, queueTask, setImmediateNative } from './env.js'
import { checkKeys, checkNesting, checkProps, checkTransitionNames, componentStack, hookCalled, hookMade, hooksBegin, hooksEnd, memoCacheSize, noClassSupport, pingNotInAct, updateInRender, updateNotInAct, warn } from './dev.js'
import type {
  ActionDispatch,
  AnyActionArg,
  Container,
  Context,
  DependencyList,
  Dispatch,
  EffectCallback,
  ErrorInfo,
  ReactNode,
  Ref,
  RefObject,
  Root as PublicRoot,
  RootOptions,
  SetStateAction,
  TransitionFunction,
  TransitionStartFunction,
  Usable,
  BrowserUsable,
} from './types.js'

/** This module's own copy of the flag: see env.ts. */
const DEV = DEV_

// Root, Host and Portal come first: `tag < 3` means "owns a DOM container".
// transition.ts knows the numbers of Host, Text and Off, and of the flags.
// Single: an `<html>`, `<head>` or `<body>`, which is the document's own (see "Singletons").
const enum T { Root, Host, Portal, Text, Func, Frag, Susp, Off, Prov, Cons, Err, Single }
/** `VT` is only in `sub_`, and is not reset: there is a <ViewTransition> in the subtree, or this is one. */
const enum F { Placement = 1, Update = 2, Deletion = 4, Ref = 8, Layout = 16, Passive = 32, Visibility = 64, Capture = 128, Hydrate = 256, Strict = 512, VT = 1024, Mutation = 351 }
const enum L { Sync = 1, Default = 2, Urgent = 3, T1 = 4, Transitions = 0x3fffc, Retry = 1 << 18, Deferred = 1 << 19, Idle = 1 << 20 }
const enum E { Has = 1, Insertion = 2, Layout = 4, Passive = 8, Snapshot = 16 }

// Fields ending in _ are private to the renderer and shortened together in the package build.
export interface Fiber {
  tag_: number
  type_: any
  key_: string | null
  props_: any
  /**
   * Func: hook list. Susp: truthy while showing the fallback. Err: `{error, info}`.
   * Off: while it is hidden, the lanes that were not rendered in it.
   */
  state_: any
  /**
   * Host/Text/Single: DOM node. Root: the Root. Portal: container. Err: shared instance.
   * A <ViewTransition>: what its `ref` and its events are given.
   * Susp: while it has no child, where the server's markup for it starts (see "Hydration").
   */
  node_: any
  parent_: Fiber | null
  child_: Fiber | null
  sibling_: Fiber | null
  index_: number
  alt_: Fiber | null
  flags_: number
  /** Flags of the subtree. */
  sub_: number
  lanes_: number
  /** Lanes of the subtree. */
  cl_: number
  del_: Fiber[] | null
  fx_: Effect[] | null
  deps_: any[] | null
  /** The values read from the contexts in `deps_`, by a component. */
  cv_: any[] | null
  /** Off: subtree lanes to restore when leaving. */
  pl_: number
}
/** `h`: what hydrates the server's markup, for a root made by `hydrateRoot`. `o`: the options that it was made with. */
interface Root { c: any; cur_: Fiber; el_: any; pending_: number; suspended_: number; pinged_: number; h: Hydration | undefined; o: RootOptions; d?: 1 }
interface Effect { t: number; c: () => any; i: { d: any }; d: DependencyList | undefined }
interface Update { l: number; a: any; r: number }
interface Queue { p: Update[]; r: any; s: any; d: any }
/** `k`: in development, the name of the hook. */
interface Hook { s: any; b: any; bq: Update[]; q: Queue | null; n: Hook | null; k?: string }

const is = Object.is
const isArray = Array.isArray

const mk = (tag: number, props: any, key: string | null, type?: any): Fiber => ({
  tag_: tag, type_: type, key_: key, props_: props, state_: null, node_: null, parent_: null, child_: null, sibling_: null, index_: 0,
  alt_: null, flags_: 0, sub_: 0, lanes_: 0, cl_: 0, del_: null, fx_: null, deps_: null, cv_: null, pl_: 0,
})

/** Returns the work-in-progress twin of a committed fiber, reset to mirror it. */
function clone(cur: Fiber, props: any): Fiber {
  let w = cur.alt_
  if (!w) {
    w = mk(cur.tag_, props, cur.key_, cur.type_)
    w.alt_ = cur
    cur.alt_ = w
  } else {
    w.props_ = props
    w.flags_ = w.sub_ = 0
    w.del_ = null
  }
  w.node_ = cur.node_; w.state_ = cur.state_; w.child_ = cur.child_; w.lanes_ = cur.lanes_; w.cl_ = cur.cl_
  w.fx_ = cur.fx_; w.deps_ = cur.deps_; w.cv_ = cur.cv_; w.index_ = cur.index_
  return w
}

// ---------------------------------------------------------------------------------------------
// Scheduling
// ---------------------------------------------------------------------------------------------

const roots = new Set<Root>()
let wipRoot: Root | null = null
let wip: Fiber | null = null
let rootLanes = 0
/** Lanes to render in the current subtree: rootLanes plus the base lanes of revealed hidden trees. */
let subLanes = 0
/** The render suspended in a way that must not be committed (a transition keeps the old UI). */
let delayed = false
let pinged = false
let fatal: any[] | null = null
/**
 * The boundaries that something in them suspended, whose fallback is rendered once the rest of what
 * is in them is: as in React, what comes after what suspended is rendered too, so that its data is
 * asked for, and what it throws is found.
 */
let pend = new Map<Fiber, Fiber[]>()
/**
 * What each component gave in a render that was not urgent (keyed by its committed fiber): its props,
 * `subLanes`, hooks, effects, contexts and their values, children, `changed` and effect flags. When
 * something urgent interrupts that render, the next render of the same lanes takes these instead of
 * calling the components again, for those whose props and contexts are the same and that no update
 * has reached since. Emptied when other lanes than those are rendered without being urgent.
 */
let kept = new Map<Fiber, any[]>()
let keptLanes = 0
let working = false
/** Updates dispatched while a render is in progress; they join the queues once it finishes. */
let interleaved: any[] = []
let passiveRoot: Fiber | null = null
/**
 * The passive cleanups of what was deleted, by the fiber it was deleted from. They run where React
 * runs them: on the way down, at that fiber, before what is under it (and after what came before).
 */
let passiveDestroys = new Map<Fiber, { d: any }[]>()
let dying: { d: any }[] = []
let microQueued = false
let macroQueued = false
let deadline = 0
let port: any
/**
 * A commit that waits for the browser to start a view transition (see transition.ts), as the
 * function that makes it now. Until it is made, nothing is rendered, except what is urgent, which
 * does not wait for it.
 */
let held: (() => void) | null | void

let transition = false
let nextT: number = L.T1
let eventT = 0
// Async action scope: every transition started while an async action is running shares one lane,
// and that lane cannot commit until all of them have settled.
let actionLane = 0
let actionCount = 0
let actionThenable: Promise<void> | null = null
let actionDone: () => void
/** The event that `startTransition` was last called in: see `submit`. */
let tEvent: any

const tLane = () => {
  if (actionLane) return actionLane
  if (!eventT) {
    eventT = nextT
    nextT <<= 1
    if (!(nextT & L.Transitions)) nextT = L.T1
    queueTask(() => (eventT = 0)) // transitions of one event share a lane
  }
  return eventT
}
const requestLane = () => (transition ? tLane() : S.ev || L.Default)

const markLanes = (f: Fiber, lane: number) => {
  f.lanes_ |= lane
  if (f.alt_) f.alt_.lanes_ |= lane
  for (let p = f.parent_; p; p = p.parent_) {
    p.cl_ |= lane
    if (p.alt_) p.alt_.cl_ |= lane
  }
}
const rootOf = (f: Fiber): Root | null => {
  while (f.parent_) f = f.parent_
  return f.tag_ === T.Root ? f.node_ : null // unmounted subtrees are detached from their parent
}

/**
 * Infinite update loops. As React does, the commits of a root that are each made because of an
 * update during the commit before (`committing`: also in its synchronous passive effects) are
 * counted (`nested`), and an update that would make a 51st throws. `hit`: there was such an update
 * since the last commit started. A commit after none starts the count again.
 */
let nested = 0
let hit = false
let committing: Root | null = null

function scheduleUpdate(f: Fiber, lane: number, queue?: Queue, update?: Update) {
  const root = rootOf(f)
  if (!root) return
  if (!hit && root === committing) {
    hit = true
    if (++nested > 50) {
      nested = 0
      throw Error(
        'Maximum update depth exceeded' +
          (DEV && process.env.NODE_ENV !== 'production'
            ? '. This can happen when a component repeatedly calls setState inside componentWillUpdate or componentDidUpdate. React limits the number of nested updates to prevent infinite loops.'
            : ''),
      )
    }
  }
  kept.delete(f)
  if (f.alt_) kept.delete(f.alt_)
  if (wipRoot) interleaved.push(f, lane, queue, update)
  else {
    if (queue) queue.p.push(update!)
    markLanes(f, lane)
  }
  root.pending_ |= lane
  root.suspended_ = root.pinged_ = 0
  ensureScheduled(root)
}
const flushInterleaved = () => {
  const q = interleaved
  interleaved = []
  for (let i = 0; i < q.length; i += 4) {
    if (q[i + 2]) q[i + 2].p.push(q[i + 3])
    markLanes(q[i], q[i + 1])
  }
}

/** Renders synchronous updates in a microtask. */
const micro = () => {
  if (!microQueued) {
    microQueued = true
    queueTask(() => {
      microQueued = false
      // Between the handlers of a DOM event, rendering waits for the last one, which calls `S.fl`.
      // The macrotask is the safety net for an event that something else stopped on its way.
      if (S.busy()) requestMacro()
      else flush(true)
    })
  }
}
const ensureScheduled = (root: Root) => {
  roots.add(root)
  S.fl!()
}
const tick = () => {
  macroQueued = false
  deadline = performance.now() + 5
  flush(false)
}
const requestMacro = () => {
  if (macroQueued) return
  macroQueued = true
  if (setImmediateNative) setImmediateNative(tick)
  else {
    if (!port) {
      const c = new MessageChannel()
      c.port1.onmessage = tick
      port = c.port2
    }
    port.postMessage(0)
  }
}

const nextLanes = (root: Root): number => {
  const u = root.pending_ & (~root.suspended_ | root.pinged_)
  // Transitions render one lane at a time, so one that is waiting for data never holds back another.
  const t = u & L.Transitions
  const n = u & L.Sync || u & L.Default || (t & -t) || u & L.Retry || u
  // As in React, an update that no event made waits for the transition that is being rendered.
  return n === L.Default && wip && wipRoot === root && rootLanes & u & L.Transitions ? rootLanes : n
}

function flush(sync: boolean) {
  if (working) return
  if (!sync) flushPassive()
  for (const root of roots) {
    for (;;) {
      const lanes = nextLanes(root)
      if (!lanes) {
        roots.delete(root)
        break
      }
      if (sync && !(lanes & L.Sync)) break
      if (held) {
        if (!(lanes & L.Urgent)) break
        held()
      }
      if (passiveRoot) flushPassive() // effects of the previous commit run before the next render
      else if (!renderRoot(root, lanes, sync)) break
    }
  }
  if ((roots.size && !held) || passiveRoot) requestMacro()
}

function renderRoot(root: Root, lanes: number, sync: boolean): boolean {
  if (wipRoot !== root || rootLanes !== lanes) {
    wipRoot = root
    rootLanes = subLanes = lanes
    delayed = pinged = false
    pend.clear()
    if (!(lanes & L.Urgent) && keptLanes !== lanes) {
      kept.clear()
      keptLanes = lanes
    }
    if ((H = root.h)) H.reset_()
    flushInterleaved()
    wip = clone(root.cur_, null)
  }
  const slice = !sync && !(lanes & L.Urgent)
  working = true
  for (;;) {
    try {
      // Hydration does not yield: the HTML parser may be changing the nodes that it is going through.
      while (wip && !(slice && !(H && H.on_) && performance.now() >= deadline)) {
        const f: Fiber = wip
        const next = begin(f)
        if (next) wip = next
        else completeUnit(f)
      }
      break
    } catch (e) {
      handleThrow(e)
    }
  }
  working = false
  if (wip) return false // yielded to the browser; resumed on the next tick
  wipRoot = null
  flushInterleaved()
  if (fatal) {
    // Nothing caught the error: report it and unmount the tree.
    const f = fatal
    fatal = null
    tell(root, 0, f[0], f[1])
    root.el_ = null
    scheduleUpdate(root.cur_, L.Sync)
  } else if (delayed) {
    if (!pinged) {
      root.suspended_ |= lanes
      root.pinged_ &= ~lanes
    }
  } else {
    if (lanes === keptLanes) kept.clear()
    commitRoot(root, root.cur_.alt_!, lanes)
  }
  return true
}

const pings = new WeakMap<any, Set<any>>()
const attachPing = (thenable: any, root: Root, boundary: Fiber | null) => {
  let s = pings.get(thenable)
  if (!s) {
    const set = (s = new Set())
    pings.set(thenable, set)
    const wake = () => {
      pings.delete(thenable)
      set.forEach((x) => {
        if (x.tag_) scheduleUpdate(x, x.tag_ === T.Susp ? L.Retry : L.Idle)
        else {
          if (x === wipRoot) pinged = true
          x.pinged_ |= x.suspended_
          ensureScheduled(x)
        }
      })
    }
    thenable.then(wake, wake)
  }
  s.add(root)
  if (boundary) s.add(boundary)
}

/**
 * An error is told to the root: to `onCaughtError` when an <ErrorBoundary> has it, or else (`un`)
 * to `onUncaughtError`. As in React, without those it is written with `console.error`, or
 * reported as the browser reports an uncaught error.
 */
const tell = (root: Root | null, caught: any, e: any, info: ErrorInfo) => {
  // Development: in `act`, as in React, it is thrown to the caller of `act` instead (`actErrors`).
  if (DEV && process.env.NODE_ENV !== 'production' && !caught && inAct()) {
    actThrown().push(e)
    return
  }
  const fn = root && (caught ? root.o.onCaughtError : root.o.onUncaughtError)
  fn ? fn(e, info) : caught ? console.error(e) : report(e)
}

/** What a boundary is told with an error thrown at `f`: where that is, which only a development build knows. */
const infoOf = (f: Fiber): ErrorInfo => ({ componentStack: DEV && process.env.NODE_ENV !== 'production' ? componentStack(f, T.Host) : '' })

function handleThrow(e: any) {
  rendering = null
  const thenable = e && typeof e.then === 'function'
  let b = wip
  if (H && (e === H || ((H.on_ || H.first_) && !thenable))) {
    // The markup is not what the client renders (`miss_` threw), or what is hydrated failed. As
    // in React, the client renders the boundary whose content is being hydrated again, or else the
    // whole root, whose container is cleared in the commit. An error boundary does not catch what
    // is thrown while hydrating: it may catch it then. What the root's first render throws where
    // the client renders (a boundary of the server that failed) has it render the whole root, as
    // React does when it renders it again after an error.
    for (; b && !H.hydrating_(b); b = b.parent_) if (b.tag_ === T.Off) subLanes = b.pl_
    H.fail_(b, e)
    if (b) {
      H.restore_(b)
      b.flags_ &= F.Placement
      b.lanes_ |= subLanes // not to be passed over
      b.del_ = null
      wip = b
    } else {
      wipRoot!.d = 1
      subLanes = rootLanes
      delayed = false
      wip = clone(wipRoot!.cur_, null)
    }
    return
  }
  for (; b; b = b.parent_) {
    if (b.tag_ === T.Off) {
      subLanes = b.pl_
      // What is thrown in a hidden <Activity> stays in there: it keeps what it has, until the
      // promise settles or it is rendered again, which it is when it is shown.
      if (b.type_ && b.props_.mode === 'hidden') break
    }
    if (!(b.flags_ & F.Capture) && b.tag_ === (thenable ? T.Susp : T.Err)) break
  }
  if (thenable) {
    if (DEV && process.env.NODE_ENV !== 'production') pingOutsideAct(e)
    attachPing(e, wipRoot!, b)
    // A render that keeps what is on screen (a transition) waits for the data, whatever else it finds.
    if (b ? waits(b) : !(rootLanes & L.Urgent)) delayed = true
    // As in React, what comes after it is rendered too (not while hydrating), so that its data is asked for, and
    // what it throws is found.
    const f = wip!
    if (!(H && H.on_) && f !== b) {
      let k = f
      if (b) k = b
      else while (k.parent_) k = k.parent_
      ;(pend.get(k) || pend.set(k, []).get(k)!).push(f)
      f.child_ = null
      completeUnit(f)
      return
    }
    if (!b) {
      delayed = true
      wip = null
      return
    }
  } else {
    // What an error boundary throws away is not waited for.
    pend.forEach((l, k) => {
      l = l.filter((x) => {
        for (; x; x = x.parent_!) if (x === b) return
        return 1
      })
      l.length ? pend.set(k, l) : pend.delete(k)
    })
    if (H) H.drop_()
    if (!b) {
      fatal = [e, infoOf(wip!)]
      wip = null
      return
    }
  }
  if (b.tag_ === T.Err) {
    const info = infoOf(wip!)
    b.state_ = { error: e, info }
    tell(wipRoot, 1, e, info)
    if (b.props_.onError) b.props_.onError(e, info)
  }
  unwind(b)
}

/** No boundary, or a non-urgent render, which never hides content that is already visible: it waits for the data without committing anything. */
const waits = (b: Fiber | null) =>
  !b || (b.tag_ === T.Susp && !(rootLanes & L.Urgent) && b.alt_ && (b.alt_.child_ ? !b.alt_.state_ : rootLanes & L.Transitions && (b.flags_ & F.Placement || b.lanes_)))

const unwind = (b: Fiber) => {
  if (H && b.tag_ !== T.Off) b.tag_ === T.Err ? H.caught_(b) : H.restore_(b)
  b.flags_ = (b.flags_ & F.Placement) | F.Capture
  b.del_ = null
  wip = b
}

// ---------------------------------------------------------------------------------------------
// Render phase
// ---------------------------------------------------------------------------------------------

// Singletons: an `<html>`, a `<head>` or a `<body>` is not created, inserted or removed, as in
// React. Its fiber takes the document's own element (`T.Single`), and the element's attributes are
// what the fiber's props say for as long as it is rendered and shown: what it had before goes. What
// is in an `<html>` or a `<body>` goes where it would go without them, which in a document, or in
// its `<html>`, is the `<body>`. What is in a `<head>` goes into the head.

/** The fiber whose DOM node is where the nodes of `f` go. */
const hostFiber = (f: Fiber) => {
  while (f.tag_ > 2 && f.type_ !== 'head') f = f.parent_!
  return f
}
const hostAt = (f: Fiber): any => ((f = hostFiber(f)).tag_ ? f.node_ : body(f.node_.c))

// Development: for the warning about HTML that a parser would not build as it is written.
/** The tags of the elements that `f` is in, from the inside out, up to the container. */
const htmlAround = (f: Fiber) => {
  const tags: string[] = []
  while ((f = f.parent_!).tag_ && f.tag_ !== T.Portal) if (f.tag_ === T.Host || f.tag_ === T.Single) tags.push(f.type_)
  tags.push((f.tag_ ? f.node_ : f.node_.c).localName)
  return tags
}

const tagOf = (type: any, props: any): number => {
  const t =
    typeof type === 'string' ? (isResource(type, props) ? T.Func : SINGLE.test(type) ? T.Single : T.Host)
    : typeof type === 'function' ? T.Func
    : type === Fragment || type === StrictMode || type === Profiler || type === VIEW_TRANSITION ? T.Frag
    : type === Suspense ? T.Susp
    : type === Activity ? T.Off
    : type === ErrorBoundary ? T.Err
    : type && (type.$$typeof === CONTEXT ? T.Prov : type.$$typeof === CONSUMER ? T.Cons : type.$$typeof === MEMO || type.$$typeof === LAZY ? T.Func : 0)
  if (!t) throw Error('Invalid element type: ' + String(type))
  return t
}

// As in React, a thenable with a status that is not its own (Flight's chunks have several) is
// listened to all the same, which lets it start whatever lazy work it does, and may settle it then
// and there. What settles it is written down in React's way.
const readThenable = (t: any) => {
  for (let listened = 0; ; listened = 1) {
    if (t.status === 'fulfilled') return t.value
    if (t.status === 'rejected') throw t.reason
    if (listened) throw t
    t.status ||= 'pending'
    t.then(
      (v: any) => { t.status = 'fulfilled'; t.value = v },
      (e: any) => { t.status = 'rejected'; t.reason = e },
    )
  }
}

/** What a lazy (a child or a type) or a thenable stands for: React reads them where it meets them. */
const unwrap = (c: any): any => {
  while (c && (c._init || typeof c.then === 'function')) c = c._init ? c._init(c._payload) : readThenable(c)
  return c
}

const lookup = (f: Fiber, ctx: any) => {
  for (let p = f.parent_; p; p = p.parent_) if (p.tag_ === T.Prov && p.type_ === ctx) return p.props_.value
  return ctx._v
}

/** Marks every consumer of `ctx` below `parent` as needing work, even behind memo bailouts. */
function propagate(parent: Fiber, ctx: any, lanes: number): boolean {
  let found = false
  for (let f = parent.child_; f; f = f.sibling_) {
    // What is in a boundary that is still as the server sent it is not known: it is rendered again.
    const self = (!!f.deps_ && f.deps_.includes(ctx)) || dehydrated(f)
    if (self) {
      f.lanes_ |= lanes
      if (f.alt_) f.alt_.lanes_ |= lanes
    }
    const below = !(f.tag_ === T.Prov && f.type_ === ctx) && propagate(f, ctx, lanes)
    if (below) {
      f.cl_ |= lanes
      if (f.alt_) f.alt_.cl_ |= lanes
    }
    found = found || self || below
  }
  return found
}

const cloneChildren = (f: Fiber) => {
  let prev: Fiber | null = null
  for (let c = f.child_; c; c = c.sibling_) {
    const n = clone(c, c.props_)
    n.parent_ = f
    n.sibling_ = null
    if (prev) prev.sibling_ = n
    else f.child_ = n
    prev = n
  }
}

function reconcile(parent: Fiber, kids: any) {
  const cur = parent.alt_
  // Children of a brand-new parent are appended when the parent's DOM node is built, and what is
  // hydrated is in its place already.
  const track = (!!cur && !(H && H.on_)) || parent.tag_ === T.Portal
  let old: Fiber | null = cur ? cur.child_ : null
  let map: Map<any, Fiber> | undefined
  let first: Fiber | null = null
  let prev: Fiber | null = null
  let last = 0

  if (kids && kids.$$typeof === ELEMENT && kids.type === Fragment && kids.key === null && kids.props.ref === undefined) kids = kids.props.children
  if (!isArray(kids)) kids = [kids]
  else if (DEV && process.env.NODE_ENV !== 'production') checkKeys(kids, parent)

  const take = (key: any, i: number): Fiber | null | undefined => {
    if (!map) {
      if (!old) return null
      if (old.index_ === i && old.key_ === key) {
        const o = old
        old = o.sibling_
        return o
      }
      map = new Map()
      for (; old; old = old.sibling_) map.set(old.key_ ?? old.index_, old)
    }
    const k = key ?? i
    const o = map.get(k)
    if (o) map.delete(k)
    return o
  }
  const del = (o: Fiber) => {
    ;(parent.del_ ||= []).push(o)
    parent.flags_ |= F.Deletion
  }

  for (let i = 0; i < kids.length; i++) {
    let c = kids[i]
    let nf: Fiber | null = null
    let o: Fiber | null | undefined
    // A lazy child (one that Flight has yet to receive) is what it resolves to, as is a thenable.
    c = unwrap(c)
    const t = typeof c
    if ((t === 'string' && c !== '') || t === 'number' || t === 'bigint') {
      o = take(null, i)
      nf = o && o.tag_ === T.Text ? clone(o, '' + c) : mk(T.Text, '' + c, null)
    } else if (t === 'object' && c) {
      if (c.$$typeof === ELEMENT) {
        const tag = tagOf(c.type, c.props)
        o = take(c.key, i)
        // As in React, a lazy type is the same as the type it resolves to: Flight makes new ones
        // for each payload that it reads, and what it renders must keep its state.
        nf = o && o.tag_ === tag && (o.type_ === c.type || unwrap(o.type_) === unwrap(c.type)) ? clone(o, c.props) : mk(tag, c.props, c.key, c.type)
      } else if (c.$$typeof === PORTAL) {
        o = take(c.key, i)
        const props = { children: c.children }
        nf = o && o.tag_ === T.Portal && o.node_ === c.containerInfo ? clone(o, props) : mk(T.Portal, props, c.key)
        nf.node_ = c.containerInfo
      } else {
        if (!c[Symbol.iterator]) throw Error('Objects are not valid as a child')
        o = take(null, i)
        const arr = isArray(c) ? c : Array.from(c)
        nf = o && o.tag_ === T.Frag && !o.type_ ? clone(o, arr) : mk(T.Frag, arr, null)
      }
    }
    if (!nf) continue
    if (o && nf.alt_ === o) {
      if (o.index_ < last) nf.flags_ |= F.Placement // moved
      else last = o.index_
    } else {
      if (o) del(o)
      if (track) nf.flags_ |= F.Placement
    }
    nf.index_ = i
    nf.parent_ = parent
    nf.sibling_ = null
    if (prev) prev.sibling_ = nf
    else first = nf
    prev = nf
  }
  if (map) map.forEach(del)
  else for (; old; old = old.sibling_) del(old)
  // In the order of the old children, as React unmounts them.
  if (parent.del_) parent.del_.sort((a, b) => a.index_ - b.index_)
  parent.child_ = first
}

function beginSuspense(f: Fiber, lanes: number): Fiber | null {
  const cur = f.alt_
  const props = f.props_
  const curP = cur && cur.child_ // the Offscreen fiber wrapping the primary content
  const wasSuspended = cur && cur.state_
  let P: Fiber
  // Nothing of it is in the DOM, so what is rendered has to be put there.
  let place: any = cur && !curP
  // While it has no child, it is still as the server sent it, from `cur.node_` on. As in React, when
  // new props reach it, it is hydrated with the props it had first, and then rendered with the new
  // ones (1); when that suspends, or the context changed, the client renders it instead (2), and a
  // transition keeps it as it is (`waits`). Being tried again (`L.Retry`) is no change.
  const changed = cur && (lanes & ~L.Retry || f.flags_ & F.Placement ? 2 : +(cur.props_ !== f.props_))
  const r = H && H.boundary_(f, cur && !curP && cur.node_, f.flags_ & F.Capture, changed)
  if (typeof r === 'object') {
    // It stays like that, until its content arrives from the server or what suspended is ready.
    f.node_ = r[0]
    if (r[1]) attachPing(r[1], wipRoot!, f)
    f.child_ = f.state_ = null
    return null
  }
  if (r != null) place = r
  if (place) f.flags_ |= F.Placement
  if (!(f.flags_ & F.Capture)) {
    let kids = props.children
    if (r === 0 && changed === 1) {
      kids = cur!.props_.children
      f.lanes_ = rootLanes
    }
    // Try the content.
    P = curP ? clone(curP, { children: kids }) : mk(T.Off, { children: kids }, null)
    P.parent_ = f
    P.sibling_ = null
    f.child_ = P
    f.state_ = null
    if (wasSuspended) {
      f.del_ = [curP!.sibling_!]
      f.flags_ |= F.Deletion
    }
    return P
  }
  // The content suspended: keep what was committed (hidden, state preserved) and render the fallback.
  if (curP) {
    P = clone(curP, curP.props_)
    P.state_ = curP.state_ | subLanes // remember which lanes still have to render in there
    P.cl_ = curP.cl_ & ~subLanes
    P.lanes_ = 0
    if (!curP.state_) P.flags_ |= F.Visibility
  } else {
    P = mk(T.Off, { children: null }, null)
    P.state_ = subLanes
  }
  const fallbackProps = { children: props.fallback }
  let Fb: Fiber
  if (wasSuspended) Fb = clone(curP!.sibling_!, fallbackProps)
  else {
    Fb = mk(T.Frag, fallbackProps, null, Fragment)
    if (cur) Fb.flags_ |= F.Placement
  }
  P.parent_ = Fb.parent_ = f
  P.sibling_ = Fb
  Fb.sibling_ = null
  Fb.index_ = 1
  f.child_ = P
  f.state_ = 1
  return Fb
}

function begin(f: Fiber): Fiber | null {
  const cur = f.alt_
  const type = f.type_
  // The top of what is mounted in a StrictMode: see `strictEffects`. As in React, of what is hydrated only a
  // <StrictMode> that is the root's element.
  if (
    DEV &&
    process.env.NODE_ENV !== 'production' &&
    !cur &&
    (H && H.on_ ? type === StrictMode && f.parent_!.tag_ === T.Root : (type === StrictMode || f.parent_!.alt_) && isStrict(f))
  )
    f.flags_ |= F.Strict
  // The content of a Suspense boundary has no type. A hidden <Activity> is rendered last, when
  // nothing else is left to do: until then it keeps what it has, and the lanes that it was not
  // rendered in.
  let later: any
  if (f.tag_ === T.Off) {
    f.pl_ = subLanes
    later = type && f.props_.mode === 'hidden' && (!(rootLanes & L.Idle) || f.flags_ & F.Capture)
  } else if (H) {
    if ((f.tag_ === T.Susp || f.tag_ === T.Err) && !(f.flags_ & F.Capture)) H.save_(f)
    // The server renders no portals.
    if (f.tag_ === T.Portal) H.off_(f)
  }
  if (cur && f.tag_ === T.Func && type.$$typeof === MEMO && cur.props_ !== f.props_ && type._e(cur.props_, f.props_))
    f.props_ = cur.props_
  if (cur && cur.props_ === f.props_ && !(f.lanes_ & subLanes) && !(f.flags_ & F.Capture)) {
    if (!(f.cl_ & subLanes)) return null
    // A boundary showing its fallback retries its content whenever something inside has work.
    if (!later && (f.tag_ !== T.Susp || !f.state_)) {
      cloneChildren(f)
      return f.child_
    }
  }
  if (later) {
    f.state_ = (cur && cur.state_) | subLanes
    // Something was thrown in it (`F.Capture`): then it is not tried again by itself.
    f.lanes_ = f.flags_ & F.Capture ? 0 : L.Idle
    f.child_ = cur ? cur.child_ : null
    if (cur && !cur.state_) f.flags_ |= F.Visibility | F.Passive
    return null
  }
  const lanes = f.lanes_ & subLanes
  f.lanes_ = 0
  const props = f.props_
  let kids: any
  switch (f.tag_) {
    case T.Root:
      kids = f.node_.el_
      if (H) H.root_(hostAt(f))
      break
    case T.Host:
    case T.Single:
      if (props.ref != null && typeof props.ref !== 'function' && typeof props.ref !== 'object')
        throw Error('Expected ref to be a function' + (DEV && process.env.NODE_ENV !== 'production' ? ', an object returned by React.createRef(), or undefined/null.' : ''))
      if (!f.node_) {
        const at = hostAt(f.parent_!)
        if (f.tag_ === T.Single) {
          // The document's own: see "Singletons".
          const doc = at.ownerDocument
          f.node_ = doc[type] || doc.documentElement
          if (H && H.single_(f.node_)) f.flags_ |= F.Hydrate
          if (DEV && process.env.NODE_ENV !== 'production') checkNesting(type, htmlAround(f))
        } else if ((f.node_ = hoist(type, props, at, H && H.on_))) {
          // It goes into the head, in the commit: the markup does not have it here. One that the
          // document has already (it has a parent) is hydrated where it is.
          if (H) H.off_(f, f.node_.parentNode && f.node_)
          f.flags_ |= F.Placement
        } else {
          if ((f.node_ = H && H.element_(type, props))) f.flags_ |= F.Hydrate
          else {
            // Not in the server's markup: built here, with everything in it.
            if (H && H.off_(f)) {
              f.flags_ |= F.Placement
              H.miss_(0, 0, type)
            }
            f.node_ = createNode(type, props, at)
          }
          if (DEV && process.env.NODE_ENV !== 'production') {
            // What is in an `<svg>` or a `<math>` has no such rules.
            if (f.node_.namespaceURI.endsWith('xhtml')) checkNesting(type, htmlAround(f))
            checkProps(type, props, true)
          }
        }
      }
      // A form knows its fiber, for `requestFormReset` and for the errors of its action.
      if (type === 'form') f.node_._f = f
      // As in React, what is in a `<noscript>` is only for a browser without scripts: it is not built here.
      kids = props.dangerouslySetInnerHTML || type === 'noscript' ? null : props.children
      break
    case T.Text:
      return null
    case T.Func: {
      let fn = type
      if (typeof fn === 'string') fn = Resource
      else while (typeof fn !== 'function') fn = fn.$$typeof === MEMO ? fn._r : unwrap(fn)
      // A class of compat calls what StrictMode calls twice itself, in the order of React.
      if (DEV && process.env.NODE_ENV !== 'production' && !S.w) noClassSupport(fn)
      const w = S.w ? S.w(fn) : fn
      // What a render that was not urgent gave, before something urgent interrupted it: kept while
      // nothing that it read has changed (see `kept`).
      const k = cur && w === fn && !(rootLanes & L.Urgent) && (kept.get(cur) || kept.get(f))
      if (k && k[1] === subLanes && (k[0] === props || (type.$$typeof === MEMO && type._e(k[0], props))) && (!k[4] || k[4].every((c: any, i: number) => is(lookup(f, c), k[5][i])))) {
        ;[, , f.state_, f.fx_, f.deps_, f.cv_, kids, changed] = k
        f.flags_ |= k[8]
      } else {
        kids = renderWithHooks(f, w, props, w !== fn)
        // What an urgent render renders again is not kept: the effects that it runs make those of the
        // interrupted render out of date.
        if (cur) rootLanes & L.Urgent ? (kept.delete(cur), kept.delete(f)) : kept.set(cur, [props, subLanes, f.state_, f.fx_, f.deps_, f.cv_, kids, changed, f.flags_ & (F.Layout | F.Passive)])
      }
      if (cur && cur.props_ === props && !changed) {
        // Nothing this component depends on changed: keep its children as they are, and its
        // effects (as in React, none of them runs).
        cur.lanes_ &= ~subLanes
        f.fx_ = cur.fx_
        f.flags_ &= ~(F.Layout | F.Passive)
        cloneChildren(f)
        return f.child_
      }
      break
    }
    case T.Frag:
      if (type === VIEW_TRANSITION) f.node_ ||= S.vi!(props)
      kids = isArray(props) ? props : props.children
      break
    case T.Prov:
      if (cur && !is(cur.props_.value, props.value)) propagate(f, type, rootLanes)
      kids = props.children
      break
    case T.Cons:
      f.deps_ = [type._c]
      kids = props.children(lookup(f, type._c))
      break
    case T.Err: {
      const inst = f.node_ || (f.node_ = { p: undefined, f, r: null })
      inst.f = f
      if (inst.p !== undefined) {
        f.state_ = inst.p
        inst.p = undefined
      }
      if (f.state_) {
        const fb = props.fallback
        inst.r ||= () => {
          inst.p = null
          if (DEV && process.env.NODE_ENV !== 'production' && !inAct()) updateNotInAct(inst.f)
          scheduleUpdate(inst.f, requestLane())
        }
        kids = typeof fb === 'function' ? fb(f.state_.error, inst.r, f.state_.info) : fb
      } else kids = props.children
      break
    }
    case T.Susp:
      return beginSuspense(f, lanes)
    case T.Off:
      // Here, a hidden <Activity> is rendered with what it skipped, and stays hidden (`later`).
      later = type && props.mode === 'hidden'
      if (later || (cur && cur.state_)) {
        // Revealing a hidden tree: also render what was skipped while it was hidden.
        if (cur) subLanes |= cur.state_
        // What is rendered in a hidden tree is hidden in the commit. An <Activity> also takes the
        // passive effects away, and brings them back.
        f.flags_ |= type ? F.Visibility | F.Passive : F.Visibility
      }
      f.state_ = later ? L.Idle : 0
      kids = props.children
      break
    default:
      kids = props.children
  }
  reconcile(f, kids)
  return f.child_
}

/** `only`: for a text that the server did not write, which only a text that is all an element has can be, as in React. */
const suppressed = (f: Fiber, only?: any) => {
  const p = hostFiber(f).props_
  return p?.suppressHydrationWarning && !(only && typeof p.children === 'object')
}

function complete(f: Fiber) {
  const cur = f.alt_
  if (H) H.back_(f)
  if (f.tag_ === T.Host || f.tag_ === T.Single) {
    // What the server put in there for an inner HTML, as the text of a textarea or in a noscript is not rendered.
    if (f.flags_ & F.Hydrate) H!.close_(f.node_, f.props_.dangerouslySetInnerHTML || /^(textarea|noscript)$/.test(f.type_))
    // A singleton is the document's, and changes when the commit has made the changes in it: see `layout`.
    else if (!cur && f.tag_ === T.Single) f.flags_ |= F.Layout
    else if (!cur) {
      for (let c = f.child_; c; c = c.sibling_) insert(c, f.node_, null)
      updateProps(f.node_, {}, f.props_)
    } else if (cur.props_ !== f.props_) {
      f.flags_ |= F.Update
      if (DEV && process.env.NODE_ENV !== 'production') checkProps(f.type_, f.props_)
    }
  } else if (f.tag_ === T.Text) {
    if (!f.node_) {
      if (DEV && process.env.NODE_ENV !== 'production') checkNesting('#text', htmlAround(f), f.props_)
      const n = H && H.text_()
      f.node_ = n || document.createTextNode(f.props_)
      if (n) {
        // As in React, the text of the server stays in an element that says so, and so does one that the
        // parser has changed: line breaks are `\n` there, and there is no `\0`.
        if (n.data !== ('' + f.props_).replace(/\r\n?/g, '\n').replace(/\0/g, '') && !suppressed(f)) {
          f.flags_ |= F.Update
          H!.miss_(f.props_, n)
        }
      } else if (H && H.on_)
        // Under `suppressHydrationWarning`, it is left out until it changes (`_q`), as in React.
        suppressed(f, 1) ? (f.node_._q = 1) : ((f.flags_ |= F.Placement), H.miss_(f.props_))
    } else if (cur && cur.props_ !== f.props_) f.flags_ |= f.node_._q && !f.node_.parentNode ? F.Update | F.Placement : F.Update
  } else if (f.tag_ === T.Off) subLanes = f.pl_
  else if (H && (f.tag_ === T.Root || f.tag_ === T.Susp)) H.end_(f)
  if (hasRef(f) && ((cur && cur.props_.ref) != f.props_.ref || (!cur && f.props_.autoFocus))) f.flags_ |= F.Ref
  // Bubble flags and lanes. Children shared with the committed tree carry stale flags.
  const shared = !!cur && cur.child_ === f.child_
  let sub = shared ? cur.sub_ & F.VT : f.type_ === VIEW_TRANSITION ? F.VT : 0
  let cl = 0
  for (let c = f.child_; c; c = c.sibling_) {
    cl |= c.lanes_ | c.cl_
    if (!shared) sub |= c.flags_ | c.sub_
  }
  f.sub_ = sub
  // What a hidden <Activity> was not rendered in is not left to do in those lanes: it is in Idle.
  f.cl_ = f.type_ ? cl & ~f.state_ : cl
}

/**
 * Passes over the fibers from `f` on that are as they were and have nothing to do (as `begin` would
 * find), with what `complete` would give them, so that an update in one of many siblings does not go
 * through all of them. Returns the first that is to be worked on.
 */
const skip = (f: Fiber | null): Fiber | null => {
  for (; f && f.alt_ && f.alt_.props_ === f.props_ && !((f.lanes_ | f.cl_) & subLanes) && !(f.flags_ & F.Capture) && f.tag_ !== T.Off && !(H && H.on_); f = f.sibling_)
    f.sub_ = f.alt_.sub_ & F.VT
  return f
}

const completeUnit = (f: Fiber) => {
  for (;;) {
    if (pend.delete(f)) {
      if (f.tag_ !== T.Root) return unwind(f)
      delayed = true
      wip = null
      return
    }
    wip = f
    complete(f)
    if ((wip = skip(f.sibling_))) return
    if (!(f = f.parent_!)) {
      wip = null
      return
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Hydration
// ---------------------------------------------------------------------------------------------

/**
 * What takes the DOM nodes of the server's markup for the fibers of a root, instead of creating
 * them: see hydrate.ts, which is only in a bundle that uses `hydrateRoot`. It knows the markup and
 * where in it the render is; the reconciler tells it what it renders, and sets the flags.
 */
export interface Hydration {
  /** Hydrating: the fibers that are rendered now take their nodes from the markup. */
  readonly on_: boolean
  /** The first render of the root, which hydrates it, has not been committed. */
  readonly first_: boolean
  /** A render starts. */
  reset_(): void
  /** The root is rendered: its first render hydrates what is in `container`. */
  root_(container: any): void
  /**
   * The markup is not what the client renders, which has `client` there, a text, or an element
   * of `type`, and the markup `server`, a node. Any of them may be missing. Throws this hydration
   * (see `handleThrow`).
   */
  miss_(client?: any, server?: any, type?: string): void
  /** Whether the content of this boundary is being hydrated. */
  hydrating_(f: Fiber): any
  /**
   * What `miss_` threw, or `e`, an error thrown while hydrating, is caught: the client renders the
   * boundary `f` from the start, without its markup, or with none, the root, which no longer
   * hydrates.
   */
  fail_(f: Fiber | null, e: any): void
  /** An error boundary caught an error, or nothing did: the errors that hydrating recovered from are not told, as in React. */
  drop_(): void
  /** A boundary is begun: remembers where hydration is, for `restore_`. */
  save_(f: Fiber): void
  /** A boundary caught what was thrown inside of it: goes back to where it was begun. */
  restore_(f: Fiber): void
  /** An error boundary caught an error: it renders its fallback where its content was, which was not hydrated. */
  caught_(f: Fiber): void
  /**
   * There is no markup for `f` where the render is: turns hydration off until `back_(f)`, and
   * returns whether it was on. Or the markup is elsewhere, in `node`: goes there until `back_(f)`.
   */
  off_(f: Fiber, node?: any): boolean | undefined
  /** `f` is complete. */
  back_(f: Fiber): void
  /** The element of this type that is next in the markup, if there is one; then goes into it. */
  element_(type: string, props: any): any
  /** A singleton is rendered: whether it is hydrated, which then goes on in it. */
  single_(node: any): any
  /** Leaves an element that `element_` returned, or a singleton. Unless `kept`, what is left in it is removed. */
  close_(node: any, kept: any): void
  /** The text that is next in the markup, if there is one. */
  text_(): any
  /** `useActionState` is mounted: its state, which is what a Server Action gave back (`formState`) when the server says it is for this one. */
  form_(initial: any): any
  /**
   * A Suspense boundary is begun. `at`: where its markup starts, when it is one that stayed as the
   * server sent it. Returns nothing when there is nothing to hydrate, 0 when the content is
   * hydrated, 1 when the client has to render the boundary, and when it stays as the server sent
   * it, where its markup starts, with a promise that is resolved when its content may have arrived.
   * `changed`: 1 when new props reached it, 2 when it is not to be hydrated (see `beginSuspense`).
   */
  boundary_(f: Fiber, at: any, captured: any, changed: any): 0 | 1 | [start: any, arrival?: Promise<void>] | undefined
  /** A root or a Suspense boundary is complete. */
  end_(f: Fiber): void
  /** The nodes of a boundary that stayed as the server sent it. */
  range_(start: any): any[]
  /** Gives a node of the markup what markup cannot say: event handlers. */
  listen_(node: any, props: any): void
  /** The render is committed: removes the markup that nothing took. */
  commit_(): void
  /** The id of `useId` for a component that is hydrated. */
  id_(f: Fiber): string
}

/** The hydration of the root that is rendered or committed, if it was made by `hydrateRoot`. */
let H: Hydration | undefined

/** A boundary that is still as the server sent it. */
const dehydrated = (f: Fiber) => f.tag_ === T.Susp && !f.child_ && f.node_

// ---------------------------------------------------------------------------------------------
// Commit phase
// ---------------------------------------------------------------------------------------------

/** `owner`: for what goes into a portal, the DOM parent that the portal itself has (for events). */
const insert = (f: Fiber, parent: any, before: any, owner?: any) => {
  if (f.tag_ === T.Host || f.tag_ === T.Text) {
    // What goes into the head is put there by the commit, not when its parent is built in a render.
    if (!f.node_._h) parent.insertBefore(f.node_, before)
    else if (!wipRoot) toHead(f.node_)
    if (owner) S.pt!(f.node_, owner)
  } else if (dehydrated(f)) for (const n of H!.range_(f.node_)) parent.insertBefore(n, before)
  else if (f.tag_ !== T.Portal) for (let c = f.child_; c; c = c.sibling_) f.type_ === 'head' ? insert(c, f.node_, null) : insert(c, parent, before, owner)
}

const hostSibling = (f: Fiber): any => {
  outer: for (;;) {
    while (!f.sibling_) {
      if (!f.parent_ || hostFiber(f.parent_) === f.parent_) return null
      f = f.parent_
    }
    f = f.sibling_
    while (f.tag_ !== T.Host && f.tag_ !== T.Text) {
      if (!(f.flags_ & F.Placement) && dehydrated(f)) return f.node_
      // What is in a <head> is not where the nodes around it go.
      if (f.flags_ & F.Placement || !f.child_ || f.tag_ === T.Portal || f.type_ === 'head') continue outer
      f = f.child_
    }
    if (!(f.flags_ & F.Placement) && !f.node_._h && f.node_.parentNode) return f.node_
  }
}

/** What the commit is removing now, with all that is in it. */
let gone: Fiber | null = null
const commitError = (f: Fiber, e: any) => {
  // A boundary that is being removed with `f` is skipped, as in React: the error goes to one that stays.
  for (let b = f.parent_, out = !gone || f === gone; b; out ||= b === gone, b = b.parent_)
    if (out && b.tag_ === T.Err && !b.state_) {
      const info = infoOf(f)
      b.node_.p = { error: e, info }
      tell(rootOf(f), 1, e, info)
      if (b.props_.onError) b.props_.onError(e, info)
      return scheduleUpdate(b, L.Sync)
    }
  const root = rootOf(f)
  tell(root, 0, e, infoOf(f))
  if (root) {
    root.el_ = null
    scheduleUpdate(root.cur_, L.Sync)
  }
}

/** Runs the cleanup that `i` holds, once. An error is reported at `f`, or as uncaught without it. */
const destroy = (i: { d: any }, f?: Fiber) => {
  const d = i.d
  i.d = undefined
  if (typeof d === 'function')
    try {
      d()
    } catch (e) {
      if (f) commitError(f, e)
      // Development: in `act`, thrown to its caller as what nothing catches is (see `tell`).
      else if (DEV && process.env.NODE_ENV !== 'production' && inAct()) actThrown().push(e)
      else report(e)
    }
}
const runDestroy = (f: Fiber, t: number) => {
  if (f.fx_) for (const e of f.fx_) if ((e.t & t) === t) destroy(e.i, f)
}
const runCreate = (f: Fiber, t: number) => {
  if (f.fx_)
    for (const e of f.fx_)
      if ((e.t & t) === t)
        try {
          e.i.d = e.c()
        } catch (err) {
          commitError(f, err)
        }
}

/** Whether `f` is what a `ref` can be given for: an element, or a <ViewTransition>. */
const hasRef = (f: Fiber) => f.tag_ === T.Host || f.tag_ === T.Single || f.type_ === VIEW_TRANSITION || (f.type_ === Fragment && !!S.fi)

// The ref a node is attached to, and its cleanup, are kept on the node (`_r`): detaching is then
// safe to ask for twice, which happens when hidden content is unmounted.
// What a ref throws goes to the nearest error boundary, as an error of an effect does.
const detachRef = (f: Fiber) => {
  const n = f.node_
  const a = n && n._r
  if (a) {
    n._r = 0
    try {
      if (typeof a[1] === 'function') a[1]()
      else if (typeof a[0] === 'function') a[0](null)
      else a[0].current = null
    } catch (e) {
      commitError(f, e)
    }
  }
}
const attachRef = (f: Fiber) => {
  const n = (f.node_ ||= S.fi!(f))
  const r = f.props_.ref
  let c
  try {
    if (typeof r === 'function') c = r(n)
    else if (r) r.current = n
  } catch (e) {
    commitError(f, e)
  }
  n._r = r && [r, c]
}

function unmount(f: Fiber, host: any) {
  if (f.fx_)
    for (const e of f.fx_) e.t & E.Passive ? dying.push(e.i) : destroy(e.i, f)
  const own = f.tag_ === T.Host || f.tag_ === T.Text
  // As in React, the handlers of what is removed are not called, also for an event that is on its way.
  if (own) f.node_._l = 0
  if (hasRef(f)) detachRef(f)
  if (f.tag_ === T.Single) single(f.node_, f.props_)
  S.fc?.(f, -1)
  if (host && dehydrated(f)) for (const n of H!.range_(f.node_)) n.remove()
  for (let c = f.child_; c; c = c.sibling_) unmount(c, f.tag_ === T.Portal ? f.node_ : own ? null : host)
  // What is in the head goes even when an element around it is removed with all that is in it.
  if (own && (host || f.node_._h)) {
    f.node_.remove()
    f.node_._o = 0 // no longer in a portal
  }
}

/**
 * Hides or shows the elements and texts of `f`. What they have in the head is taken out of it and
 * put back, however deep it is in them; `inner`: this is inside of an element that is hidden itself.
 */
const toggle = (f: Fiber, hide: boolean, inner?: any) => {
  for (let c = f.child_; c; c = c.sibling_) {
    const n = c.node_
    if (c.tag_ === T.Host) {
      if (n._h) hide ? n.remove() : toHead(n)
      else {
        if (!inner) n.style.setProperty('display', hide ? 'none' : ((c.props_.style && c.props_.style.display) ?? ''), hide ? 'important' : '')
        toggle(c, hide, 1)
      }
    } else if (c.tag_ === T.Text || dehydrated(c)) {
      if (inner) continue
      if (c.tag_ === T.Text) n.data = hide ? '' : c.props_
      else {
        // There is no hiding what was never rendered here: it goes, and the client renders it.
        for (const n of H!.range_(c.node_)) n.remove()
        c.node_ = null
        if (c.alt_) c.alt_.node_ = null
        scheduleUpdate(c, L.Retry)
      }
    } else if (!(c.tag_ === T.Off && c.state_)) toggle(c, hide, c.tag_ !== T.Portal && inner)
  }
}

/** Whether `f` is in content that is hidden, up to the element that it is in. */
const hidden = (f: Fiber | null) => {
  for (; f && f.tag_ > 1; f = f.parent_) if (f.tag_ === T.Off && f.state_) return true
  return false
}

/**
 * Hidden content is disconnected as if it were unmounted: layout effects are cleaned up and refs
 * detached (`t`: `E.Layout`). State stays, and so do passive effects, unless it is an <Activity>
 * that hides it (`E.Passive`). `layout` and `passive` reconnect it when it is shown again.
 * Content in there that was hidden before is disconnected already; behind a Suspense boundary,
 * its passive effects are not.
 */
const disconnect = (f: Fiber, t: number) => {
  for (let c = f.child_; c; c = c.sibling_)
    if (!(c.tag_ === T.Off && c.state_ && (t & E.Layout || c.type_))) {
      runDestroy(c, t)
      if (t & E.Layout) {
        if (hasRef(c)) detachRef(c)
        // A singleton that is hidden is given up: see `layout`.
        if (c.tag_ === T.Single) single(c.node_, c.props_)
        S.fc?.(c, 0)
      }
      disconnect(c, t)
    }
}

function mutate(f: Fiber) {
  if (f.del_) {
    const host = hostAt(f)
    dying = []
    for (const d of f.del_) {
      unmount((gone = d), host)
      d.parent_ = null
      if (d.alt_) d.alt_.parent_ = null
    }
    gone = null
    if (dying.length) passiveDestroys.set(f, dying)
  }
  const flags = f.flags_
  const cur = f.alt_
  // From an inner HTML to children: the HTML goes before the children are put in.
  if (flags & F.Update && cur && cur.props_.dangerouslySetInnerHTML && !f.props_.dangerouslySetInnerHTML) f.node_.textContent = ''
  // A Fragment detaches its ref before what is in it does, and attaches it before, as in React.
  if (f.type_ === Fragment && f.node_) {
    if (flags & F.Ref && cur) detachRef(cur)
    f.node_._fragmentFiber = f
  }
  if (f.sub_ & F.Mutation) for (let c = f.child_; c; c = c.sibling_) mutate(c)
  if (flags & F.Placement) {
    const h = hostFiber(f.parent_!)
    insert(f, hostAt(h), hostSibling(f), h.tag_ === T.Portal && hostAt(h.parent_!))
    S.fc?.(f, 2)
    f.flags_ &= ~F.Placement
  }
  if (flags & F.Ref && cur) detachRef(cur)
  if (flags & F.Hydrate) H!.listen_(f.node_, f.props_)
  if (flags & F.Update) {
    if (f.tag_ === T.Text) f.node_.data = f.props_
    else updateProps(f.node_, cur!.props_, f.props_)
  }
  if (flags & F.Layout) {
    runDestroy(f, E.Insertion | E.Has)
    runCreate(f, E.Insertion | E.Has)
    runDestroy(f, E.Layout | E.Has)
  }
  if (flags & F.Visibility) {
    // Content that is shown inside of hidden content stays hidden.
    toggle(f, hidden(f))
    if (f.state_) disconnect(f, E.Layout)
  }
}

/** `all`: this is content that was hidden and is shown again, so every effect and ref is due. */
function layout(f: Fiber, all?: any) {
  if (f.tag_ === T.Off) {
    if (f.state_) return
    all ||= f.flags_ & F.Visibility
  }
  const ref = f.flags_ & F.Ref || (all && hasRef(f) && f.props_.ref)
  // A singleton that is mounted or shown again takes the element, before what is in it has its effects.
  if (f.tag_ === T.Single && (all || f.flags_ & F.Layout)) single(f.node_, f.props_, 1)
  if (ref && f.type_ === Fragment) attachRef(f)
  if (all || f.sub_ & (F.Layout | F.Ref | F.Visibility)) for (let c = f.child_; c; c = c.sibling_) layout(c, all)
  if (all || f.flags_ & F.Layout) runCreate(f, all ? E.Layout : E.Layout | E.Has)
  if (all) S.fc?.(f, 1)
  if (ref && f.type_ !== Fragment) {
    if (!f.alt_ && f.props_.autoFocus && !(f.flags_ & F.Hydrate)) f.node_.focus()
    attachRef(f)
  }
}

/** Before anything changes in the DOM: what `useSnapshotEffect` registered. */
const snapshot = (f: Fiber) => {
  if (f.tag_ === T.Off && f.state_) return
  if (f.sub_ & F.Layout) for (let c = f.child_; c; c = c.sibling_) snapshot(c)
  if (f.flags_ & F.Layout) runCreate(f, E.Snapshot | E.Has)
}

// Development: StrictMode. What is mounted in one loses its effects and its refs and gets them
// again, as if it were unmounted and mounted with the state that it has, which is what happens to
// content that is hidden and shown again. A component whose effects do not clean up after
// themselves shows it right away.

const isStrict = (f: Fiber | null) => {
  for (; f; f = f.parent_) if (f.type_ === StrictMode) return true
}
const strictOff = (f: Fiber, t: number) => {
  if (f.tag_ === T.Off && f.state_) return
  runDestroy(f, t)
  if (t & E.Layout && hasRef(f)) detachRef(f)
  for (let c = f.child_; c; c = c.sibling_) strictOff(c, t)
}
const strictOn = (f: Fiber, t: number) => {
  if (f.tag_ === T.Off && f.state_) return
  for (let c = f.child_; c; c = c.sibling_) strictOn(c, t)
  runCreate(f, t)
  if (t & E.Layout && hasRef(f) && f.props_.ref) attachRef(f)
}
/** After the effects of a commit: each subtree that it mounted (`F.Strict`) or revealed, in turn. */
const strictEffects = (f: Fiber, strict?: boolean) => {
  if (f.sub_ & (F.Strict | F.Visibility))
    for (let c = f.child_; c; c = c.sibling_) {
      const s = strict || c.type_ === StrictMode
      if (c.tag_ === T.Off && c.state_) continue
      if (c.flags_ & F.Strict || (s && c.tag_ === T.Off && c.flags_ & F.Visibility)) {
        strictOff(c, E.Layout)
        strictOff(c, E.Passive)
        strictOn(c, E.Layout)
        strictOn(c, E.Passive)
      } else strictEffects(c, s)
    }
}

/** `all`: this is content of an <Activity> that was hidden and is shown again, so every effect is due. */
const passive = (f: Fiber, destroy: boolean, all?: any, gone?: Map<Fiber, { d: any }[]>, path?: Set<Fiber>) => {
  const l = gone && gone.get(f)
  if (l) {
    gone!.delete(f)
    destroyAll(l)
  }
  if (f.tag_ === T.Off && f.type_) {
    if (f.state_) {
      // In a hidden <Activity>, no effect runs.
      if (destroy && f.flags_ & F.Visibility) disconnect(f, E.Passive)
      return
    }
    all ||= !destroy && f.flags_ & F.Visibility
  }
  if (all || f.sub_ & F.Passive || (path && path.has(f))) for (let c = f.child_; c; c = c.sibling_) passive(c, destroy, all, gone, path)
  if (all || f.flags_ & F.Passive) (destroy ? runDestroy : runCreate)(f, all ? E.Passive : E.Passive | E.Has)
}

const destroyAll = (l: { d: any }[]) => {
  for (const i of l) destroy(i)
}

function flushPassive() {
  const f = passiveRoot
  if (!f) return
  passiveRoot = null
  const prev = working
  working = true
  const gone = passiveDestroys
  passiveDestroys = new Map()
  const path = new Set<Fiber>()
  for (let p of gone.keys()) for (; p && !path.has(p); p = p.parent_!) path.add(p)
  passive(f, true, 0, gone, path)
  // Those that the walk did not reach (in a hidden <Activity>).
  gone.forEach(destroyAll)
  passive(f, false)
  if (DEV && process.env.NODE_ENV !== 'production') strictEffects(f)
  working = prev
}

function commitRoot(root: Root, finished: Fiber, lanes: number) {
  flushPassive()
  root.pending_ = finished.lanes_ | finished.cl_
  root.suspended_ &= root.pending_
  root.pinged_ &= root.pending_
  const h = H
  const commit = () => {
    const prev = H
    H = h
    held = null
    working = true
    if (!hit) nested = 0
    hit = false
    committing = root
    // As React: a commit after one that left the root empty (or the first, when not hydrating)
    // first clears the container.
    if (!root.cur_.child_ && (!root.h || root.d)) clear(root.c)
    root.d = 1
    // As in React, the focused element and the text that is selected in it are kept: moving the
    // element (reordering a list, say) takes the focus from it.
    const doc = root.c.ownerDocument || root.c
    const a = doc.activeElement
    const s = a && a.selectionStart
    const e = a && a.selectionEnd
    snapshot(finished)
    mutate(finished)
    if (a && a !== doc.activeElement && a.isConnected) {
      if (s != null) a.setSelectionRange(s, e)
      a.focus({ preventScroll: true })
    }
    // The forms whose transition this is are reset, now that their elements have what it renders.
    for (const x of resets.splice(0)) x.s && x.l & lanes ? x.f.reset() : resets.push(x)
    if (H) H.commit_()
    root.cur_ = finished
    layout(finished)
    if (DEV && process.env.NODE_ENV !== 'production') checkTransitionNames(finished, F.VT, T.Off)
    const effects = (finished.flags_ | finished.sub_) & F.Passive || passiveDestroys.size
    // With passive effects to run, StrictMode waits for them.
    if (DEV && process.env.NODE_ENV !== 'production' && !effects) strictEffects(finished)
    working = false
    H = prev
    if (effects) {
      passiveRoot = finished
      // Effects of a discrete event are flushed before the browser paints; others after.
      if (lanes & L.Sync) flushPassive()
    }
    committing = null
  }
  // What is not urgent can be animated by a view transition, which makes the commit when the
  // browser has taken its picture of what is there now.
  if (lanes & L.Urgent || !S.vt) commit()
  else
    held = S.vt(root.c, finished, () => {
      commit()
      if (roots.size || passiveRoot) requestMacro()
    })
}

// ---------------------------------------------------------------------------------------------
// Hooks
// ---------------------------------------------------------------------------------------------

/**
 * The fiber of the component that riakuto is rendering, if any: riakuto/compat/renderers tells from it whether a hook
 * is called by a component of riakuto or by one that another renderer renders, and compat/its-fine.ts reads it.
 */
export let rendering: Fiber | null = null
let src: Hook | null = null
let last: Hook | null = null
let tail: Hook | null = null
let rerender = false
/** The rendering component is called again: its hooks continue from those of the call before. */
let again = false
/**
 * Development: the rendering component is in a StrictMode, where what has to be pure is called
 * twice (the component, initializers, reducers and updaters), so that one that is not shows.
 */
export let strict: boolean | undefined = false
/** Whether anything the rendering component reads (state, context, promise) changed. */
let changed = false
let ids = 0
/** How many times the rendering component has called `useId`. */
let idn = 0
/** Rendering on the server. */
let srv = false
/**
 * On the server, the thenables that `use` has read in the render of a component, in order. A component that suspended
 * is rendered again with the ones of its last try, as in React: a promise that it makes in its render (and so is new
 * each time) is read as the one of the last try, which has settled.
 */
let thens: any[] = []
let ti = 0
/** The thenables of the component rendered last, for its next try. */
export const thenables = () => thens

/** `act` is rendering: see `Resource`. */
let acting = 0

/**
 * Renders a resource (see dom.ts): the document gets it here, in the render, and keeps it. While
 * a stylesheet is still loading, content is not shown without its styles, as in React. In an
 * urgent render, a Suspense boundary around it shows its fallback, as for a promise. Otherwise
 * the render is not committed: it goes on, so that the other stylesheets load at the same time.
 * Not in `act`: a test has no stylesheets that load.
 */
const Resource = (props: any): null => {
  const n = acquire(rendering!.type_, props, wipRoot!.c)
  if (n._w && !acting) {
    let b = rootLanes & L.Urgent ? rendering : null
    while (b && b.tag_ !== T.Susp) b = b.parent_
    if (b) throw n._w
    delayed = true
    attachPing(n._w, wipRoot!, null)
  }
  return null
}

/** `once`: the component is not called twice in a StrictMode. */
const renderWithHooks = (f: Fiber, fn: any, props: any, once?: boolean) => {
  let kids
  let n = 0
  let twice: any
  if (DEV && process.env.NODE_ENV !== 'production') twice = (strict = isStrict(f)) && !once
  changed = false
  do {
    if (n++ > 25) throw Error('Too many re-renders')
    src = (again = n > 1) ? f.state_ : f.alt_ ? f.alt_.state_ : null
    tail = null
    rerender = false
    rendering = f
    idn = ti = 0
    f.state_ = f.fx_ = f.deps_ = f.cv_ = null
    f.flags_ &= ~(F.Layout | F.Passive)
    if (DEV && process.env.NODE_ENV !== 'production') hooksBegin(f, src)
    kids = fn(props)
    if (DEV && process.env.NODE_ENV !== 'production') {
      hooksEnd(src)
      // In a StrictMode, the call that an update in the render does not ask for anyway.
      if (twice && !rerender) {
        twice = false
        rerender = true
      }
    }
  } while (rerender)
  rendering = null
  return kids
}

const nextHook = (): Hook => {
  const s = (last = src)
  const h: Hook = s ? { s: s.s, b: s.b, bq: s.bq, q: s.q, n: null } : { s: undefined, b: undefined, bq: [], q: null, n: null }
  if (s) src = s.n
  tail = tail ? (tail.n = h) : (rendering!.state_ = h)
  if (DEV && process.env.NODE_ENV !== 'production') hookMade(h, s)
  return h
}

function dispatch(f: Fiber, q: Queue, action: any, lane?: number, revert?: number) {
  const u: Update = { l: lane || requestLane(), a: action, r: revert || 0 }
  if (rendering && (f === rendering || f.alt_ === rendering)) {
    // Update during the component's own render: re-run it right away.
    u.l = 0
    q.p.push(u)
    rerender = true
    return
  }
  if (DEV && process.env.NODE_ENV !== 'production' && rendering) updateInRender(f, rendering)
  if (!revert && !wipRoot && !f.lanes_ && !(f.alt_ && f.alt_.lanes_) && !q.p.length)
    try {
      if (is(q.r(q.s, action), q.s)) return // same state: nothing to do
    } catch {}
  if (DEV && process.env.NODE_ENV !== 'production' && !rendering && !inAct()) updateNotInAct(f)
  scheduleUpdate(f, u.l, q, u)
}

function processQueue(h: Hook, reducer: any) {
  const q = h.q!
  const f = rendering!
  q.r = reducer
  if (q.p.length) {
    // Keep pending updates on the committed hook too, so a discarded render does not lose them.
    last!.bq = h.bq = h.bq.concat(q.p)
    q.p = []
  }
  if (h.bq.length) {
    let st = h.b
    let base: any
    let act = false
    const rest: Update[] = []
    for (const u of h.bq) {
      if ((subLanes & u.l) !== u.l) {
        // Not part of this render: skip, and replay everything after it later.
        if (!rest.length) base = st
        rest.push(u)
        f.lanes_ |= u.l
        continue
      }
      if (u.r) {
        // Optimistic update: dropped once its transition renders, kept on top until then.
        if ((subLanes & u.r) === u.r) {
          act = act || u.r === actionLane
          continue
        }
        if (!rest.length) base = st
        rest.push({ l: 0, a: u.a, r: u.r })
        f.lanes_ |= u.r
      } else {
        if (rest.length) rest.push({ l: 0, a: u.a, r: 0 })
        act = act || (u.l !== 0 && u.l === actionLane)
      }
      if (strict && process.env.NODE_ENV !== 'production') reducer(st, u.a)
      st = reducer(st, u.a)
    }
    // State written by a still-running async action cannot be shown yet.
    if (act && actionThenable) throw actionThenable
    if (!is(st, h.s)) changed = true
    h.s = st
    h.b = rest.length ? base : st
    h.bq = rest
  }
  q.s = h.s
}

const basicReducer = (s: any, a: any) => (typeof a === 'function' ? a(s) : a)
const lazyInit = (x: any) => (typeof x === 'function' ? x() : x)

export function useReducer<S, A extends AnyActionArg>(reducer: (prevState: S, ...args: A) => S, initialState: S): [S, ActionDispatch<A>]
export function useReducer<S, I, A extends AnyActionArg>(
  reducer: (prevState: S, ...args: A) => S,
  initialArg: I,
  init: (i: I) => S,
): [S, ActionDispatch<A>]
export function useReducer(reducer: any, arg?: any, init?: any): [any, any] {
  if (DEV && process.env.NODE_ENV !== 'production') hookCalled('useReducer')
  const h = nextHook()
  if (!last) {
    h.s = h.b = init ? init(arg) : arg
    if (strict && process.env.NODE_ENV !== 'production' && init) init(arg)
    const f = rendering!
    const q: Queue = (h.q = { p: [], r: reducer, s: h.s, d: null })
    q.d = (a: any) => dispatch(f, q, a)
  } else processQueue(h, reducer)
  return [h.s, h.q!.d]
}

export function useState<S>(initialState: S | (() => S)): [S, Dispatch<SetStateAction<S>>]
export function useState<S = undefined>(): [S | undefined, Dispatch<SetStateAction<S | undefined>>]
export function useState(initial?: any): any {
  if (DEV && process.env.NODE_ENV !== 'production') hookCalled('useState')
  return useReducer(basicReducer, initial, lazyInit)
}

export function useOptimistic<S>(passthrough: S): [S, (action: S | ((pendingState: S) => S)) => void]
export function useOptimistic<S, A>(passthrough: S, reducer: (state: S, action: A) => S): [S, (action: A) => void]
export function useOptimistic(passthrough: any, reducer?: any): [any, any] {
  if (DEV && process.env.NODE_ENV !== 'production') hookCalled('useOptimistic')
  const h = nextHook()
  if (!last) {
    h.s = h.b = passthrough
    const f = rendering!
    const q: Queue = (h.q = { p: [], r: basicReducer, s: passthrough, d: null })
    q.d = (a: any) => dispatch(f, q, a, L.Sync, transition ? tLane() : L.Sync)
  } else {
    const prev = h.s
    h.s = h.b = passthrough
    processQueue(h, reducer || basicReducer)
    if (!is(prev, h.s)) changed = true
  }
  return [h.s, h.q!.d]
}

const depsChanged = (a: DependencyList, b: DependencyList | undefined) => !b || a.length !== b.length || a.some((x, i) => !is(x, b[i]))

const addEffect = (tag: number, flag: number, create: () => any, deps?: DependencyList) => {
  if (DEV && process.env.NODE_ENV !== 'production')
    hookCalled(tag & E.Passive ? 'useEffect' : tag & E.Layout ? 'useLayoutEffect' : tag & E.Insertion ? 'useInsertionEffect' : 'useSnapshotEffect')
  const h = nextHook()
  const prev: Effect | undefined = h.s
  // In a call that follows another, `prev` is the effect of that call, with the same dependencies.
  if (!prev || !deps || depsChanged(deps, prev.d) || (again && prev.t & E.Has)) {
    tag |= E.Has
    rendering!.flags_ |= flag
  }
  ;(rendering!.fx_ ||= []).push((h.s = { t: tag, c: create, i: prev ? prev.i : { d: undefined }, d: deps }))
}
export const useEffect = (effect: EffectCallback, deps?: DependencyList): void => addEffect(E.Passive, F.Passive, effect, deps)
export const useLayoutEffect = (effect: EffectCallback, deps?: DependencyList): void => addEffect(E.Layout, F.Layout, effect, deps)
export const useInsertionEffect = (effect: EffectCallback, deps?: DependencyList): void => addEffect(E.Insertion, F.Layout, effect, deps)
/** Not public: runs in every commit of the component, before the DOM is touched. For `getSnapshotBeforeUpdate` in compat. */
export const useSnapshotEffect = (effect: () => void): void => addEffect(E.Snapshot, F.Layout, effect)

export function useMemo<T>(factory: () => T, deps: DependencyList): T
export function useMemo(fn: () => any, deps?: DependencyList): any {
  if (DEV && process.env.NODE_ENV !== 'production') hookCalled('useMemo')
  const h = nextHook()
  const p = h.s
  if (p && deps && !depsChanged(deps, p[1])) return p[0]
  const v = fn()
  if (strict && process.env.NODE_ENV !== 'production') fn()
  h.s = [v, deps]
  return v
}
export const useCallback = <T extends Function>(callback: T, deps: DependencyList): T => {
  if (DEV && process.env.NODE_ENV !== 'production') hookCalled('useCallback')
  return useMemo(() => callback, deps)
}

export function useRef<T>(initialValue: T): RefObject<T>
export function useRef<T>(initialValue: T | null): RefObject<T | null>
export function useRef<T = undefined>(initialValue?: T): RefObject<T | undefined>
export function useRef(initial?: any): any {
  if (DEV && process.env.NODE_ENV !== 'production') hookCalled('useRef')
  const h = nextHook()
  return last ? h.s : (h.s = { current: initial })
}

// As in React, a context only counts as a change when its value differs from the one that the
// last committed render read, so that a component whose state ends up the same still bails out.
const readContext = (ctx: any) => {
  const f = rendering!
  const p = f.alt_
  const v = lookup(f, ctx)
  const i = (f.deps_ ||= []).push(ctx) - 1
  ;(f.cv_ ||= [])[i] = v
  if (!p || !p.cv_ || p.deps_![i] !== ctx || !is(p.cv_[i], v)) changed = true
  return v
}
export const useContext: <T>(context: Context<T>) => T = readContext

export function use<T>(usable: Usable<T>): T
export function use(usable: BrowserUsable): void
export function use(usable: any): any {
  if (usable.$$typeof === CONTEXT) return readContext(usable)
  // `browser()`: the server leaves the boundary to the client, which renders it.
  if (usable.$$typeof === RECOVERABLE) {
    if (srv) throw S.rc!(usable)
    return
  }
  changed = true
  return readThenable(srv ? (thens[ti++] ||= usable) : usable)
}

/**
 * What is rendered on the server, and what is hydrated from that, gets an id that says where the
 * component is in the tree, which is the same on both sides whatever is rendered first. It is the
 * index of each fiber on the way down from the root: a number in base 32 between two `x` when it
 * is not 0, with the number of zeros in a row written in between. Anything else gets a number.
 */
export function useId(): string {
  if (DEV && process.env.NODE_ENV !== 'production') hookCalled('useId')
  const h = nextHook()
  const n = idn++
  if (!h.s) {
    let f = rendering!
    let id: any
    if (srv) id = f.node_ + (f.index_ || '')
    else if (H && H.on_) id = H.id_(f)
    h.s = '_' + (id != null ? id + (n ? 'y' + n.toString(32) : '') : (wipRoot!.o.identifierPrefix || '') + 'r_' + (ids++).toString(32)) + '_'
  }
  return h.s
}

export function useImperativeHandle<T, R extends T>(ref: Ref<T> | undefined, init: () => R, deps?: DependencyList): void
export function useImperativeHandle(ref: any, create: () => any, deps?: DependencyList) {
  if (DEV && process.env.NODE_ENV !== 'production') hookCalled('useImperativeHandle')
  useLayoutEffect(
    () => {
      if (typeof ref === 'function') {
        const c = ref(create())
        return typeof c === 'function' ? c : () => ref(null)
      }
      if (ref) {
        ref.current = create()
        return () => (ref.current = null)
      }
    },
    deps && deps.concat(ref),
  )
}

export const useDebugValue = <T>(_value: T, _format?: (value: T) => any): void => {}

/**
 * Not in the `riakuto` entry point: what code compiled by React Compiler memoizes into, exported as
 * `c` by `riakuto/compiler-runtime`. Each call gets an array of `size` slots, which hold React's
 * sentinel until the compiled code writes them. A render writes into a copy of the committed array,
 * as in React, so that what a render that is thrown away wrote is not found by the next one. The
 * passes of one render (a re-render after an update in the render, the second call of a StrictMode)
 * share their copy.
 */
export function useMemoCache(size: number): any[] {
  if (DEV && process.env.NODE_ENV !== 'production') hookCalled('useMemoCache')
  const h = nextHook()
  let cache: any[] = h.s
  if (!last) cache = h.s = Array(size).fill(Symbol.for('react.memo_cache_sentinel'))
  else {
    if (!again) cache = h.s = cache.slice()
    if (DEV && process.env.NODE_ENV !== 'production' && cache.length !== size) memoCacheSize(cache.length, size)
  }
  return cache
}

export function useEffectEvent<T extends Function>(callback: T): T
export function useEffectEvent(fn: any): any {
  if (DEV && process.env.NODE_ENV !== 'production') hookCalled('useEffectEvent', 3)
  const ref = useRef(fn)
  useInsertionEffect(() => {
    ref.current = fn
  })
  return useCallback((...args: any[]) => ref.current(...args), [])
}

export function useDeferredValue<T>(value: T, initialValue?: T): T {
  if (DEV && process.env.NODE_ENV !== 'production') hookCalled('useDeferredValue')
  const h = nextHook()
  const f = rendering!
  let fresh = !last || (again && !f.alt_)
  if (!fresh) {
    if (is(value, h.s)) return value
    // As in React, content that is hidden on screen and shown now takes the value as it would on its first render.
    for (let x = f.alt_; x && !fresh; x = x.parent_) fresh = x.tag_ === T.Off && !!x.state_
  }
  if (fresh) {
    if (initialValue !== undefined && !(rootLanes & L.Deferred)) {
      f.lanes_ |= L.Deferred
      return (h.s = initialValue)
    }
    return (h.s = value)
  }
  if (rootLanes & L.Urgent) {
    // Urgent render: keep showing the old value and catch up in the background.
    f.lanes_ |= L.Deferred
    return h.s
  }
  changed = true
  return (h.s = value)
}

const inc = (x: number) => x + 1
export function useSyncExternalStore<Snapshot>(
  subscribe: (onStoreChange: () => void) => () => void,
  getSnapshot: () => Snapshot,
  getServerSnapshot?: () => Snapshot,
): Snapshot {
  if (DEV && process.env.NODE_ENV !== 'production') hookCalled('useSyncExternalStore', 4)
  // `force` only makes the component render. As in React, the store counts as changed when the
  // snapshot differs from the one of the last commit (`v`): a store that changes and changes back
  // before the render leaves the children as they are.
  const c = changed
  const [, force] = useReducer(inc, 0)
  const ref = useRef<any>(null)
  // What is hydrated is first rendered with what the server rendered (`s`, until it is committed).
  const inst = (ref.current ||= { v: 0, g: getSnapshot, s: H && H.on_ })
  // As in React, the server cannot render a store that does not say what it has there. Thrown in
  // a Suspense boundary, that leaves the content to the client.
  if (srv && !getServerSnapshot) throw Error('Missing getServerSnapshot' + (DEV && process.env.NODE_ENV !== 'production' ? ', which is required for server-rendered content. Will revert to client rendering.' : ''))
  const value = (srv || inst.s) && getServerSnapshot ? getServerSnapshot() : getSnapshot()
  changed = c || !is(value, inst.v)
  // External stores cannot be rendered concurrently, so a change always re-renders synchronously.
  const check = () => {
    if (!is(inst.v, inst.g())) {
      withSync(force)
    }
  }
  useLayoutEffect(() => {
    inst.v = value
    inst.g = getSnapshot
    inst.s = 0
    check() // the store may have changed between render and commit
  }, [subscribe, value, getSnapshot])
  useEffect(() => {
    check()
    return subscribe(check)
  }, [subscribe])
  return value
}

// ---------------------------------------------------------------------------------------------
// Transitions and actions
// ---------------------------------------------------------------------------------------------

export function startTransition(scope: TransitionFunction): void
export function startTransition(fn: () => any) {
  const prev = transition
  transition = true
  // The event that this is called in, for a form whose `onSubmit` does so (see `submit`).
  tEvent = (globalThis as any).event
  try {
    const r = fn()
    if (r && typeof r.then === 'function') {
      if (!actionCount++) {
        actionLane = tLane()
        actionThenable = new Promise((resolve) => (actionDone = resolve))
      }
      const done = () => {
        if (!--actionCount) {
          actionLane = 0
          actionThenable = null
          actionDone()
          settle()
        }
      }
      r.then(done, (e: any) => {
        done()
        report(e)
      })
    } else if (!prev && !actionCount) settle()
  } finally {
    transition = prev
  }
}

/**
 * The forms that `requestFormReset` was called for: `f` the form, `l` the lane of its transition,
 * `s` whether that transition is over. Each is reset in the commit of that lane once it is (see
 * `commitRoot`), which renders the form in it, so that there is one.
 */
let resets: { f: any; l: number; s?: any }[] = []
const settle = () => {
  for (const x of resets) if (!x.s) scheduleUpdate((x.s = x.f._f), x.l)
}

/** Resets a form when the transition that this is called in is committed, as React does; outside of one, at once. */
export const requestFormReset = (form: HTMLFormElement) => {
  if (!(form as any)._f) throw Error('Invalid form element. requestFormReset must be passed a form that was rendered by React.')
  transition ? resets.push({ f: form, l: tLane() }) : form.reset()
}

/**
 * What a `<form>` runs for a submit, after its own `onSubmit` (the DOM host has every form do so):
 * the action that is a function, of the button that submits it or else its own. It is an action as
 * `startTransition` takes one. Where `useFormStatus` is used, form.ts is told about it (`S.fs`).
 */
const submit = (e: any) => {
  const form = e.currentTarget
  let by = e.submitter
  let action = form._p.action
  // As in React, a `formAction` of the button that is a function or an address (also one written in HTML) is
  // what the form does: the browser goes there for an address. Then the button is not in the data.
  const a = by && (by._p ? by._p.formAction : by.getAttribute('formAction'))
  if (a != null && a !== !!a && typeof a !== 'symbol') (action = a), (by = null)
  if (e.defaultPrevented) {
    // As in React, an `onSubmit` that prevents the submit and starts a transition makes the form
    // pending for `useFormStatus` while that transition runs (form.ts).
    if (tEvent === e) S.fp?.(form, by, action, actionThenable)
    return
  }
  if (typeof action !== 'function') return
  e.preventDefault()
  const data = new FormData(form, by)
  startTransition(async () => {
    // The form is reset when the action is over, with what its transition renders (see `requestFormReset`).
    resets.push({ f: form, l: tLane() })
    // What it throws goes to the nearest error boundary, as in React.
    try {
      const r = action(data)
      if (S.fs) S.fs(form, data, action, r)
      await r
    } catch (x) {
      commitError(form._f, x)
    }
  })
}

/** For `useFormStatus`: the DOM node of the closest `<form>` above the component that is rendered. */
export const formOf = () => {
  for (let p = rendering!.parent_; p; p = p.parent_) if (p.type_ === 'form') return p.node_
}

export function useTransition(): [boolean, TransitionStartFunction] {
  if (DEV && process.env.NODE_ENV !== 'production') hookCalled('useTransition', 3)
  // isPending is an optimistic update: true right away, reverted when the transition commits.
  const [pending, setPending] = useOptimistic(false)
  const [, setError] = useState<void>()
  const start = useCallback((fn: () => any) => {
    // Errors of the action surface in the nearest error boundary.
    const fail = (e: any) =>
      setError(() => {
        throw e
      })
    startTransition(() => {
      setPending(true)
      try {
        const r = fn()
        if (r && typeof r.then === 'function') return r.then(undefined, fail)
      } catch (e) {
        fail(e)
      }
    })
  }, [])
  return [pending, start]
}

export function useActionState<State>(
  action: (state: Awaited<State>) => State | Promise<State>,
  initialState: Awaited<State>,
  permalink?: string,
): [state: Awaited<State>, dispatch: () => void, isPending: boolean]
export function useActionState<State, Payload>(
  action: (state: Awaited<State>, payload: Payload) => State | Promise<State>,
  initialState: Awaited<State>,
  permalink?: string,
): [state: Awaited<State>, dispatch: (payload: Payload) => void, isPending: boolean]
export function useActionState(action: any, initial: any, permalink?: string): any {
  if (DEV && process.env.NODE_ENV !== 'production') hookCalled('useActionState', 6)
  // On the server: see server.ts.
  if (srv) return S.as!(action, initial, permalink, rendering, nextHook())
  type S = any
  type P = any
  const [state, setState] = useState<S>(() => (H && H.on_ ? H.form_(initial) : initial))
  const [pending, start] = useTransition()
  const ref = useRef<any>(null)
  const inst = (ref.current ||= { a: action, q: Promise.resolve(state) })
  inst.a = action
  const run = useCallback((payload: P) => {
    // As in React, a call outside of a transition is not one: isPending stays as it is, and the
    // new state is an update like any other.
    const t = transition
    // The action of the render that the call is made after, even when it runs later, as in React.
    const a = inst.a
    // Calls are queued: each one receives the state produced by the previous one.
    const go = () =>
      (inst.q = inst.q.then(async (prev: S) => {
        const r = a(prev, payload)
        if (DEV && process.env.NODE_ENV !== 'production' && !t && r && typeof r.then === 'function')
          warn(
            'An async function with useActionState was called outside of a transition. This is likely not what you intended (for example, isPending will not update correctly). ' +
              'Either call the returned function inside startTransition, or pass it to an `action` or `formAction` prop.',
          )
        const next = await r
        t ? startTransition(() => setState(() => next)) : setState(() => next)
        return next
      }))
    if (t) start(go)
    else
      go().then(undefined, (e: any) =>
        setState(() => {
          throw e
        }),
      )
  }, [])
  return [state, run, pending]
}

// ---------------------------------------------------------------------------------------------
// Roots
// ---------------------------------------------------------------------------------------------

/** Not public: `createRoot`, or with `h`, a root that hydrates what is in the container. */
export const makeRoot = (container: any, o: RootOptions = {}, h?: Hydration): PublicRoot => {
  // Only client roots need to schedule work. Keep the renderer out of server bundles.
  S.fl = micro
  S.fa = submit
  const cur = mk(T.Root, null, null)
  const root: Root = { c: container, cur_: cur, el_: null, pending_: 0, suspended_: 0, pinged_: 0, h, o }
  cur.node_ = root
  return {
    render(element: ReactNode) {
      root.el_ = element
      if (DEV && process.env.NODE_ENV !== 'production' && !inAct()) updateNotInAct(null)
      scheduleUpdate(root.cur_, requestLane())
    },
    unmount() {
      root.el_ = null
      if (DEV && process.env.NODE_ENV !== 'production' && !inAct()) updateNotInAct(null)
      scheduleUpdate(root.cur_, L.Sync)
      flush(true)
    },
  }
}

export const createRoot = (container: Container, options?: RootOptions): PublicRoot => makeRoot(container, options)

export function flushSync<R>(fn: () => R): R
export function flushSync(): void
export function flushSync(fn?: () => any): any {
  try {
    return withSync(fn)
  } finally {
    flush(true)
  }
}

/** Synchronous priority without a flush, for store checks and class boundaries during commit. */
export function withSync(fn?: () => any): any {
  const prev = S.ev
  const t = transition
  S.ev = L.Sync
  transition = false
  try {
    return fn && fn()
  } finally {
    S.ev = prev
    transition = t
  }
}

/**
 * Test helper: runs `fn`, then renders everything that is scheduled and runs the effects, before it
 * returns. When `fn` is async, or when the result is awaited, it also waits until rendering that
 * was started later (by a promise of `fn`) has settled, but not for a timer that `fn` set, as React's. In
 * development, as React's, it throws what nothing caught while it ran (see `tell`), and an update outside of it warns in a test (`updateNotInAct` in dev.ts); with
 * riakuto/compat/renderers, it does for another renderer what React's does: see `actWithQueue`.
 */
export function act<R>(fn: () => R | Promise<R>): Promise<R>
export function act(): Promise<void>
export function act(fn?: () => any): any {
  if (DEV && process.env.NODE_ENV !== 'production' && S.i && !plainAct) return actWithQueue(S.i, fn)
  let r: any
  acting++
  const settle = async () => {
    try {
      const v = await r
      // A macrotask as React's `act` waits for one, so a timer that `fn` set runs after it, as on React.
      do
        await new Promise<void>((resolve) => {
          if (setImmediateNative) setImmediateNative(resolve)
          else {
            const c = new MessageChannel()
            c.port1.onmessage = resolve as any
            c.port2.postMessage(0)
          }
        })
      // Not for a commit that the browser has yet to make: see `held`.
      while ((roots.size && !held) || passiveRoot || macroQueued || microQueued)
      return v
    } finally {
      acting--
      // Development: what nothing caught is thrown, as React's `act` throws it (see `tell`).
      if (DEV && process.env.NODE_ENV !== 'production' && !acting) actErrors()
    }
  }
  try {
    r = fn && fn()
    if (r && typeof r.then === 'function') return acting++, settle()
    // Render all lanes of all roots and run the passive effects, without yielding.
    deadline = 1 / 0
    while (!working && !held && (roots.size || passiveRoot)) flush(false)
  } finally {
    acting--
  }
  if (DEV && process.env.NODE_ENV !== 'production' && !plainAct) actErrors()
  // As in React, nothing more happens unless the result is awaited.
  return { then: (res: any, rej: any) => (acting++, settle().then(res, rej)) }
}

/** Development: `act` runs as riakuto's alone, inside `actWithQueue`. */
let plainAct = false
const riakutoAct = (fn?: () => any): any => {
  plainAct = true
  try {
    return act(fn!)
  } finally {
    plainAct = false
  }
}

/**
 * Development, with riakuto/compat/renderers: `act` as React's is for another renderer (a react-reconciler that a library
 * brings, as @react-three/fiber does). While it runs, that renderer has an act queue (`actQueue` of React's internals
 * `i`, which are `S.i`), where it puts its work instead of scheduling it, and so it does not warn that an update was not
 * wrapped in `act`. The outermost call runs that work, and riakuto's again, until neither has any left: as far as that
 * can go without waiting, and when the result is awaited, until all of it has settled. What that work threw is thrown.
 */
function actWithQueue(i: any, fn?: () => any): any {
  const prev = i.actQueue
  const q: any[] = (i.actQueue = prev || [])
  const own = !prev
  const end = () => {
    i.actQueue = prev
    actErrors()
  }
  // Until the other renderer's work and riakuto's have settled.
  const settle = async (r: any) => {
    try {
      const v = await r
      i.actQueue = q
      while (own && q.length && !i.thrownErrors.length) {
        runActQueue(i, q)
        await riakutoAct()
      }
      return v
    } finally {
      end()
    }
  }
  let r: any
  try {
    r = riakutoAct(fn)
  } catch (e) {
    i.actQueue = prev
    throw e
  }
  if (r instanceof Promise) return settle(r)
  while (own && q.length && runActQueue(i, q)) riakutoAct()
  end()
  return { then: (res: any, rej: any) => settle(r).then(res, rej) }
}

/**
 * Development: runs the work that another renderer has put in its act queue `q` (see `actWithQueue`), as React's `act`
 * does: each task until it is done, as React's scheduler would. A task that waits on a promise is left in the queue, with
 * what is after it, to be tried again. What a task throws goes to `i.thrownErrors`. Whether it ran all of them.
 */
let runningActQueue = false
function runActQueue(i: any, q: any[]): boolean {
  if (runningActQueue) return false
  runningActQueue = true
  let k = 0
  try {
    for (; k < q.length; k++)
      for (let task = q[k]; ; ) {
        i.didUsePromise = false
        const next = task(false)
        if (!next) break
        if (i.didUsePromise) return (q[k] = task), q.splice(0, k), false
        task = next
      }
    q.length = 0
    return true
  } catch (e) {
    q.splice(0, k + 1)
    i.thrownErrors.push(e)
    return false
  } finally {
    runningActQueue = false
  }
}

/** Development: an `act` scope is open, riakuto's or one that another renderer's work runs in (see `actWithQueue`). */
const inAct = () => acting || (S.i && S.i.actQueue)
/**
 * Development: what nothing caught in `act` (see `tell`), and what another renderer's work threw there. With
 * riakuto/compat/renderers that renderer puts its errors in React's internals, so riakuto's go there too.
 */
const thrown: any[] = []
const actThrown = (): any[] => (S.i ? S.i.thrownErrors : thrown)
/** Development: throws what was put in `actThrown`, as React's `act` does: several as an AggregateError. */
function actErrors() {
  const e = actThrown()
  if (e.length) {
    const x = e.length > 1 && typeof AggregateError === 'function' ? new AggregateError(e.slice()) : e[0]
    e.length = 0
    throw x
  }
}
/** Development: a promise that a render waits for settles outside of `act`, which React warns about in a test. */
const watchedPings = new WeakSet<object>()
const pingOutsideAct = (thenable: any) => {
  if (!watchedPings.has(thenable)) {
    watchedPings.add(thenable)
    const w = () => {
      if (!inAct()) pingNotInAct()
    }
    thenable.then(w, w)
  }
}

// ---------------------------------------------------------------------------------------------
// Server rendering
// ---------------------------------------------------------------------------------------------

// Not public: what `server.ts` needs. The server renderer has no roots, lanes or commits. It calls
// each component once, on a fiber that only holds the hooks of that call and points to the
// providers above it, which is where context is read from. An update to such a fiber goes nowhere,
// since no root is found above it, and its effects never run.

/**
 * Renders an element that is not a host element or a Suspense boundary. Returns its children, and
 * the fiber to pass as `parent` when rendering them. `id` and `zeros` say where the element is in
 * the tree, as `useId` writes it: the id up to the last index that is not 0, and the zeros since.
 */
export function serverRender(type: any, props: any, parent: Fiber | null, id: string, zeros: number, tried?: any[]): [kids: any, parent: Fiber | null, f: Fiber] {
  const f = mk(tagOf(type, props), props, null, type)
  f.parent_ = parent
  // Where it is in the tree, for `useId`.
  f.node_ = id
  f.index_ = zeros
  let kids = props.children
  if (f.tag_ === T.Prov) parent = f
  else if (f.tag_ === T.Cons) kids = kids(lookup(f, type._c))
  else if (f.tag_ === T.Func) {
    // Before a lazy one is loaded, which can suspend: what is tried again is this component's.
    thens = tried || []
    let fn = type
    while (typeof fn !== 'function') fn = fn.$$typeof === MEMO ? fn._r : fn._init(fn._payload)
    if (DEV && process.env.NODE_ENV !== 'production' && !S.w) noClassSupport(fn)
    kids = renderWithHooks(f, S.w ? S.w(fn) : fn, props)
  }
  return [kids, parent, f]
}

/** Runs `fn` with the state of the hooks set aside, so that it can render even in the middle of a render. */
export function serverScope<R>(fn: () => R): R {
  const saved = [rendering, src, last, tail, rerender, changed, rootLanes, subLanes, idn, H, srv, again, strict] as const
  rootLanes = subLanes = 0
  H = undefined
  srv = true
  try {
    return fn()
  } finally {
    ;[rendering, src, last, tail, rerender, changed, rootLanes, subLanes, idn, H, srv, again, strict] = saved
  }
}

export { readThenable }
