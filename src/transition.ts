// <ViewTransition>: animates what a commit changes, with the View Transitions of the browser.
// Nothing else imports this file, so a bundle that does not use `<ViewTransition>` is without it.
//
// A commit that is not urgent (a transition, a Suspense boundary that gets its content, a deferred
// value) is given to `S.vt` instead of being made. It goes like this, as in React:
//
// 1. Before: the elements of each <ViewTransition> that the commit may change get their
//    `view-transition-name`, so the browser takes a picture of each. That is what is in removed
//    content (an exit), and what stays (an update), which is measured too.
// 2. `document.startViewTransition`, whose callback makes the commit and then goes on with
// 3. After: the elements of what is new (an enter) get their name. What stayed is measured again:
//    it is animated when something was changed inside of it, or when it is somewhere else or of
//    another size now. What is not animated has its name taken away and its picture hidden, and
//    so has the rest of the page, which then stays live below the animations.
// 4. When the animations are ready to start, the events (`onEnter` and the like) are called.
//    When they have finished, the elements lose their names.
import { VIEW_TRANSITION } from './element'
import { S } from './dom'
import type { Fiber } from './core'
import type { ExoticComponent, ViewTransitionInstance, ViewTransitionProps } from './types'

// What core.ts calls `T.Host`, `T.Off` (content that can be hidden: its `state` says that it is)
// and the flags `F.Placement`, `F.Update`, `F.Deletion`, `F.Visibility` and `F.VT`.
const HOST = 1
const TEXT = 3
const OFF = 7
const UPDATE = 2
const DELETION = 4
const VISIBILITY = 64
const CHANGE = 71
const VT = 1024

/**
 * Animates what changes inside of it, when the change is not urgent: `startTransition`,
 * `useDeferredValue`, or a `<Suspense>` boundary that gets its content.
 */
export const ViewTransition: ExoticComponent<ViewTransitionProps> = <any> VIEW_TRANSITION

let types: string[] = []
/** Inside `startTransition`: names the kind of change, for the classes and the events of each `<ViewTransition>`. */
export const addTransitionType = (type: string): void => {
  if (!types.includes(type)) types.push(type)
}

let ids = 0
const pseudo = (kind: string, name: string) => {
  const pseudoElement = `::view-transition-${kind}(${name})`
  const el = () => document.documentElement
  return {
    animate: (keyframes: any, options?: any) => el().animate(keyframes, { ...(typeof options === 'number' ? { duration: options } : options), pseudoElement }),
    getAnimations: () => el().getAnimations({ subtree: true }).filter((a: any) => a.effect.target === el() && a.effect.pseudoElement === pseudoElement),
    getComputedStyle: () => getComputedStyle(el(), pseudoElement),
  }
}
const named = (props: any) => props.name != null && props.name !== 'auto'
const auto = () => '_t_' + (ids++).toString(32) + '_'
/** `_a`: the name of its own that a <ViewTransition> has when it is not given one. */
S.vi = (props: any): ViewTransitionInstance & { _a: any } => {
  const own = !named(props) && auto()
  const name = own || props.name
  return { name, group: pseudo('group', name), imagePair: pseudo('image-pair', name), old: pseudo('old', name), new: pseudo('new', name), _a: own }
}
/** The name of the elements of a <ViewTransition>: the one it is given, or else one of its own. */
const nameOf = (f: Fiber): string => (named(f.props) ? f.props.name : (f.node._a ||= auto()))

/**
 * A <ViewTransition> that stays. `o`: its fiber before the commit. `up`: the one that it is in.
 * `c`: its class. `m`: something changes inside of it. `h` and `r`: its elements before the commit,
 * and where they were. `a`: it is animated. `on`: it is, or it is inside of one that is.
 */
interface Kept { f: Fiber; o: Fiber; up: Kept | null; c: any; m: any; h: any[]; r: DOMRect[]; a?: any; on?: any }

const hiddenOff = (f: Fiber) => f.tag === OFF && f.state

/** The elements of `f`, except those of hidden content; `stop`: and those of a <ViewTransition> in it. */
const hosts = (f: Fiber, stop?: any, out: any[] = []): any[] => {
  for (let c = f.child; c; c = c.sibling)
    if (c.tag === HOST) {
      if (!c.node._h) out.push(c.node)
    } else if (!hiddenOff(c) && !(stop && c.type === VIEW_TRANSITION)) hosts(c, stop, out)
  return out
}

const inView = (r: DOMRect) => r.bottom >= 0 && r.right >= 0 && r.top <= innerHeight && r.left <= innerWidth

/** Whether a prop of an element differs in a way that the DOM shows: not its children or a handler. */
const differs = (a: any, b: any): any => {
  for (const k in { ...a, ...b }) {
    const x = a[k]
    const y = b[k]
    if (x !== y && k !== 'children' && typeof y !== 'function' && !(k === 'style' && x && y && typeof x === 'object' && typeof y === 'object' && !differs(x, y)))
      return 1
  }
}

/** Whether the commit changes the DOM in `f`, not looking into a <ViewTransition> in it. */
const mutates = (f: Fiber): any => {
  for (let c = f.child; c; c = c.sibling)
    if (
      c.type !== VIEW_TRANSITION &&
      (c.flags & (CHANGE & ~UPDATE) || (c.flags & UPDATE && (c.tag === TEXT || differs(c.alt!.props, c.props))) || (c.sub & CHANGE && !hiddenOff(c) && mutates(c)))
    )
      return 1
}

/** A transition that has not finished: the next one waits for it. */
let running: Promise<any> | null = null

S.vt = (container, finished: Fiber, commit) => {
  const doc = container.ownerDocument || container
  const root = doc.documentElement
  const active = types
  types = []
  let done: any
  let transition: any
  /** What stays and what is new, in the order of their events. */
  const list: (Kept | Fiber)[] = []
  const gone: Fiber[] = []
  /** The new <ViewTransition> of each name, and those that take the place of one that goes. */
  const appearing = new Map<string, Fiber>()
  const paired = new Set<Fiber>()
  const touched = new Set<any>()
  const animations: any[] = []
  const events: (() => any)[] = []
  let rootAffected: any
  let rootHidden: any

  const classOf = (props: any, key: string) => {
    const of = (v: any) => {
      if (v == null || typeof v === 'string') return v
      let c: any
      for (const t of active) {
        const m = v[t]
        if (m === 'none') return m
        if (m != null) c = c == null ? m : c + ' ' + m
      }
      return c == null ? v.default : c
    }
    const c = of(props[key]) ?? of(props.default)
    return c === 'auto' ? null : c
  }
  const restore = (n: any) => {
    const s = n.style
    const p = (n._p && n._p.style) || {}
    s.viewTransitionName = p.viewTransitionName ?? ''
    s.viewTransitionClass = p.viewTransitionClass ?? ''
    if (s.display === 'inline-block' && n._d) s.display = p.display ?? ''
    n._d = 0
    touched.delete(n)
  }
  /** Names elements, and returns whether one of them is where it can be seen. If none is, they are not named. */
  const apply = (nodes: any[], name: string, cls: any) => {
    let view: any
    nodes.forEach((n, i) => {
      const s = n.style
      touched.add(n)
      s.viewTransitionName = i ? name + '_' + i : name
      if (cls != null) s.viewTransitionClass = cls
      // An inline box has no picture taken.
      if (getComputedStyle(n).display === 'inline') {
        s.display = 'inline-block'
        n._d = 1
      }
      view ||= inView(n.getBoundingClientRect())
    })
    if (!view) nodes.forEach(restore)
    return view
  }
  const event = (f: Fiber, key: string) => {
    const cb = f.props[key]
    if (cb) events.push(() => cb(f.node, active))
  }
  /** Hides the picture that was taken under a name. */
  const hide = (pseudoElement: string, keyframes: any = { opacity: [0, 0], pointerEvents: ['none', 'none'] }) =>
    animations.push(root.animate(keyframes, { duration: 0, fill: 'forwards', pseudoElement }))

  /**
   * Finds what the commit does to each <ViewTransition>. `f` is a fiber of the tree that is
   * committed; `same`: in a part of it that was not rendered, so it is also the fiber before.
   */
  const find = (f: Fiber, up: Kept | null, same: any) => {
    const cur = same ? f : f.alt
    if (f.tag === OFF) {
      if (f.state) {
        if (cur && !cur.state) gone.push(cur)
        return
      }
      if (cur && cur.state) return list.push(f)
    }
    if (!cur) return list.push(f)
    if (!same && f.del) gone.push(...f.del)
    let kept: Kept | undefined
    if (f.type === VIEW_TRANSITION) {
      const c = classOf(f.props, 'update')
      if (c !== 'none') kept = { f, o: cur, up, c, m: !same && (f.flags & DELETION || mutates(f)), h: [], r: [] }
      // In what was not rendered, only the outermost can have moved.
      if (same) return kept && list.push(kept)
    }
    const shared = same || cur.child === f.child
    for (let c = f.child; c; c = c.sibling) if (shared ? c.sub & VT : (c.flags | c.sub) & (VT | DELETION | VISIBILITY)) find(c, kept || up, shared)
    if (kept) list.push(kept)
  }
  /** The <ViewTransition>s with a name in new content. */
  const note = (f: Fiber) => {
    if (f.type === VIEW_TRANSITION && named(f.props)) appearing.set(f.props.name, f)
    if (f.sub & VT) for (let c = f.child; c; c = c.sibling) if (!hiddenOff(c)) note(c)
  }
  /** Content goes: a <ViewTransition> in it whose name is that of a new one is shared with it. */
  const share = (f: Fiber) => {
    if (appearing.size && f.sub & VT)
      for (let c = f.child; c; c = c.sibling)
        if (!hiddenOff(c)) {
          const pair = c.type === VIEW_TRANSITION && named(c.props) && appearing.get(c.props.name)
          if (pair) {
            const cls = classOf(c.props, 'share')
            if (cls !== 'none' && apply(hosts(c), c.props.name, cls)) {
              paired.add(pair)
              event(c, 'onShare')
            }
            appearing.delete(c.props.name)
          }
          share(c)
        }
  }
  /** Content goes: the outermost <ViewTransition>s of it, which no element is around, exit. */
  const leave = (f: Fiber) => {
    if (f.type === VIEW_TRANSITION) {
      const name = nameOf(f)
      const pair = named(f.props) && appearing.get(name)
      const cls = classOf(f.props, pair ? 'share' : 'exit')
      if (cls !== 'none' && apply(hosts(f), name, cls)) {
        if (pair) {
          paired.add(pair)
          appearing.delete(name)
        }
        event(f, pair ? 'onShare' : 'onExit')
      }
      share(f)
    } else if (f.tag !== HOST && f.sub & VT) {
      for (let c = f.child; c; c = c.sibling) if (!hiddenOff(c)) leave(c)
    } else share(f)
  }
  /** Content is new: the outermost <ViewTransition>s of it, which no element is around, enter. */
  const enter = (f: Fiber) => {
    if (f.type === VIEW_TRANSITION) {
      const pair = paired.delete(f)
      const cls = classOf(f.props, pair ? 'share' : 'enter')
      if (cls !== 'none' && apply(hosts(f), nameOf(f), cls) && !pair) event(f, 'onEnter')
    } else if (f.tag !== HOST && f.sub & VT) for (let c = f.child; c; c = c.sibling) if (!hiddenOff(c)) enter(c)
  }

  const after = () => {
    for (const x of list) {
      if ('tag' in x) enter(x)
      else {
        const now = hosts(x.f, 1)
        const was = x.r
        let moved: any = now.length !== was.length
        let resized = moved
        let view: any
        const rects = now.map((n) => n.getBoundingClientRect())
        rects.forEach((b, i) => {
          const a = was[i]
          if (a) {
            if (a.width !== b.width || a.height !== b.height) resized = 1
            if (a.x !== b.x || a.y !== b.y) moved = 1
          }
        })
        for (const r of [...was, ...rects]) view ||= inView(r)
        // One that has another size moves what is around it.
        if (resized) x.up ? (x.up.m = 1) : (rootAffected = 1)
        if ((x.a = (x.m || moved || resized) && view)) {
          apply(now, nameOf(x.f), x.c)
          event(x.f, 'onUpdate')
        }
      }
    }
    // One with a name that is deeper in new content: it has the elements of what it replaces.
    for (const f of paired) {
      const cls = classOf(f.props, 'share')
      if (cls !== 'none') apply(hosts(f), f.props.name, cls)
    }
    // What is not animated, and is not inside of something that is, is left as it is.
    for (let i = list.length; i--; ) {
      const x = list[i]
      if (!('tag' in x) && !(x.on = x.a || (x.up ? x.up.on : rootAffected))) {
        const name = nameOf(x.o)
        x.h.forEach((n, i) => {
          restore(n)
          hide(`::view-transition-group(${i ? name + '_' + i : name})`)
        })
      }
    }
    if (!rootAffected && root.style.viewTransitionName === '') {
      rootHidden = root.style.viewTransitionName = 'none'
      hide('::view-transition-group(root)')
      // Without it, what covers the page for the transition does not take the clicks.
      hide('::view-transition', { width: [0, 0], height: [0, 0] })
    }
  }
  const end = () => {
    touched.forEach(restore)
    if (rootHidden) root.style.viewTransitionName = ''
    for (const a of animations) a.cancel()
  }
  const run = () => {
    if (!done) {
      done = 1
      commit()
      return 1
    }
  }
  const start = () => {
    if (done) return
    try {
      for (const x of list)
        if ('tag' in x) note(x)
        else {
          x.r = (x.h = hosts(x.o, 1)).map((n) => n.getBoundingClientRect())
          apply(x.h, nameOf(x.o), x.c)
        }
      gone.forEach(leave)
      const t = (transition = doc.startViewTransition({ update: () => void (run() && after()), types: active.length ? active : null }))
      const settled = (running = t.finished.then(end, end))
      settled.then(() => running === settled && (running = null))
      const fire = () => {
        for (const e of events) {
          const cleanup = e()
          if (typeof cleanup === 'function') settled.then(cleanup)
        }
      }
      t.ready.then(fire, fire)
    } catch {
      // No view transitions in this browser, or not of this kind.
      end()
      run()
    }
  }
  if (doc.startViewTransition) find(finished, null, 0)
  // Nothing to animate: the commit has no <ViewTransition> in what it adds, removes or keeps.
  if (![...list, ...gone].some((x: any) => !x.tag || x.sub & VT)) run()
  else if (running) running.then(start)
  else start()
  if (!done)
    return () => {
      run()
      if (transition) transition.skipTransition()
    }
}
