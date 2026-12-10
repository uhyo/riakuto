// The reconciler: fibers, lanes, the interruptible work loop, commit, and hooks.
//
// Design notes
// - Double-buffered fiber tree (`alt`), so a render never touches what is on screen and can be
//   thrown away or resumed at any point.
// - Lanes: Sync (DOM events, flushed in a microtask), Default (everything else urgent),
//   16 transition lanes, Retry (Suspense retries) and Deferred (useDeferredValue).
//   Only non-urgent lanes are time-sliced.
// - Context is read by walking up the fiber parents, so there is no stack to unwind.
import { ELEMENT, PORTAL, Fragment, Suspense, StrictMode, Profiler, ErrorBoundary, CONTEXT, CONSUMER, MEMO, LAZY } from './element'
import { S, adopt, createNode, hydrateProps, report, updateProps } from './dom'
import { Form } from './form'
import type {
  ActionDispatch,
  AnyActionArg,
  Container,
  HydrateRootOptions,
  Context,
  DependencyList,
  Dispatch,
  EffectCallback,
  ReactNode,
  Ref,
  RefObject,
  Root as PublicRoot,
  SetStateAction,
  TransitionFunction,
  TransitionStartFunction,
  Usable,
} from './types'

// Root, Host and Portal come first: `tag < 3` means "owns a DOM container".
const enum T { Root, Host, Portal, Text, Func, Frag, Susp, Off, Prov, Cons, Err }
const enum F { Placement = 1, Update = 2, Deletion = 4, Ref = 8, Layout = 16, Passive = 32, Visibility = 64, Capture = 128, Hydrate = 256, Mutation = 351 }
const enum L { Sync = 1, Default = 2, Urgent = 3, T1 = 4, Transitions = 0x3fffc, Retry = 1 << 18, Deferred = 1 << 19 }
const enum E { Has = 1, Insertion = 2, Layout = 4, Passive = 8, Snapshot = 16 }

export interface Fiber {
  tag: number
  type: any
  key: string | null
  props: any
  /** Func: hook list. Susp: truthy while showing the fallback. Off: hidden base lanes. Err: `{error}`. */
  state: any
  /**
   * Host/Text: DOM node. Root: the Root. Portal: container. Err: shared instance.
   * Susp: while it has no child, where the server's markup for it starts (see "Hydration").
   */
  node: any
  parent: Fiber | null
  child: Fiber | null
  sibling: Fiber | null
  index: number
  alt: Fiber | null
  flags: number
  /** Flags of the subtree. */
  sub: number
  lanes: number
  /** Lanes of the subtree. */
  cl: number
  del: Fiber[] | null
  fx: Effect[] | null
  deps: any[] | null
  /** Off: subtree lanes to restore when leaving. */
  pl: number
}
/** `h`: the first render hydrates what is in the container. `p`: starts the ids of `useId` in what is hydrated. */
interface Root { c: any; cur: Fiber; el: any; pending: number; suspended: number; pinged: number; h: any; p: string }
interface Effect { t: number; c: () => any; i: { d: any }; d: DependencyList | undefined }
interface Update { l: number; a: any; r: number }
interface Queue { p: Update[]; r: any; s: any; d: any }
interface Hook { s: any; b: any; bq: Update[]; q: Queue | null; n: Hook | null }

const is = Object.is
const isArray = Array.isArray

const mk = (tag: number, props: any, key: string | null, type?: any): Fiber => ({
  tag, type, key, props, state: null, node: null, parent: null, child: null, sibling: null, index: 0,
  alt: null, flags: 0, sub: 0, lanes: 0, cl: 0, del: null, fx: null, deps: null, pl: 0,
})

/** Returns the work-in-progress twin of a committed fiber, reset to mirror it. */
function clone(cur: Fiber, props: any): Fiber {
  let w = cur.alt
  if (!w) {
    w = mk(cur.tag, props, cur.key, cur.type)
    w.alt = cur
    cur.alt = w
  } else {
    w.props = props
    w.flags = w.sub = 0
    w.del = null
  }
  w.node = cur.node; w.state = cur.state; w.child = cur.child; w.lanes = cur.lanes; w.cl = cur.cl
  w.fx = cur.fx; w.deps = cur.deps; w.index = cur.index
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
let working = false
/** Updates dispatched while a render is in progress; they join the queues once it finishes. */
let interleaved: any[] = []
let passiveRoot: Fiber | null = null
let passiveDestroys: { d: any }[] = []
let microQueued = false
let macroQueued = false
let deadline = 0
let port: any

let transition = false
let nextT: number = L.T1
let eventT = 0
// Async action scope: every transition started while an async action is running shares one lane,
// and that lane cannot commit until all of them have settled.
let actionLane = 0
let actionCount = 0
let actionThenable: Promise<void> | null = null
let actionDone: () => void

const tLane = () => {
  if (actionLane) return actionLane
  if (!eventT) {
    eventT = nextT
    nextT <<= 1
    if (!(nextT & L.Transitions)) nextT = L.T1
    queueMicrotask(() => (eventT = 0)) // transitions of one event share a lane
  }
  return eventT
}
const requestLane = () => (transition ? tLane() : S.ev || L.Default)

const markLanes = (f: Fiber, lane: number) => {
  f.lanes |= lane
  if (f.alt) f.alt.lanes |= lane
  for (let p = f.parent; p; p = p.parent) {
    p.cl |= lane
    if (p.alt) p.alt.cl |= lane
  }
}
const rootOf = (f: Fiber): Root | null => {
  while (f.parent) f = f.parent
  return f.tag === T.Root ? f.node : null // unmounted subtrees are detached from their parent
}

function scheduleUpdate(f: Fiber, lane: number, queue?: Queue, update?: Update) {
  const root = rootOf(f)
  if (!root) return
  if (wipRoot) interleaved.push(f, lane, queue, update)
  else {
    if (queue) queue.p.push(update!)
    markLanes(f, lane)
  }
  root.pending |= lane
  root.suspended = root.pinged = 0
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
const micro = (S.fl = () => {
  if (!microQueued) {
    microQueued = true
    queueMicrotask(() => {
      microQueued = false
      // Between the handlers of a DOM event, rendering waits for the last one, which calls `S.fl`.
      // The macrotask is the safety net for an event that something else stopped on its way.
      if (S.busy()) requestMacro()
      else flush(true)
    })
  }
})
const ensureScheduled = (root: Root) => {
  roots.add(root)
  micro()
}
const tick = () => {
  macroQueued = false
  deadline = performance.now() + 5
  flush(false)
}
const requestMacro = () => {
  if (macroQueued) return
  macroQueued = true
  if (typeof setImmediate === 'function') setImmediate(tick)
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
  const u = root.pending & (~root.suspended | root.pinged)
  // Transitions render one lane at a time, so one that is waiting for data never holds back another.
  const t = u & L.Transitions
  return u & L.Sync || u & L.Default || (t & -t) || u & L.Retry || u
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
      if (passiveRoot) flushPassive() // effects of the previous commit run before the next render
      else if (!renderRoot(root, lanes, sync)) break
    }
  }
  if (roots.size || passiveRoot) requestMacro()
}

function renderRoot(root: Root, lanes: number, sync: boolean): boolean {
  if (wipRoot !== root || rootLanes !== lanes) {
    wipRoot = root
    rootLanes = subLanes = lanes
    delayed = pinged = hy = false
    resume = null
    stale = []
    flushInterleaved()
    wip = clone(root.cur, null)
  }
  const slice = !sync && !(lanes & L.Urgent)
  working = true
  for (;;) {
    try {
      // Hydration does not yield: the HTML parser may be changing the nodes that it is going through.
      while (wip && !(slice && !hy && performance.now() >= deadline)) {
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
    const e = fatal[0]
    fatal = null
    report(e)
    root.el = null
    scheduleUpdate(root.cur, L.Sync)
  } else if (delayed) {
    if (!pinged) {
      root.suspended |= lanes
      root.pinged &= ~lanes
    }
  } else commitRoot(root, root.cur.alt!, lanes)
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
        if (x.tag === T.Susp) scheduleUpdate(x, L.Retry)
        else {
          if (x === wipRoot) pinged = true
          x.pinged |= x.suspended
          ensureScheduled(x)
        }
      })
    }
    thenable.then(wake, wake)
  }
  s.add(root)
  if (boundary) s.add(boundary)
}

function handleThrow(e: any) {
  rendering = null
  const thenable = e && typeof e.then === 'function'
  let b = wip
  for (; b; b = b.parent) {
    if (b.tag === T.Off) subLanes = b.pl
    if (!(b.flags & F.Capture) && b.tag === (thenable ? T.Susp : T.Err)) break
  }
  if (thenable) {
    attachPing(e, wipRoot!, b)
    if (!b) {
      // No boundary: wait for the data without committing anything.
      delayed = true
      wip = null
      return
    }
    // A non-urgent render never hides content that is already visible; it waits instead.
    // The rest of the tree keeps rendering so that sibling data requests start early.
    if (!(rootLanes & L.Urgent) && b.alt && b.alt.child && !b.alt.state) delayed = true
  } else if (!b) {
    fatal = [e]
    wip = null
    return
  } else {
    b.state = { error: e }
    if (b.props.onError) b.props.onError(e)
  }
  // Hydration goes back to where it was when the boundary was begun.
  ;[hy, at, stale.length, resume] = marks.get(b)!
  b.flags = (b.flags & F.Placement) | F.Capture
  b.del = null
  wip = b
}

// ---------------------------------------------------------------------------------------------
// Render phase
// ---------------------------------------------------------------------------------------------

const hostFiber = (f: Fiber) => {
  while (f.tag > 2) f = f.parent!
  return f
}
const hostAt = (f: Fiber): any => ((f = hostFiber(f)).tag ? f.node : f.node.c)

const tagOf = (type: any, props: any): number => {
  const t =
    typeof type === 'string' ? (type === 'form' && !props.$f ? T.Func : T.Host)
    : typeof type === 'function' ? T.Func
    : type === Fragment || type === StrictMode || type === Profiler ? T.Frag
    : type === Suspense ? T.Susp
    : type === ErrorBoundary ? T.Err
    : type && (type.$$typeof === CONTEXT ? T.Prov : type.$$typeof === CONSUMER ? T.Cons : type.$$typeof === MEMO || type.$$typeof === LAZY ? T.Func : 0)
  if (!t) throw Error('Invalid element type: ' + String(type))
  return t
}

const shallowEqual = (a: any, b: any) => {
  for (const k in a) if (!(k in b)) return false
  for (const k in b) if (!is(a[k], b[k])) return false
  return true
}

const readThenable = (t: any) => {
  if (t.status === 'fulfilled') return t.value
  if (t.status === 'rejected') throw t.reason
  if (!t.status) {
    t.status = 'pending'
    t.then(
      (v: any) => { t.status = 'fulfilled'; t.value = v },
      (e: any) => { t.status = 'rejected'; t.reason = e },
    )
  }
  throw t
}

const readLazy = (t: any) => {
  if (t._s === 1) return t._r
  if (t._s === 2) throw t._r
  throw (t._p ||= t._l().then(
    (m: any) => { t._s = 1; t._r = m.default },
    (e: any) => { t._s = 2; t._r = e },
  ))
}

const lookup = (f: Fiber, ctx: any) => {
  for (let p = f.parent; p; p = p.parent) if (p.tag === T.Prov && p.type === ctx) return p.props.value
  return ctx._v
}

/** Marks every consumer of `ctx` below `parent` as needing work, even behind memo bailouts. */
function propagate(parent: Fiber, ctx: any, lanes: number): boolean {
  let found = false
  for (let f = parent.child; f; f = f.sibling) {
    const self = !!f.deps && f.deps.includes(ctx)
    if (self) {
      f.lanes |= lanes
      if (f.alt) f.alt.lanes |= lanes
    }
    const below = !(f.tag === T.Prov && f.type === ctx) && propagate(f, ctx, lanes)
    if (below) {
      f.cl |= lanes
      if (f.alt) f.alt.cl |= lanes
    }
    found = found || self || below
  }
  return found
}

const cloneChildren = (f: Fiber) => {
  let prev: Fiber | null = null
  for (let c = f.child; c; c = c.sibling) {
    const n = clone(c, c.props)
    n.parent = f
    n.sibling = null
    if (prev) prev.sibling = n
    else f.child = n
    prev = n
  }
}

function reconcile(parent: Fiber, kids: any) {
  const cur = parent.alt
  // Children of a brand-new parent are appended when the parent's DOM node is built, and what is
  // hydrated is in its place already.
  const track = (!!cur && !hy) || parent.tag === T.Portal
  let old: Fiber | null = cur ? cur.child : null
  let map: Map<any, Fiber> | undefined
  let first: Fiber | null = null
  let prev: Fiber | null = null
  let last = 0

  if (kids && kids.$$typeof === ELEMENT && kids.type === Fragment && kids.key === null) kids = kids.props.children
  if (!isArray(kids)) kids = [kids]

  const take = (key: any, i: number): Fiber | null | undefined => {
    if (!map) {
      if (!old) return null
      if (old.index === i && old.key === key) {
        const o = old
        old = o.sibling
        return o
      }
      map = new Map()
      for (; old; old = old.sibling) map.set(old.key ?? old.index, old)
    }
    const k = key ?? i
    const o = map.get(k)
    if (o) map.delete(k)
    return o
  }
  const del = (o: Fiber) => {
    ;(parent.del ||= []).push(o)
    parent.flags |= F.Deletion
  }

  for (let i = 0; i < kids.length; i++) {
    let c = kids[i]
    let nf: Fiber | null = null
    let o: Fiber | null | undefined
    if (c && typeof c.then === 'function') c = readThenable(c)
    const t = typeof c
    if ((t === 'string' && c !== '') || t === 'number' || t === 'bigint') {
      o = take(null, i)
      nf = o && o.tag === T.Text ? clone(o, '' + c) : mk(T.Text, '' + c, null)
    } else if (t === 'object' && c) {
      if (c.$$typeof === ELEMENT) {
        const tag = tagOf(c.type, c.props)
        o = take(c.key, i)
        nf = o && o.tag === tag && o.type === c.type ? clone(o, c.props) : mk(tag, c.props, c.key, c.type)
      } else if (c.$$typeof === PORTAL) {
        o = take(c.key, i)
        const props = { children: c.children }
        nf = o && o.tag === T.Portal && o.node === c.containerInfo ? clone(o, props) : mk(T.Portal, props, c.key)
        nf.node = c.containerInfo
      } else {
        if (!c[Symbol.iterator]) throw Error('Objects are not valid as a child')
        o = take(null, i)
        const arr = isArray(c) ? c : Array.from(c)
        nf = o && o.tag === T.Frag && !o.type ? clone(o, arr) : mk(T.Frag, arr, null)
      }
    }
    if (!nf) continue
    if (o && nf.alt === o) {
      if (o.index < last) nf.flags |= F.Placement // moved
      else last = o.index
    } else {
      if (o) del(o)
      if (track) nf.flags |= F.Placement
    }
    nf.index = i
    nf.parent = parent
    nf.sibling = null
    if (prev) prev.sibling = nf
    else first = nf
    prev = nf
  }
  if (map) map.forEach(del)
  else for (; old; old = old.sibling) del(old)
  parent.child = first
}

function beginSuspense(f: Fiber): Fiber | null {
  const cur = f.alt
  const props = f.props
  const curP = cur && cur.child // the Offscreen fiber wrapping the primary content
  const wasSuspended = cur && cur.state
  let P: Fiber
  // Still as the server sent it: `a` is where that starts.
  const a = cur && !curP && cur.node
  // Nothing of it is in the DOM, so what is rendered has to be put there.
  let place: any = cur && !curP
  if (a) {
    hy = true
    for (at = a; !mark(at); at = at.nextSibling);
  }
  if (hy) {
    const m = marks.get(f)!
    const s = claim((_, k) => k[0] === '$' || k.startsWith('?s'))
    const k = s ? mark(s) : ''
    const r = s && range(a || s)
    const e = s && r[r.length - 1]
    if (s) at = e.nextSibling
    m[4] = 0
    if (k[0] === '?' ? s.ownerDocument.readyState === 'loading' : k === '$' && f.flags & F.Capture) {
      // It stays as it is: until its content arrives from the server, or until what suspended is ready.
      if (k[0] !== '?') f.node = a || s
      else {
        // The parser will replace the markers, so the place is kept by a node in front of them.
        if (!a) s.before((f.node = s.ownerDocument.createComment('')))
        attachPing(arrival(s.parentNode), wipRoot!, f)
      }
      hy = m[0]
      f.child = f.state = null
      return null
    }
    if (k === '$') {
      // The content is there: hydrate it.
      stale.push(a || s, s)
      at = s.nextSibling
      m[4] = e
      place = 0
    } else {
      // The server left the content to the client (`$!`), or it will not arrive any more, or
      // there is no boundary in the markup: render it here.
      if (s) stale.push(...r)
      hy = false
      if (m[0]) resume = f
      place = 1
    }
  }
  if (place) f.flags |= F.Placement
  if (!(f.flags & F.Capture)) {
    // Try the content.
    P = curP ? clone(curP, { children: props.children }) : mk(T.Off, { children: props.children }, null)
    P.parent = f
    P.sibling = null
    f.child = P
    f.state = null
    if (wasSuspended) {
      f.del = [curP!.sibling!]
      f.flags |= F.Deletion
    }
    return P
  }
  // The content suspended: keep what was committed (hidden, state preserved) and render the fallback.
  if (curP) {
    P = clone(curP, curP.props)
    P.state = curP.state | subLanes // remember which lanes still have to render in there
    P.cl = curP.cl & ~subLanes
    P.lanes = 0
    if (!curP.state) P.flags |= F.Visibility
  } else {
    P = mk(T.Off, { children: null }, null)
    P.state = subLanes
  }
  const fallbackProps = { children: props.fallback }
  let Fb: Fiber
  if (wasSuspended) Fb = clone(curP!.sibling!, fallbackProps)
  else {
    Fb = mk(T.Frag, fallbackProps, null, Fragment)
    if (cur) Fb.flags |= F.Placement
  }
  P.parent = Fb.parent = f
  P.sibling = Fb
  Fb.sibling = null
  Fb.index = 1
  f.child = P
  f.state = 1
  return Fb
}

function begin(f: Fiber): Fiber | null {
  const cur = f.alt
  const type = f.type
  if (f.tag === T.Off) f.pl = subLanes
  else if ((f.tag === T.Susp || f.tag === T.Err) && !(f.flags & F.Capture)) marks.set(f, [hy, at, stale.length, resume])
  else if (f.tag === T.Portal && hy) {
    // The server renders no portals.
    hy = false
    resume = f
  }
  if (cur && f.tag === T.Func && type.$$typeof === MEMO && cur.props !== f.props && (type.compare || shallowEqual)(cur.props, f.props))
    f.props = cur.props
  if (cur && cur.props === f.props && !(f.lanes & subLanes) && !(f.flags & F.Capture)) {
    if (!(f.cl & subLanes)) return null
    // A boundary showing its fallback retries its content whenever something inside has work.
    if (f.tag !== T.Susp || !f.state) {
      cloneChildren(f)
      return f.child
    }
  }
  f.lanes = 0
  const props = f.props
  let kids: any
  switch (f.tag) {
    case T.Root:
      kids = f.node.el
      if (f.node.h) {
        hy = true
        at = f.node.c.firstChild
      }
      break
    case T.Host:
      if (!f.node) {
        const n = hy && claim((n) => n.localName === type)
        if (n) {
          f.node = n
          f.flags |= F.Hydrate
          at = n.firstChild
        } else {
          if (hy) {
            // Not in the server's markup: built here, with everything in it.
            f.flags |= F.Placement
            hy = false
            resume = f
          }
          f.node = createNode(type, props, hostAt(f.parent!))
        }
      }
      kids = props.dangerouslySetInnerHTML ? null : props.children
      break
    case T.Text:
      return null
    case T.Func: {
      let fn = type
      if (fn === 'form') fn = Form
      else while (typeof fn !== 'function') fn = fn.$$typeof === MEMO ? fn.type : readLazy(fn)
      kids = renderWithHooks(f, S.w ? S.w(fn) : fn, props)
      if (cur && cur.props === props && !changed) {
        // Nothing this component depends on changed: keep its children as they are.
        cur.lanes &= ~subLanes
        cloneChildren(f)
        return f.child
      }
      break
    }
    case T.Frag:
      kids = isArray(props) ? props : props.children
      break
    case T.Prov:
      if (cur && !is(cur.props.value, props.value)) propagate(f, type, rootLanes)
      kids = props.children
      break
    case T.Cons:
      f.deps = [type._c]
      kids = props.children(lookup(f, type._c))
      break
    case T.Err: {
      const inst = f.node || (f.node = { p: undefined, f, r: null })
      inst.f = f
      if (inst.p !== undefined) {
        f.state = inst.p
        inst.p = undefined
      }
      if (f.state) {
        const fb = props.fallback
        inst.r ||= () => {
          inst.p = null
          scheduleUpdate(inst.f, requestLane())
        }
        kids = typeof fb === 'function' ? fb(f.state.error, inst.r) : fb
      } else kids = props.children
      break
    }
    case T.Susp:
      return beginSuspense(f)
    case T.Off:
      if (cur && cur.state) {
        // Revealing a hidden tree: also render what was skipped while it was hidden.
        subLanes |= cur.state
        f.flags |= F.Visibility
      }
      f.state = 0
      kids = props.children
      break
    default:
      kids = props.children
  }
  reconcile(f, kids)
  return f.child
}

function complete(f: Fiber) {
  const cur = f.alt
  let m
  if (resume === f) {
    resume = null
    hy = true
  }
  if (f.tag === T.Host) {
    if (f.flags & F.Hydrate) {
      // What the server put in there for an inner HTML or as the text of a textarea is not rendered.
      if (!f.props.dangerouslySetInnerHTML && f.type !== 'textarea') sweep()
      at = f.node.nextSibling
    } else if (!cur) {
      for (let c = f.child; c; c = c.sibling) insert(c, f.node, null)
      updateProps(f.node, {}, f.props)
    } else if (cur.props !== f.props) f.flags |= F.Update
    if ((cur && cur.props.ref) != f.props.ref || (!cur && f.props.autoFocus)) f.flags |= F.Ref
  } else if (f.tag === T.Text) {
    if (!f.node) {
      const n = hy && claim((n) => n.nodeType === 3, 1)
      if (n) {
        at = n.nextSibling
        if (n.data !== f.props) f.flags |= F.Update
      } else if (hy) f.flags |= F.Placement
      f.node = n || document.createTextNode(f.props)
    } else if (cur && cur.props !== f.props) f.flags |= F.Update
  } else if (f.tag === T.Off) subLanes = f.pl
  else if (hy && (f.tag === T.Root || (f.tag === T.Susp && (m = marks.get(f)!)[4]))) {
    // The end of what was hydrated: of the container, or of a boundary, at its closing marker.
    sweep(m && m[4])
    if (m && at) {
      stale.push(at)
      at = at.nextSibling
    }
    hy = !!m && m[0]
  }
  // Bubble flags and lanes. Children shared with the committed tree carry stale flags.
  const shared = !!cur && cur.child === f.child
  let sub = 0
  let cl = 0
  for (let c = f.child; c; c = c.sibling) {
    cl |= c.lanes | c.cl
    if (!shared) sub |= c.flags | c.sub
  }
  f.sub = sub
  f.cl = cl
}

const completeUnit = (f: Fiber) => {
  for (;;) {
    wip = f
    complete(f)
    if (f.sibling) {
      wip = f.sibling
      return
    }
    if (!(f = f.parent!)) {
      wip = null
      return
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Hydration
// ---------------------------------------------------------------------------------------------

// The first render of a root made by `hydrateRoot` takes the DOM nodes that the server's markup
// was parsed into, instead of creating them. `at` goes through the nodes as the fibers are
// rendered. A fiber that finds its node keeps it (a text that differs is corrected in the commit).
// One that does not is built as in a client render, with everything in it, and is inserted in the
// commit, where what the server sent and nothing took is removed (`stale`).
//
// A Suspense boundary is found by the comment that the server starts it with:
// - `$`: the content is there, and is hydrated. When that suspends, the boundary stays as the
//   server sent it, a fiber with no child, and is tried again when the promise settles.
// - `$!`: the server gave up on the content. The fallback is removed, and the content rendered.
// - `<?start>`, a processing instruction (a comment `?start` where the parser does not know
//   those): the fallback of a streamed boundary whose content has not arrived. While the document
//   is loading, the boundary waits for the parser to put the content there. After that, nothing
//   will arrive, and it is rendered like `$!`.
// Until a boundary is hydrated, nothing in the render phase changes the DOM between its markers.

/** Hydrating: fibers take their nodes from the server's markup. */
let hy = false
/** The next node of the server's markup. */
let at: any
/** The fiber that hydration was turned off for: it goes on after it. */
let resume: Fiber | null = null
/** Nodes of the server's markup that nothing took, to remove in the commit. */
let stale: any[] = []
/** For each boundary of this render: `[hy, at, stale.length, resume]` when it was begun, then the marker that ends it. */
const marks = new WeakMap<Fiber, any[]>()

/** What marks a boundary in the server's markup: the text of a comment, or `?` and the name of a processing instruction. */
const mark = (n: any): string => (n.nodeType === 8 ? n.data : n.nodeType === 7 ? '?' + n.target : '')
/** In the document, the head and the body there may be nodes of others (extensions, scripts): those are left alone. */
const foreign = (n: any) => (n = n.parentNode).nodeType === 9 || /^(html|head|body)$/.test(n.localName)
const drop = (n: any) => foreign(n) || stale.push(n)

/**
 * Takes the next node that `ok` accepts. Text and comments in front of it are dropped. An element
 * that is in the way, or the marker of a boundary, means that the node is not there. Where there
 * may be elements of others, those are passed over, unless `strict`.
 */
const claim = (ok: (n: any, mark: string) => any, strict?: any) => {
  for (let n = at; n; n = n.nextSibling) {
    const k = mark(n)
    if (ok(n, k)) {
      for (; at !== n; at = at.nextSibling) drop(at)
      return n
    }
    if (/^[$/?]/.test(k) || (n.nodeType === 1 && (strict || !foreign(n)))) return
  }
}
/** Drops what is left, up to `end`. */
const sweep = (end?: any) => {
  for (; at && at !== end; at = at.nextSibling) drop(at)
}

/**
 * The nodes of a boundary in the server's markup, from `n`: its first marker or a node in front of
 * that, up to the marker that ends it. `?start` ends at `?end`, the others at `/$`. While the
 * parser is putting content between `?start` and `?end`, that content has no `/$` yet.
 */
const range = (n: any): any[] => {
  const r = []
  /** Whether it is a `?start`. */
  let q: any
  /** Boundaries that are open inside of it: of comments, and of `?start`. */
  let d = 0
  let p = 0
  for (; n; n = n.nextSibling) {
    r.push(n)
    const k = mark(n)
    if (q === undefined) {
      if (k) q = k[0] === '?'
    } else if (k[0] === '?') {
      if (k[1] === 's') p++
      else if (p) p--
      else if (q) break
    } else if (!q && !p) {
      if (k[0] === '$') d++
      else if (k === '/$' && !d--) break
    }
  }
  return r
}

/** A boundary that is still as the server sent it. */
const dehydrated = (f: Fiber) => f.tag === T.Susp && !f.child && f.node

/** Resolved when `parent` gets or loses a child, or when the document is parsed: the content of a boundary may be there. */
const arrival = (parent: any): Promise<void> =>
  (parent._a ||= new Promise<void>((resolve) => {
    const doc = parent.ownerDocument
    const done = () => {
      observer.disconnect()
      doc.removeEventListener('DOMContentLoaded', done)
      parent._a = 0
      resolve()
    }
    const observer = new MutationObserver(done)
    observer.observe(parent, { childList: true })
    doc.addEventListener('DOMContentLoaded', done)
  }))

// ---------------------------------------------------------------------------------------------
// Commit phase
// ---------------------------------------------------------------------------------------------

/** `owner`: for what goes into a portal, the DOM parent that the portal itself has (for events). */
const insert = (f: Fiber, parent: any, before: any, owner?: any) => {
  if (f.tag === T.Host || f.tag === T.Text) {
    parent.insertBefore(f.node, before)
    if (owner) adopt(f.node, owner)
  } else if (dehydrated(f)) for (const n of range(f.node)) parent.insertBefore(n, before)
  else if (f.tag !== T.Portal) for (let c = f.child; c; c = c.sibling) insert(c, parent, before, owner)
}

const hostSibling = (f: Fiber): any => {
  outer: for (;;) {
    while (!f.sibling) {
      if (!f.parent || f.parent.tag < 3) return null
      f = f.parent
    }
    f = f.sibling
    while (f.tag !== T.Host && f.tag !== T.Text) {
      if (!(f.flags & F.Placement) && dehydrated(f)) return f.node
      if (f.flags & F.Placement || !f.child || f.tag === T.Portal) continue outer
      f = f.child
    }
    if (!(f.flags & F.Placement)) return f.node
  }
}

const commitError = (f: Fiber, e: any) => {
  for (let b = f.parent; b; b = b.parent)
    if (b.tag === T.Err && !b.state) {
      b.node.p = { error: e }
      if (b.props.onError) b.props.onError(e)
      return scheduleUpdate(b, L.Sync)
    }
  report(e)
  const root = rootOf(f)
  if (root) {
    root.el = null
    scheduleUpdate(root.cur, L.Sync)
  }
}

const runDestroy = (f: Fiber, t: number) => {
  if (f.fx)
    for (const e of f.fx)
      if ((e.t & t) === t) {
        const d = e.i.d
        e.i.d = undefined
        if (typeof d === 'function')
          try {
            d()
          } catch (err) {
            commitError(f, err)
          }
      }
}
const runCreate = (f: Fiber, t: number) => {
  if (f.fx)
    for (const e of f.fx)
      if ((e.t & t) === t)
        try {
          e.i.d = e.c()
        } catch (err) {
          commitError(f, err)
        }
}

// The ref a node is attached to, and its cleanup, are kept on the node (`_r`): detaching is then
// safe to ask for twice, which happens when hidden content is unmounted.
const detachRef = (f: Fiber) => {
  const n = f.node
  const a = n._r
  if (a) {
    n._r = 0
    if (typeof a[1] === 'function') a[1]()
    else if (typeof a[0] === 'function') a[0](null)
    else a[0].current = null
  }
}
const attachRef = (f: Fiber) => {
  const n = f.node
  const r = f.props.ref
  let c
  if (typeof r === 'function') c = r(n)
  else if (r) r.current = n
  n._r = r && [r, c]
}

function unmount(f: Fiber, host: any) {
  if (f.fx)
    for (const e of f.fx) {
      if (e.t & E.Passive) passiveDestroys.push(e.i)
      else {
        const d = e.i.d
        e.i.d = undefined
        if (typeof d === 'function')
          try {
            d()
          } catch (err) {
            commitError(f, err)
          }
      }
    }
  const own = f.tag === T.Host || f.tag === T.Text
  if (f.tag === T.Host) detachRef(f)
  if (host && dehydrated(f)) for (const n of range(f.node)) n.remove()
  for (let c = f.child; c; c = c.sibling) unmount(c, f.tag === T.Portal ? f.node : own ? null : host)
  if (own && host) {
    host.removeChild(f.node)
    f.node._o = 0 // no longer in a portal
  }
}

const toggle = (f: Fiber, hide: boolean) => {
  for (let c = f.child; c; c = c.sibling) {
    if (c.tag === T.Host) c.node.style.setProperty('display', hide ? 'none' : ((c.props.style && c.props.style.display) ?? ''), hide ? 'important' : '')
    else if (c.tag === T.Text) c.node.data = hide ? '' : c.props
    else if (dehydrated(c)) {
      // There is no hiding what was never rendered here: it goes, and the client renders it.
      for (const n of range(c.node)) n.remove()
      c.node = null
      if (c.alt) c.alt.node = null
      scheduleUpdate(c, L.Retry)
    } else if (c.tag !== T.Portal && !(c.tag === T.Off && c.state)) toggle(c, hide)
  }
}

/**
 * Hidden content is disconnected as if it were unmounted: layout effects are cleaned up and refs
 * detached. State and passive effects stay. `layout` reconnects it when it is shown again.
 */
const disconnect = (f: Fiber) => {
  for (let c = f.child; c; c = c.sibling)
    if (!(c.tag === T.Off && c.state)) {
      runDestroy(c, E.Layout)
      if (c.tag === T.Host) detachRef(c)
      disconnect(c)
    }
}

function mutate(f: Fiber) {
  if (f.del) {
    const host = hostAt(f)
    for (const d of f.del) {
      unmount(d, host)
      d.parent = null
      if (d.alt) d.alt.parent = null
    }
  }
  if (f.sub & F.Mutation) for (let c = f.child; c; c = c.sibling) mutate(c)
  const flags = f.flags
  const cur = f.alt
  if (flags & F.Placement) {
    const h = hostFiber(f.parent!)
    insert(f, hostAt(h), hostSibling(f), h.tag === T.Portal && hostAt(h.parent!))
    f.flags &= ~F.Placement
  }
  if (flags & F.Ref && cur) detachRef(cur)
  if (flags & F.Hydrate) hydrateProps(f.node, f.props)
  if (flags & F.Update) {
    if (f.tag === T.Text) f.node.data = f.props
    else updateProps(f.node, cur!.props, f.props)
  }
  if (flags & F.Layout) {
    runDestroy(f, E.Insertion | E.Has)
    runCreate(f, E.Insertion | E.Has)
    runDestroy(f, E.Layout | E.Has)
  }
  if (flags & F.Visibility) {
    toggle(f, !!f.state)
    if (f.state) disconnect(f)
  }
}

/** `all`: this is content that was hidden and is shown again, so every effect and ref is due. */
function layout(f: Fiber, all?: any) {
  if (f.tag === T.Off) {
    if (f.state) return
    all ||= f.flags & F.Visibility
  }
  if (all || f.sub & (F.Layout | F.Ref | F.Visibility)) for (let c = f.child; c; c = c.sibling) layout(c, all)
  if (all || f.flags & F.Layout) runCreate(f, all ? E.Layout : E.Layout | E.Has)
  if (f.flags & F.Ref || (all && f.tag === T.Host && f.props.ref)) {
    if (!f.alt && f.props.autoFocus && !(f.flags & F.Hydrate)) f.node.focus()
    attachRef(f)
  }
}

/** Before anything changes in the DOM: what `useSnapshotEffect` registered. */
const snapshot = (f: Fiber) => {
  if (f.tag === T.Off && f.state) return
  if (f.sub & F.Layout) for (let c = f.child; c; c = c.sibling) snapshot(c)
  if (f.flags & F.Layout) runCreate(f, E.Snapshot | E.Has)
}

const passive = (f: Fiber, destroy: boolean) => {
  if (f.sub & F.Passive) for (let c = f.child; c; c = c.sibling) passive(c, destroy)
  if (f.flags & F.Passive) (destroy ? runDestroy : runCreate)(f, E.Passive | E.Has)
}

function flushPassive() {
  const f = passiveRoot
  if (!f) return
  passiveRoot = null
  const prev = working
  working = true
  const destroys = passiveDestroys
  passiveDestroys = []
  for (const i of destroys) {
    const d = i.d
    i.d = undefined
    if (typeof d === 'function')
      try {
        d()
      } catch (e) {
        report(e)
      }
  }
  passive(f, true)
  passive(f, false)
  working = prev
}

function commitRoot(root: Root, finished: Fiber, lanes: number) {
  flushPassive()
  root.pending = finished.lanes | finished.cl
  root.suspended &= root.pending
  root.pinged &= root.pending
  working = true
  snapshot(finished)
  mutate(finished)
  for (const n of stale) n.remove()
  root.h = 0
  root.cur = finished
  layout(finished)
  working = false
  if ((finished.flags | finished.sub) & F.Passive || passiveDestroys.length) {
    passiveRoot = finished
    // Effects of a discrete event are flushed before the browser paints; others after.
    if (lanes & L.Sync) flushPassive()
  }
}

// ---------------------------------------------------------------------------------------------
// Hooks
// ---------------------------------------------------------------------------------------------

let rendering: Fiber | null = null
let src: Hook | null = null
let last: Hook | null = null
let tail: Hook | null = null
let rerender = false
/** Whether anything the rendering component reads (state, context, promise) changed. */
let changed = false
let ids = 0
/** How many times the rendering component has called `useId`. */
let idn = 0
/** Rendering on the server. */
let srv = false

const renderWithHooks = (f: Fiber, fn: any, props: any) => {
  let kids
  let n = 0
  changed = false
  do {
    if (n++ > 25) throw Error('Too many re-renders')
    src = n > 1 ? f.state : f.alt ? f.alt.state : null
    tail = null
    rerender = false
    rendering = f
    idn = 0
    f.state = f.fx = f.deps = null
    f.flags &= ~(F.Layout | F.Passive)
    kids = fn(props)
  } while (rerender)
  rendering = null
  return kids
}

const nextHook = (): Hook => {
  const s = (last = src)
  const h: Hook = s ? { s: s.s, b: s.b, bq: s.bq, q: s.q, n: null } : { s: undefined, b: undefined, bq: [], q: null, n: null }
  if (s) src = s.n
  tail = tail ? (tail.n = h) : (rendering!.state = h)
  return h
}

function dispatch(f: Fiber, q: Queue, action: any, lane?: number, revert?: number) {
  const u: Update = { l: lane || requestLane(), a: action, r: revert || 0 }
  if (rendering && (f === rendering || f.alt === rendering)) {
    // Update during the component's own render: re-run it right away.
    u.l = 0
    q.p.push(u)
    rerender = true
    return
  }
  if (!revert && !wipRoot && !f.lanes && !(f.alt && f.alt.lanes) && !q.p.length)
    try {
      if (is(q.r(q.s, action), q.s)) return // same state: nothing to do
    } catch {}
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
        f.lanes |= u.l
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
        f.lanes |= u.r
      } else {
        if (rest.length) rest.push({ l: 0, a: u.a, r: 0 })
        act = act || (u.l !== 0 && u.l === actionLane)
      }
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
  const h = nextHook()
  if (!last) {
    h.s = h.b = init ? init(arg) : arg
    const f = rendering!
    const q: Queue = (h.q = { p: [], r: reducer, s: h.s, d: null })
    q.d = (a: any) => dispatch(f, q, a)
  } else processQueue(h, reducer)
  return [h.s, h.q!.d]
}

export function useState<S>(initialState: S | (() => S)): [S, Dispatch<SetStateAction<S>>]
export function useState<S = undefined>(): [S | undefined, Dispatch<SetStateAction<S | undefined>>]
export function useState(initial?: any): any {
  return useReducer(basicReducer, initial, lazyInit)
}

export function useOptimistic<S>(passthrough: S): [S, (action: S | ((pendingState: S) => S)) => void]
export function useOptimistic<S, A>(passthrough: S, reducer: (state: S, action: A) => S): [S, (action: A) => void]
export function useOptimistic(passthrough: any, reducer?: any): [any, any] {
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
  const h = nextHook()
  const prev: Effect | undefined = h.s
  if (!prev || !deps || depsChanged(deps, prev.d)) {
    tag |= E.Has
    rendering!.flags |= flag
  }
  ;(rendering!.fx ||= []).push((h.s = { t: tag, c: create, i: prev ? prev.i : { d: undefined }, d: deps }))
}
export const useEffect = (effect: EffectCallback, deps?: DependencyList): void => addEffect(E.Passive, F.Passive, effect, deps)
export const useLayoutEffect = (effect: EffectCallback, deps?: DependencyList): void => addEffect(E.Layout, F.Layout, effect, deps)
export const useInsertionEffect = (effect: EffectCallback, deps?: DependencyList): void => addEffect(E.Insertion, F.Layout, effect, deps)
/** Not public: runs in every commit of the component, before the DOM is touched. For `getSnapshotBeforeUpdate` in compat. */
export const useSnapshotEffect = (effect: () => void): void => addEffect(E.Snapshot, F.Layout, effect)

export function useMemo<T>(factory: () => T, deps: DependencyList): T
export function useMemo(fn: () => any, deps?: DependencyList): any {
  const h = nextHook()
  const p = h.s
  if (p && deps && !depsChanged(deps, p[1])) return p[0]
  const v = fn()
  h.s = [v, deps]
  return v
}
export const useCallback = <T extends Function>(callback: T, deps: DependencyList): T => useMemo(() => callback, deps)

export function useRef<T>(initialValue: T): RefObject<T>
export function useRef<T>(initialValue: T | null): RefObject<T | null>
export function useRef<T = undefined>(initialValue?: T): RefObject<T | undefined>
export function useRef(initial?: any): any {
  const h = nextHook()
  return last ? h.s : (h.s = { current: initial })
}

const readContext = (ctx: any) => {
  changed = true
  ;(rendering!.deps ||= []).push(ctx)
  return lookup(rendering!, ctx)
}
export const useContext: <T>(context: Context<T>) => T = readContext

export function use<T>(usable: Usable<T>): T
export function use(usable: any): any {
  if (usable.$$typeof === CONTEXT) return readContext(usable)
  changed = true
  return readThenable(usable)
}

/**
 * What is rendered on the server, and what is hydrated from that, gets an id that says where the
 * component is in the tree, which is the same on both sides whatever is rendered first. It is the
 * index of each fiber on the way down from the root: a number in base 32 between two `x` when it
 * is not 0, with the number of zeros in a row written in between. Anything else gets a number.
 */
export function useId(): string {
  const h = nextHook()
  const n = idn++
  if (!h.s) {
    let f = rendering!
    let id: any
    if (srv) id = f.node + (f.index || '')
    else if (hy) {
      let z = 0
      for (id = ''; f.parent; f = f.parent) {
        if (f.index) {
          id = 'x' + f.index.toString(32) + 'x' + (z || '') + id
          z = 0
        } else z++
      }
      id = wipRoot!.p + (z || '') + id
    }
    h.s = '_' + (id != null ? id + (n ? 'y' + n.toString(32) : '') : 'r_' + (ids++).toString(32)) + '_'
  }
  return h.s
}

export function useImperativeHandle<T, R extends T>(ref: Ref<T> | undefined, init: () => R, deps?: DependencyList): void
export function useImperativeHandle(ref: any, create: () => any, deps?: DependencyList) {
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

export function useEffectEvent<T extends Function>(callback: T): T
export function useEffectEvent(fn: any): any {
  const ref = useRef(fn)
  useInsertionEffect(() => {
    ref.current = fn
  })
  return useCallback((...args: any[]) => ref.current(...args), [])
}

export function useDeferredValue<T>(value: T, initialValue?: T): T {
  const h = nextHook()
  const f = rendering!
  if (!last) {
    if (initialValue !== undefined && !(rootLanes & L.Deferred)) {
      f.lanes |= L.Deferred
      return (h.s = initialValue)
    }
    return (h.s = value)
  }
  if (is(value, h.s)) return value
  if (rootLanes & L.Urgent) {
    // Urgent render: keep showing the old value and catch up in the background.
    f.lanes |= L.Deferred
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
  const [, force] = useReducer(inc, 0)
  const ref = useRef<any>(null)
  // What is hydrated is first rendered with what the server rendered (`s`, until it is committed).
  const inst = (ref.current ||= { v: 0, g: getSnapshot, s: hy })
  const value = (srv || inst.s) && getServerSnapshot ? getServerSnapshot() : getSnapshot()
  // External stores cannot be rendered concurrently, so a change always re-renders synchronously.
  const check = () => {
    if (!is(inst.v, inst.g())) {
      const e = S.ev
      const t = transition
      S.ev = L.Sync
      transition = false
      try {
        force()
      } finally {
        S.ev = e
        transition = t
      }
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
        }
      }
      r.then(done, (e: any) => {
        done()
        report(e)
      })
    }
  } finally {
    transition = prev
  }
}

export function useTransition(): [boolean, TransitionStartFunction] {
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
export function useActionState(action: any, initial: any, _permalink?: string): any {
  type S = any
  type P = any
  const [state, setState] = useState<S>(initial)
  const [pending, start] = useTransition()
  const ref = useRef<any>(null)
  const inst = (ref.current ||= { a: action, q: Promise.resolve(initial) })
  inst.a = action
  const run = useCallback(
    (payload: P) =>
      start(
        // Calls are queued: each one receives the state produced by the previous one.
        () =>
          (inst.q = inst.q.then(async (prev: S) => {
            const next = await inst.a(prev, payload)
            startTransition(() => setState(next))
            return next
          })),
      ),
    [],
  )
  return [state, run, pending]
}

// ---------------------------------------------------------------------------------------------
// Roots
// ---------------------------------------------------------------------------------------------

const makeRoot = (container: any, h?: any, p?: any): PublicRoot => {
  const cur = mk(T.Root, null, null)
  const root: Root = { c: container, cur, el: null, pending: 0, suspended: 0, pinged: 0, h, p }
  cur.node = root
  if (!h) container.textContent = ''
  return {
    render(element: ReactNode) {
      root.el = element
      scheduleUpdate(root.cur, requestLane())
    },
    unmount() {
      root.el = null
      scheduleUpdate(root.cur, L.Sync)
      flush(true)
    },
  }
}

export const createRoot = (container: Container): PublicRoot => makeRoot(container)

/**
 * Renders `children` into the markup that the server rendered them to, which is in `container`:
 * the elements stay, and get their event handlers and refs. Where the markup is not what the
 * client renders, the client wins: a text is corrected, and an element that is missing is built.
 */
export function hydrateRoot(container: Container | Document, children: ReactNode, options?: HydrateRootOptions): PublicRoot {
  const root = makeRoot(container, 1, ((options && options.identifierPrefix) || '') + 'R_')
  root.render(children)
  return root
}

export function flushSync<R>(fn: () => R): R
export function flushSync(): void
export function flushSync(fn?: () => any): any {
  const prev = S.ev
  const t = transition
  S.ev = L.Sync
  transition = false
  try {
    return fn && fn()
  } finally {
    S.ev = prev
    transition = t
    flush(true)
  }
}

/**
 * Test helper: runs `fn`, then renders everything that is scheduled and runs the effects, before it
 * returns. When `fn` is async, or when the result is awaited, it also waits until rendering that
 * was started later (by a promise or a timer of `fn`) has settled.
 */
export function act<R>(fn: () => R | Promise<R>): Promise<R>
export function act(): Promise<void>
export function act(fn?: () => any): any {
  const r = fn && fn()
  const settle = async () => {
    const v = await r
    do await new Promise((resolve) => setTimeout(resolve))
    while (roots.size || passiveRoot || macroQueued || microQueued)
    return v
  }
  if (r && typeof r.then === 'function') return settle()
  // Render all lanes of all roots and run the passive effects, without yielding.
  deadline = 1 / 0
  while (!working && (roots.size || passiveRoot)) flush(false)
  // As in React, nothing more happens unless the result is awaited.
  return { then: (res: any, rej: any) => settle().then(res, rej) }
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
export function serverRender(type: any, props: any, parent: Fiber | null, id: string, zeros: number): [kids: any, parent: Fiber | null] {
  const f = mk(tagOf(type, props), props, null, type)
  f.parent = parent
  // Where it is in the tree, for `useId`.
  f.node = id
  f.index = zeros
  let kids = props.children
  if (f.tag === T.Prov) parent = f
  else if (f.tag === T.Cons) kids = kids(lookup(f, type._c))
  else if (f.tag === T.Func) {
    let fn = type
    while (typeof fn !== 'function') fn = fn.$$typeof === MEMO ? fn.type : readLazy(fn)
    kids = renderWithHooks(f, S.w ? S.w(fn) : fn, props)
  }
  return [kids, parent]
}

/** Runs `fn` with the state of the hooks set aside, so that it can render even in the middle of a render. */
export function serverScope<R>(fn: () => R): R {
  const saved = [rendering, src, last, tail, rerender, changed, rootLanes, subLanes, idn, hy, srv] as const
  rootLanes = subLanes = 0
  hy = false
  srv = true
  try {
    return fn()
  } finally {
    ;[rendering, src, last, tail, rerender, changed, rootLanes, subLanes, idn, hy, srv] = saved
  }
}

export { readThenable }
