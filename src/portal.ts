// Portals: `createPortal`, and what the events of a portal's content need. Nothing else imports
// this file, so a bundle that does not use `createPortal` is without it.
//
// An event that starts inside a portal also visits the React ancestors of the portal, which the
// DOM does not know about. Each top-level node of a portal points to the DOM parent it would have
// without the portal (`_o`). Once a portal exists, a capture listener on the document (`down`)
// sees every event first and finds the nodes that are on the React path only, `e._x`, from the
// inside out. It calls their capture handlers itself and leaves `up` on the portal's container,
// which calls the others when the event bubbles out of the portal. The DOM path is served by the
// native listeners as always.
// `mouseenter` and `mouseleave` are sent to each element that is entered or left, and neither
// bubble nor have capture handlers in React. The one that is sent to a top-level node of a portal
// is passed on to the React ancestors that the pointer enters or leaves with it: `down` calls
// those that are entered, from the outside in, and `up`, here on the node itself, those that are
// left, after the node's own. Such an event is not for an element whose portal the pointer comes
// from or goes to: `down` leaves on the event what tells the element's listener so (`_i`).
import { PORTAL } from './element.js'
import { S, fire, has, relay, report, types } from './dom.js'
import type { Key, ReactNode, ReactPortal } from './types.js'

/** Whether `a` is `n` or inside of it, where what is in a portal is inside of the React parent of the portal. */
const inside = (n: any, a: any) => {
  for (; a; a = a._o || a.parentNode || a.host) if (a === n) return true
}
const HOVER = /^mouse[el]/
/** The documents that have a portal: `down` listens there, for every event that has a handler (`types` in dom.ts). */
const docs = new Set<any>()

const pass = (n: any, e: any, id: string, k: string) => {
  if (has(n, id) && !e.cancelBubble) {
    try {
      fire(n, e, id, k)
    } catch (err) {
      report(err)
    }
  }
}
const down = (e: any) => {
  const path = e.composedPath()
  const x: any[] = (e._x = [])
  const type = e.type
  const hover = HOVER.test(type)
  const leave = type[5] === 'l'
  if (hover) e._i = (n: any) => inside(n, e.relatedTarget)
  path.forEach((n: any, i: number) => {
    if (n._o && !(hover && i)) {
      ;(hover ? n : path[i + 1]).addEventListener(type, up)
      for (n = n._o; n && !path.includes(n); n = n._o || n.parentNode || n.host) if (!(hover && inside(n, e.relatedTarget))) x.push(n)
    }
  })
  if (!(hover && leave)) {
    for (let i = x.length; i--; ) pass(x[i], e, hover ? type : type + '!', hover ? '_n' : '_c')
    // Nothing is left to call for an event that does not bubble, unless React passes it on (see `relay`).
    if (!e.bubbles) {
      relay(e)
      if (!e._rl) e._x = []
    }
  }
}
// It stays on the container, so it can be called for any event, and by several containers for one.
const up = (e: any) => {
  for (const n of e._x || []) pass(n, e, e.type, '_n')
  e._x = []
}

/**
 * What the reconciler and the DOM host say once there is a portal (`S.pt` in dom.ts): `x` is a
 * top-level node of a portal, whose DOM parent without the portal would be `owner`; or, without
 * `owner`, there is a handler for an event of the name `x`, which there was none for.
 */
const portals = (x: any, owner?: any) => {
  if (owner) {
    x._o = owner
    docs.add((x = x.ownerDocument))
    for (const t of types) x.addEventListener(t, down, true)
  } else for (const d of docs) d.addEventListener(x, down, true)
}

export const createPortal = (children: ReactNode, container: Element | DocumentFragment, key?: Key | null): ReactPortal => {
  S.pt = portals
  return <any>{
    $$typeof: PORTAL,
    key: key == null ? null : '' + key,
    children,
    containerInfo: container,
  }
}
