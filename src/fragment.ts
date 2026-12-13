// A `ref` on a <Fragment>: what it gets is a FragmentInstance, which does to the elements of the
// Fragment what an element does to itself (events, focus, observers, scrolling, ...), as in React.
// Only `Fragment` from `react` (or from riakuto) imports this file, so a bundle without it, as one
// that only writes `<>...</>`, is without all of this.
//
// The elements of a Fragment are those that are its children in the DOM: the first elements and
// texts that are in it, not those that are in them, and not what is in hidden content. What is in
// a portal of the Fragment is in it.
//
// The commit (core.ts) asks `S.fi` for the instance when it attaches the ref, and tells `S.fc`
// about each element or text that comes into a Fragment, or goes: listeners and observers that the
// instance has are added to it, or taken from it.
import { Fragment as FRAGMENT } from './element.js'
import { S } from './dom.js'
import { DEV_ } from './env.js'
import type { Fiber } from './core.js'
import type { ExoticComponent, FragmentInstance as Instance, FragmentProps } from './types.js'

const DEV = DEV_

/** Groups elements without an element of its own. With a `ref`, it gets a FragmentInstance. */
export const Fragment: ExoticComponent<FragmentProps> = <any> FRAGMENT

// What core.ts calls `T.Root`, `T.Host`, `T.Portal`, `T.Text`, `T.Off` and `T.Single`.
const enum K {
  ROOT = 0,
  HOST = 1,
  PORTAL = 2,
  TEXT = 3,
  OFF = 7,
  SINGLE = 11,
}

// `P.*`.
const enum P {
  DISCONNECTED = 1,
  PRECEDING = 2,
  FOLLOWING = 4,
  CONTAINS = 8,
  CONTAINED_BY = 16,
  IMPLEMENTATION_SPECIFIC = 32,
}

/** An element (an `<html>`, a `<head>` and a `<body>` too, as in React), not the root or a portal. */
const isElement = (f: Fiber) => f.tag_ === K.HOST || f.tag_ === K.SINGLE
const isNode = (f: Fiber) => isElement(f) || f.tag_ === K.TEXT
/** Not an element, the root or a portal. */
const inner = (f: Fiber) => f.tag_ > K.HOST && f.tag_ !== K.SINGLE
const isText = (f: Fiber) => f.tag_ === K.TEXT
const same = (a: Fiber | null, b: Fiber | null) => !!a && (a === b || a.alt_ === b)

/**
 * Calls `fn` with each element and text from `c` on, and in what is not one, until it returns
 * true (and then returns true). `deep`: also with what is in the elements. What is in the head is
 * not of the Fragment, nor is hidden content.
 */
const each = (c: Fiber | null, deep: any, fn: (f: Fiber) => any): any => {
  for (; c; c = c.sibling_)
    if (isNode(c) ? !c.node_._h && (fn(c) || (deep && each(c.child_, deep, fn))) : !(c.tag_ === K.OFF && c.state_) && each(c.child_, deep, fn))
      return true
}
const all = (f: Fiber, deep?: any) => {
  const l: Fiber[] = []
  each(f.child_, deep, (c) => void l.push(c))
  return l
}
/** The element (or root) that `f` is in, past portals: null when `f` is unmounted. */
const up = (f: Fiber | null) => {
  while ((f = f && f.parent_) && inner(f));
  return f
}
const nodeOf = (f: Fiber) => (f.tag_ ? f.node_ : f.node_.c)
/** The fragment instances of the Fragments that `f` is in, up to the element that it is in. */
const around = (f: Fiber, fn: (i: FragmentInstance) => void) => {
  while ((f = f.parent_!) && inner(f)) if (f.type_ === FRAGMENT && f.node_) fn(f.node_)
}

/** Listeners and observers that a Fragment has, on a node of it (`add`), or taken from it. */
const join = (n: any, i: FragmentInstance, add: any) => {
  for (const [type, , o, a] of i.l_) n[add ? 'addEventListener' : 'removeEventListener'](type, a, attachOptions(o))
  if (n.nodeType !== 3) {
    i.o_.forEach((o: any) => {
      if (add) {
        pending = pending.filter((p) => p[0] !== i || p[1] !== o || p[2] !== n)
        o.observe(n)
      } else if (typeof o.rootMargin === 'string') later(i, o, n)
      else o.unobserve(n)
    })
    if (add) (n.reactFragments ||= new Set()).add(i)
    else n.reactFragments && n.reactFragments.delete(i)
  }
}

// An IntersectionObserver keeps what leaves the Fragment until after the next paint, so that it
// still reports that it is no longer visible.
let pending: [FragmentInstance, any, any][] = []
const later = (i: FragmentInstance, o: any, n: any) => {
  if (pending.push([i, o, n]) === 1)
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const l = pending
        pending = []
        for (const p of l) p[1].unobserve(p[2])
      }),
    )
}

/** Listener options, as a listener is added with them: without what the instance does itself. */
const attachOptions = (o: any) => (o && typeof o === 'object' && (o.once === true || o.signal instanceof AbortSignal) ? { capture: o.capture, passive: o.passive } : o)
const capture = (o: any) => !!(o && typeof o === 'object' ? o.capture : o)
const find = (i: FragmentInstance, type: string, listener: any, o: any) => i.l_.findIndex((l) => l[0] === type && l[1] === listener && capture(l[2]) === capture(o))

const focusable = (f: Fiber, options: any) => {
  if (isText(f)) return false
  const n = f.node_
  const d = n.ownerDocument
  if (d.activeElement === n) return true
  let done = false
  const on = () => (done = true)
  d.addEventListener('focus', on, true)
  try {
    ;(n.focus || HTMLElement.prototype.focus).call(n, options)
  } finally {
    d.removeEventListener('focus', on, true)
  }
  return done
}

const scrollText = (n: Text, top: boolean) => {
  const r = range(n).getBoundingClientRect()
  scrollTo(scrollX + r.left, top ? scrollY + r.top : scrollY + r.bottom - innerHeight)
}
const range = (n: Text) => {
  const r = n.ownerDocument.createRange()
  r.selectNodeContents(n)
  return r
}

/** The elements or texts right before and after the Fragment of `f`, in the element that it is in. */
const siblings = (f: Fiber) => {
  const r: (Fiber | null)[] = [null, null]
  let found = false
  const walk = (c: Fiber | null): any => {
    for (; c; c = c.sibling_)
      if (same(c, f)) found = true
      else if (isNode(c)) {
        if (c.node_._h) continue
        if (found) return (r[1] = c)
        r[0] = c
      } else if (!(c.tag_ === K.OFF && c.state_) && walk(c.child_)) return true
  }
  const p = up(f)
  if (p) walk(p.child_)
  return r
}

// For `compareDocumentPosition`: where a node is, in the tree of the Fragment.
const depth = (f: Fiber | null) => {
  let n = 0
  for (; f; f = up(f)) n++
  return n
}
const common = (a: Fiber | null, b: Fiber | null) => {
  let x = depth(a)
  let y = depth(b)
  for (; x > y; x--) a = up(a)
  for (; y > x; y--) b = up(b)
  for (; x--; a = up(a), b = up(b)) if (same(b, a)) return a
  return null
}
/** The element or text whose node `n` is, or is in. */
const closest = (f: Fiber, n: any) => {
  const m = new Map<any, Fiber>()
  while (f.parent_) f = f.parent_
  const walk = (c: Fiber | null) => {
    for (; c; c = c.sibling_) {
      if (isNode(c)) m.set(c.node_, c)
      walk(c.child_)
    }
  }
  walk(f.child_)
  for (; n; n = n.parentNode) if (m.has(n)) return m.get(n)!
  return null
}
/** Whether the tree of the Fragment agrees with where the DOM says that the node is. */
const check = (pos: number, f: Fiber, first: Fiber, last: Fiber, n: any): boolean => {
  const o = closest(f, n)
  if (pos & P.CONTAINED_BY) {
    for (let p = o; p; p = p.parent_) if (same(p, f)) return true
    return false
  }
  if (pos & P.CONTAINS) {
    if (!o) {
      const d = n.ownerDocument
      return n === d || n === d.documentElement || n === d.body
    }
    return !!up(f)
  }
  const before = pos & P.PRECEDING
  if (!before && !(pos & P.FOLLOWING)) return false
  const edge = before ? first : last
  if (!o || same(o, edge)) return !!o
  const a = common(edge, o)
  if (!a) return false
  // Preceding: the node comes before the first child. Following: after the last.
  let past = false
  let hit = false
  each(a, 1, (c) => {
    if (same(c, edge)) {
      past = true
      return before
    }
    if (same(c, o)) return (hit = !!before || past), true
  })
  return hit
}

class FragmentInstance implements Instance {
  /** The Fragment, as it was last committed. Without parent and children once it is unmounted. */
  _fragmentFiber: Fiber
  /** The listeners: type, listener, options, what is added to the nodes, and its cleanup. */
  l_: [string, any, any, any, any][] = []
  o_ = new Set<any>()

  constructor(f: Fiber) {
    this._fragmentFiber = f
  }

  addEventListener(type: string, listener: any, o?: any) {
    const signal = o && typeof o === 'object' && o.signal
    if ((signal && signal.aborted) || find(this, type, listener, o) >= 0) return
    let a = listener
    let cleanup
    if (o && typeof o === 'object' && o.once === true)
      a = function (this: any, e: Event) {
        self.removeEventListener(type, listener, o)
        typeof listener === 'function' ? listener.call(this, e) : listener.handleEvent(e)
      }
    const self = this
    if (signal) {
      const remove = () => self.removeEventListener(type, listener, o)
      signal.addEventListener('abort', remove, { once: true })
      cleanup = () => signal.removeEventListener('abort', remove)
    }
    this.l_.push([type, listener, o, a, cleanup])
    each(this._fragmentFiber.child_, 0, (c) => void c.node_.addEventListener(type, a, attachOptions(o)))
  }

  removeEventListener(type: string, listener: any, o?: any) {
    const k = find(this, type, listener, o)
    if (k < 0) return
    const [, , opts, a, cleanup] = this.l_[k]
    each(this._fragmentFiber.child_, 0, (c) => void c.node_.removeEventListener(type, a, attachOptions(opts)))
    this.l_.splice(k, 1)
    if (cleanup) cleanup()
  }

  dispatchEvent(e: Event): boolean {
    const p = up(this._fragmentFiber)
    if (!p) return true
    const n = nodeOf(p)
    if (!this.l_.length && e.bubbles) return n.dispatchEvent(e)
    // The event is dispatched on a node that is put in for the time being, which has the listeners
    // of the Fragment, so that they and those of the element around are called.
    const t = n.nodeType === 9 ? n.createComment('') : document.createTextNode('')
    for (const [type, , o, a] of this.l_) t.addEventListener(type, a, attachOptions(o))
    n.appendChild(t)
    const r = t.dispatchEvent(e)
    for (const [type, , o, a] of this.l_) t.removeEventListener(type, a, attachOptions(o))
    n.removeChild(t)
    return r
  }

  focus(options?: FocusOptions) {
    each(this._fragmentFiber.child_, 1, (c) => focusable(c, options))
  }

  focusLast(options?: FocusOptions) {
    const l = all(this._fragmentFiber, 1)
    for (let k = l.length; k-- && !focusable(l[k], options); );
  }

  blur() {
    const p = up(this._fragmentFiber)
    if (!p) return
    const n = nodeOf(p)
    const active = (n.nodeType === 9 ? n : n.ownerDocument).activeElement
    if (active)
      each(this._fragmentFiber.child_, 0, (c) => {
        if (!isText(c) && (c.node_ === active || c.node_.contains(active))) return active.blur(), true
      })
  }

  observeUsing(o: IntersectionObserver | ResizeObserver) {
    const l = all(this._fragmentFiber)
    if (DEV && process.env.NODE_ENV !== 'production' && l.length && l.every(isText))
      console.error('observeUsing() was called on a FragmentInstance with only text children. Observers do not work on text nodes.')
    this.o_.add(o)
    for (const c of l) if (!isText(c)) o.observe(c.node_)
  }

  unobserveUsing(o: IntersectionObserver | ResizeObserver) {
    if (!this.o_.delete(o)) {
      if (DEV && process.env.NODE_ENV !== 'production')
        console.error(
          'You are calling unobserveUsing() with an observer that is not being observed with this fragment instance. First attach the observer with observeUsing()',
        )
      return
    }
    for (const c of all(this._fragmentFiber)) if (!isText(c)) o.unobserve(c.node_)
    pending = pending.filter((p) => (p[0] === this && p[1] === o ? o.unobserve(p[2]) : 1))
  }

  getClientRects(): DOMRect[] {
    const r: DOMRect[] = []
    for (const c of all(this._fragmentFiber)) r.push(...(isText(c) ? range(c.node_) : c.node_).getClientRects())
    return r
  }

  getRootNode(options?: GetRootNodeOptions): Node | this {
    const p = up(this._fragmentFiber)
    return p ? nodeOf(p).getRootNode(options) : this
  }

  compareDocumentPosition(n: Node): number {
    const f = this._fragmentFiber
    const p = up(f)
    if (!p) return P.DISCONNECTED
    const l = all(f)
    const parent = nodeOf(p)
    if (!l.length) {
      // Where the Fragment would be: before the element that comes after it.
      let at = parent
      for (let q = f.parent_; q && inner(q); q = q.parent_)
        if (q.tag_ === K.PORTAL) {
          at = q.node_
          break
        }
      const pos = at.compareDocumentPosition(n)
      let r = pos
      if (at === n) r = P.CONTAINS
      else if (pos & P.CONTAINED_BY) {
        const next = siblings(f)[1]
        const x = next && next.node_.compareDocumentPosition(n)
        r = next && (!x || x & P.FOLLOWING) ? P.FOLLOWING : P.PRECEDING
      }
      return r | P.IMPLEMENTATION_SPECIFIC
    }
    const first = l[0].node_
    const last = l[l.length - 1].node_
    let portaled = false
    for (let q = f.parent_; q && inner(q); q = q.parent_) if (q.tag_ === K.PORTAL) portaled = true
    const dom = portaled ? first.parentElement : parent
    if (!dom) return P.DISCONNECTED
    const inFirst = dom.compareDocumentPosition(first) & P.CONTAINED_BY
    const inLast = dom.compareDocumentPosition(last) & P.CONTAINED_BY
    const a = first.compareDocumentPosition(n)
    const b = last.compareDocumentPosition(n)
    const r =
      (inFirst && first === n) ||
      (inLast && last === n) ||
      a & P.CONTAINED_BY ||
      b & P.CONTAINED_BY ||
      (inFirst && inLast && a & P.FOLLOWING && b & P.PRECEDING)
        ? P.CONTAINED_BY
        : (!inFirst && first === n) || (!inLast && last === n)
          ? P.IMPLEMENTATION_SPECIFIC
          : a
    return r & (P.DISCONNECTED | P.IMPLEMENTATION_SPECIFIC) || check(r, f, l[0], l[l.length - 1], n)
      ? r
      : P.IMPLEMENTATION_SPECIFIC
  }

  scrollIntoView(alignToTop?: boolean) {
    if (typeof alignToTop === 'object')
      throw Error('FragmentInstance.scrollIntoView() does not support scrollIntoViewOptions. Use the alignToTop boolean instead.')
    const l = all(this._fragmentFiber)
    const top = alignToTop !== false
    if (!l.length) {
      const [prev, next] = siblings(this._fragmentFiber)
      const t = top ? next || prev || up(this._fragmentFiber) : prev || next
      if (!t) return
      const n = nodeOf(t)
      if (isText(t)) return scrollText(n, top)
      if (n.nodeType === 11) {
        if (n.host) n.host.scrollIntoView(alignToTop)
        else if (DEV && process.env.NODE_ENV !== 'production') console.warn('You are attempting to scroll a FragmentInstance that is only mounted inside a detached DocumentFragment. No scroll was performed.')
      } else if (n.nodeType !== 9) n.scrollIntoView(alignToTop)
      return
    }
    // The last one that scrolls is where it ends.
    if (top) l.reverse()
    for (const c of l) isText(c) ? scrollText(c.node_, top) : c.node_.scrollIntoView(alignToTop)
  }
}

S.fi = (f: Fiber) => {
  const i = new FragmentInstance(f)
  each(f.child_, 0, (c) => void (c.node_.reactFragments ||= new Set()).add(i))
  return i
}

/** What is new in what is put in the DOM: its first elements and texts, not in a portal. */
const put = (f: Fiber, l: FragmentInstance[]) => {
  if (isNode(f)) {
    if (!f.alt_ && !f.node_._h) for (const i of l) join(f.node_, i, 1)
  } else if (f.tag_ !== K.PORTAL) for (let c = f.child_; c; c = c.sibling_) put(c, l)
}

// `how`: -1, `f` is unmounted; 0, it is hidden; 1, it is shown again; 2, it is put in the DOM, with
// what is in it.
S.fc = (f: Fiber, how: number) => {
  // As in React, the instance of a Fragment that is unmounted is of none of the DOM.
  if (how < 0 && f.type_ === FRAGMENT && f.node_) f.node_._fragmentFiber = { parent_: null, child_: null }
  if (how > 1) {
    const l: FragmentInstance[] = []
    around(f, (i) => l.push(i))
    if (l.length) put(f, l)
  } else if (isNode(f) && !f.node_._h) around(f, (i) => join(f.node_, i, how > 0))
}
