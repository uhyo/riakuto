// DOM host: element creation, prop diffing and events.
// Events use native listeners attached directly to the node (no synthetic event system). The one
// place where React's event path leaves the DOM tree, a portal, is handled by `down` and `up`.
import { queueTask } from './env'

/**
 * Shared with the reconciler: `ev` is the lane forced while a DOM event handler runs.
 * `on`, when set (by the compat layer), sees every event before its handler does.
 * `w`, when set (by the compat layer), turns a component type into the function to render.
 * `busy` tells whether a DOM event still has handlers to run, and `fl` (set by the reconciler)
 * renders synchronous updates in a microtask: see `fire`.
 * `rs` (set by the server renderer) takes what a document needs once, see `acquire`, and returns
 * true, while the server is rendering. `api`: it is asked for by `preload` or the like, not rendered.
 * `vi` and `vt` are set by transition.ts, which is only in a bundle that uses `<ViewTransition>`.
 * `vi` makes what a `<ViewTransition>` with these props gives to its `ref` and its events. `vt` is
 * given a commit that is not urgent: the container of the root, the root fiber that is committed,
 * and the function that makes the commit, which it has to call once. When it has not called it by
 * the time it returns, it returns a function that makes the commit right away.
 */
export const S: {
  ev: number
  on: ((e: Event) => void) | null
  w: ((type: any) => any) | null
  rs: ((type: string, props: any, api?: any) => boolean) | null
  vi: ((props: any) => any) | null
  vt: ((container: any, finished: any, commit: () => void) => (() => void) | void) | null
  busy: () => boolean
  fl: () => void
} = {
  ev: 0,
  on: null,
  w: null,
  rs: null,
  vi: null,
  vt: null,
  busy: () => (open = open.filter(([e, k]) => e[k] && e.eventPhase)).length > 0,
  fl: () => {},
}

/**
 * Events that are being dispatched and have handlers left to call, as `[event, key]`. The number
 * of handlers left is kept on the event, under `_c` for the capture phase and `_n` for the rest.
 */
let open: [any, string][] = []

export const report = (e: any) => (typeof reportError === 'function' ? reportError(e) : console.error(e))

const isArray = Array.isArray
const HTML = 'http://www.w3.org/1999/xhtml'
const SVG = 'http://www.w3.org/2000/svg'
const MATH = 'http://www.w3.org/1998/Math/MathML'
// The properties React writes a number for as it is, without `px`. A vendor prefix is accepted on any of them.
export const NON_DIMENSIONAL =
  /^(?:moz|ms|webkit)?(?:animationIterationCount|aspectRatio|borderImage(?:Outset|Slice|Width)|box(?:Flex(?:Group)?|OrdinalGroup)|column(?:Count|s)|flex(?:Grow|Positive|Shrink|Negative|Order)?|grid(?:Area|(?:Row|Column)(?:End|Span|Start)?)|fontWeight|line(?:Clamp|Height)|(?:fill|flood|stop|stroke)?opacity|order|orphans|scale|tabSize|widows|zIndex|zoom|stroke(?:Dash(?:array|offset)|Miterlimit|Width))$/i
export const SVG_KEBAB =
  /^(?:accent|alignment|arabic|baseline|cap|clip(?!PathU)|color|dominant|fill|flood|font|glyph(?!R)|horiz|image|letter|lighting|marker(?!H|W|U)|overline|paint|pointer|shape|stop|strikethrough|stroke|text(?!L)|transform|underline|unicode|units|v|vector|vert|word|writing|x(?!C))[A-Z]/
const AS_ATTRIBUTE = /^(?:width|height|href|list|form|tabIndex|download|rowSpan|colSpan|role|popover|nonce)$/
const EVENT_ALIAS: Record<string, string> = { doubleclick: 'dblclick', focus: 'focusin', blur: 'focusout' }

/** The namespace of an element of this type in `parent`. */
const namespace = (type: string, parent: any): string =>
  type === 'svg' ? SVG : type === 'math' ? MATH : parent.localName === 'foreignObject' ? HTML : parent.namespaceURI || HTML

export const createNode = (type: string, props: any, parent: any): Element =>
  document.createElementNS(namespace(type, parent), type, props.is ? { is: props.is } : undefined)

// What is rendered anywhere and ends up in the <head>.
//
// - `<title>`, `<meta>` and a `<link>` that is not a stylesheet are elements like any other, except
//   for where their node is (`_h` on it): the commit puts it into the head and takes it out again.
// - A stylesheet with a `precedence`, a `<style>` with one and an `href`, and an async script are
//   resources: the document gets one of each, whoever renders it and however often, and keeps it.
//   Such an element is rendered by a component (`Resource` in core.ts) that calls `acquire`.

/** Whether an element is a title, a meta or a link that goes into the head (where it is HTML). */
export const hoistable = (type: string, p: any): boolean =>
  p.itemProp == null && (type === 'title' || type === 'meta' || (type === 'link' && p.rel && p.rel !== 'stylesheet' && p.href && !p.onLoad && !p.onError))

/** Whether an element is a resource. */
export const isResource = (type: string, p: any): boolean =>
  p.itemProp == null &&
  !p.onLoad &&
  !p.onError &&
  (type === 'script' ? p.async && p.src : p.href && typeof p.precedence === 'string' && (type === 'style' || (type === 'link' && p.rel === 'stylesheet' && p.disabled == null)))

/** What tells one resource from another. */
export const resourceKey = (type: string, p: any) => [type, p.rel, p.href, p.src, p.imageSrcSet] + ''

/** The props of the element that a resource is in the document: its precedence is written as `data-precedence`. */
export const resourceProps = (type: string, { precedence, ...p }: any) =>
  type === 'style' ? { 'data-precedence': precedence, 'data-href': p.href, ...p, href: undefined } : precedence == null ? p : { ...p, 'data-precedence': precedence }

/**
 * The node of a `<title>`, `<meta>` or `<link>` that goes into the head, or nothing when the
 * element stays where it is: in an `<svg>`, or with an `itemProp`. `adopt`: it is hydrated, so the
 * document may have it already, from the server. Then it stays where the server put it, which is
 * not the head when there was none to write it into, or when it was sent late in a stream.
 */
export const hoist = (type: string, props: any, parent: any, adopt: any) => {
  if (hoistable(type, props) && namespace(type, parent) === HTML) {
    const doc = parent.ownerDocument || parent
    const title = type === 'title'
    let n: any = title || createNode(type, props, parent)
    if (adopt) {
      // A title is the one that is there; anything else has to be the same element.
      if (!title) updateProps(n, {}, props)
      n = [...doc.querySelectorAll(type)].find((o: any) => !o._p && (title ? o.namespaceURI === HTML && !o.hasAttribute('itemprop') : o.isEqualNode(n))) || n
    }
    if (n === true) n = createNode(type, props, parent)
    n._h = doc.head
    return n
  }
}

/** Puts the node of `hoist` into the head. The title of a document is its first one, so a new one goes in front. */
export const toHead = (n: any) => {
  const head = n._h
  if (!n.parentNode) head.insertBefore(n, n.localName === 'title' ? head.querySelector('title') : null)
}

/**
 * The node of a resource, which is put into the document when it is not there yet, be it from the
 * server or from an earlier call. `at`: the container that it is rendered in. A stylesheet goes
 * after the last one of its precedence, and a new precedence after all the others; in a shadow
 * tree, it stays in that tree. A stylesheet that was put there and is still loading has the
 * promise of that as `_w`, until it has loaded or failed to. This is also what `preload` and the like call, for a `<link>` that is
 * not a stylesheet: the head gets one for each that is asked for here.
 */
export const acquire = (type: string, props: any, at: any) => {
  const doc = at.ownerDocument || at
  const precedence = props.precedence
  const sheet = precedence != null
  let root = at.getRootNode()
  if (!sheet || !root.host) root = doc
  const key = resourceKey(type, props)
  const known = (root._s ||= new Map())
  let n = known.get(key)
  if (!n) {
    const all: any[] =
      sheet || type === 'script' ? [...root.querySelectorAll(sheet ? 'link[rel=stylesheet][data-precedence],style[data-precedence]' : 'script[async]')] : []
    // The server writes the styles of one precedence as one element, which has the `href` of each.
    n = all.find((o) => (o.dataset.href ? o.dataset.href.split(' ') : [o.getAttribute('href') ?? o.getAttribute('src')]).includes(props.href ?? props.src))
    if (!n) {
      n = doc.createElement(type)
      updateProps(n, {}, resourceProps(type, props))
      if (type === 'style' && props.children != null) n.textContent = [].concat(props.children).join('')
      if (sheet) {
        const last = all[all.length - 1]
        let prior = last
        for (const o of all) {
          if (o.dataset.precedence === precedence) prior = o
          else if (prior !== last) break
        }
        if (prior) prior.after(n)
        else (root.head || root).prepend(n)
        // One that does not apply to this screen is not waited for.
        if (type === 'link' && !(props.media && typeof matchMedia === 'function' && !matchMedia(props.media).matches))
          n._w = new Promise((resolve) => {
            n.onload = n.onerror = resolve
            setTimeout(resolve, 6e4) // as in React, a minute is the longest that a commit waits for it
          }).then(() => (n._w = 0))
      } else doc.head.append(n)
    }
    known.set(key, n)
  }
  return n
}

const CONTROL = ['value', 'checked']
const LATE = ['defaultValue', 'defaultChecked', ...CONTROL]

export function updateProps(node: any, old: any, next: any) {
  for (const k in old) if (!(k in next)) setProp(node, k, null, old[k])
  for (const k in next) if (old[k] !== next[k] && !LATE.includes(k)) setProp(node, k, next[k], old[k])
  node._p = next
  // Values go last, whatever the prop order: they depend on `type`, `min`, `max` and `multiple`.
  // value/checked are also re-applied on every update: the DOM may have diverged (controlled inputs).
  for (const k of LATE)
    if (k in next) {
      const v = next[k]
      if (old[k] !== v || (v != null && k[0] !== 'd')) setProp(node, k, v, old[k])
    }
}

/**
 * For a node that the server rendered: its attributes are left as they are, and so is what a
 * form control holds, which the user may have changed. It gets what markup cannot say: event
 * handlers, and on a custom element the values that are objects.
 */
export function hydrateProps(node: any, props: any) {
  const custom = node.localName.includes('-')
  for (const k in props) {
    const v = props[k]
    if (typeof v === 'function' || (custom && v && typeof v === 'object' && k !== 'style' && !('__html' in v))) setProp(node, k, v, undefined)
  }
  node._p = props
  if (props.value != null || props.checked != null) watch(node.ownerDocument)
}

// As in React, a boolean is no value, and 0 needs no unit: `0px` is not valid for every property.
const setStyle = (style: any, k: string, v: any) => {
  if (v == null || v === !!v) v = ''
  k[0] === '-' ? style.setProperty(k, v) : (style[k] = typeof v !== 'number' || !v || NON_DIMENSIONAL.test(k) ? v : v + 'px')
}

// Controlled form controls. After an edit, once every handler has run and any synchronous
// re-render is done, the control is put back to what its props say. One listener per document sees
// the edits of all controls, with or without handlers of their own.
const sync = (n: any) => {
  const p = n._p
  if (p) for (const k of CONTROL) if (p[k] != null) setProp(n, k, p[k], p[k])
}
const restore = (e: Event) => {
  const n: any = e.composedPath()[0] // the control itself, also inside a shadow tree
  queueTask(() => {
    sync(n)
    // Checking a radio button unchecks another one of its group, which has to be put back as well.
    if (n.type === 'radio' && n.name)
      for (const o of n.getRootNode().querySelectorAll('input[type=radio]')) if (o.name === n.name && o.form === n.form) sync(o)
  })
}
const watch = (doc: any) => {
  if (!doc._r) {
    doc._r = 1
    doc.addEventListener('input', restore)
    doc.addEventListener('change', restore)
  }
}

// As on React's synthetic events, `currentTarget` can be assigned on the event that a handler gets,
// also once the event is over (Ariakit does that). While handlers run, it is the element whose
// handlers they are (`_t`), which for a React parent of a portal is not the DOM's; otherwise it is
// what was assigned, or else what the DOM says.
const currentTarget = {
  get(this: any) {
    return '_t' in this ? this._t : Reflect.get(Object.getPrototypeOf(this), 'currentTarget', this)
  },
  set(this: any, v: any) {
    this._t = v
  },
  configurable: true,
}

// Updates made by the handlers of an event are batched as in React: all capture handlers, then
// all the others, are each followed by one render, in a microtask after the last of them. (A
// browser runs microtasks between the listeners of an event, so the microtask queued by the first
// update would otherwise show a parent's handler the result of its child's.) The handlers on the
// event's path are counted when the first one of a phase is called; `k` is where the count is kept.
const fire = (node: any, e: any, id: string, k: string) => {
  if (!Object.getOwnPropertyDescriptor(e, 'currentTarget')) Object.defineProperty(e, 'currentTarget', currentTarget)
  e._t = node
  const prev = S.ev
  S.ev = 1 // updates inside DOM event handlers are synchronous-priority
  if (e[k] === undefined) {
    e[k] = 0
    for (const n of [...e.composedPath().filter((n: any) => k === '_c' || e.bubbles || n === e.target), ...(e._x || [])]) {
      const l = n._l
      if (l && (l[id] || l[id + '@'])) e[k]++
    }
    open.push([e, k])
  }
  try {
    if (S.on) S.on(e)
    const l = node._l
    if (l[id]) l[id](e)
    if (l[id + '@']) l[id + '@'](e)
  } finally {
    delete e._t
    S.ev = prev
    e[k] = e.cancelBubble ? 0 : e[k] - 1
    if (!S.busy()) S.fl()
    // The event will not reach the document: it was stopped, or it does not leave a shadow tree.
    if (e.cancelBubble || (!e.composed && node.getRootNode().host)) restore(e)
  }
}
/** Whether `a` is `n` or inside of it, where what is in a portal is inside of the React parent of the portal. */
const inside = (n: any, a: any) => {
  for (; a; a = a._o || a.parentNode || a.host) if (a === n) return true
}
/** `mouseenter` and `mouseleave`: not for an element whose portal the pointer comes from or goes to. */
const HOVER = /^mouse[el]/
function proxy(this: any, e: any) {
  if (!(HOVER.test(e.type) && inside(this, e.relatedTarget))) fire(this, e, e.type, '_n')
}
function proxyCapture(this: any, e: Event) {
  fire(this, e, e.type + '!', '_c')
}

// Portals. An event that starts inside a portal also visits the React ancestors of the portal,
// which the DOM does not know about. Each top-level node of a portal points to the DOM parent it
// would have without the portal (`_o`). Once a portal exists, a capture listener on the document
// (`down`) sees every event first and finds the nodes that are on the React path only, `e._x`,
// from the inside out. It calls their capture handlers itself and leaves `up` on the portal's
// container, which calls the others when the event bubbles out of the portal. The DOM path is
// served by the native listeners as always.
// `mouseenter` and `mouseleave` are sent to each element that is entered or left, and neither
// bubble nor have capture handlers in React. The one that is sent to a top-level node of a portal
// is passed on to the React ancestors that the pointer enters or leaves with it: `down` calls
// those that are entered, from the outside in, and `up`, here on the node itself, those that are
// left, after the node's own.
const types = new Set<string>()
const docs = new Set<any>()
export const adopt = (node: any, owner: any) => {
  node._o = owner
  docs.add((node = node.ownerDocument))
  for (const t of types) node.addEventListener(t, down, true)
}
const pass = (n: any, e: any, id: string, k: string) => {
  const l = n._l
  if (l && (l[id] || l[id + '@']) && !e.cancelBubble) {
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
  path.forEach((n: any, i: number) => {
    if (n._o && !(hover && i)) {
      ;(hover ? n : path[i + 1]).addEventListener(type, up)
      for (n = n._o; n && !path.includes(n); n = n._o || n.parentNode || n.host) if (!(hover && inside(n, e.relatedTarget))) x.push(n)
    }
  })
  if (!(hover && leave)) {
    for (let i = x.length; i--; ) pass(x[i], e, hover ? type : type + '!', hover ? '_n' : '_c')
    // Nothing is left to call for an event that does not bubble.
    if (!e.bubbles) e._x = []
  }
}
// It stays on the container, so it can be called for any event, and by several containers for one.
const up = (e: any) => {
  for (const n of e._x || []) pass(n, e, e.type, '_n')
  e._x = []
}

function setProp(node: any, key: string, value: any, old: any) {
  const custom = node.localName.includes('-')
  if (key === 'children' || key === 'key' || key === 'ref' || key === '$f' || key === 'is' || /^suppress/.test(key)) return
  if (key === 'style') {
    const s = node.style
    if (typeof value === 'string') s.cssText = value
    else {
      if (typeof old === 'string') s.cssText = old = ''
      for (const k in old) if (!(value && k in value)) setStyle(s, k, '')
      for (const k in value) if (!old || value[k] !== old[k]) setStyle(s, k, value[k])
    }
  } else if (key === 'dangerouslySetInnerHTML') {
    const html = value ? value.__html : ''
    if (html !== (old ? old.__html : '')) node.innerHTML = html
  } else if (key[0] === 'o' && key[1] === 'n' && (typeof value === 'function' || typeof old === 'function')) {
    let name = key.slice(2)
    const capture = name !== (name = name.replace(/(PointerCapture)$|Capture$/, '$1'))
    const lower = name.toLowerCase()
    // A custom element names its events as it likes: only standard events are lower-cased there.
    if (!custom || 'on' + lower in node || EVENT_ALIAS[lower]) name = EVENT_ALIAS[lower] || lower
    // React's onChange fires on every edit, which is the native `input` event, also when it is
    // handled by an ancestor of the control. (A select itself keeps `change`.) It shares that event
    // with onInput, so it is kept in a slot of its own (`@`) that runs after it.
    let slot = ''
    if (name === 'change' && !custom && node.localName !== 'select') {
      name = 'input'
      slot = '@'
    }
    const listeners = node._l || (node._l = {})
    const id = capture ? name + '!' : name
    const had = listeners[id] || listeners[id + '@']
    listeners[id + slot] = typeof value === 'function' ? value : null
    if (!had !== !(listeners[id] || listeners[id + '@']))
      node[had ? 'removeEventListener' : 'addEventListener'](name, capture ? proxyCapture : proxy, capture)
    if (!types.has(name)) {
      types.add(name)
      for (const d of docs) d.addEventListener(name, down, true)
    }
  } else if (typeof value !== 'function' || custom) {
    if (node.localName === 'select' && /alue$/.test(key)) {
      // value / defaultValue of a select: its options exist by now (children are built first).
      // Only `value` is applied again later; the default also becomes what a form reset goes back to.
      if (key === 'value' || old === undefined) {
        const values = (isArray(value) ? value : [value]).map(String)
        for (const o of node.options) if ((o.selected = values.includes(o.value)) && key !== 'value') o.defaultSelected = true
      }
      return
    }
    const svg = node.ownerSVGElement !== undefined
    if (svg) {
      if (key === 'className') key = 'class'
      else if (SVG_KEBAB.test(key)) key = key.replace(/[A-Z0-9]/g, '-$&').toLowerCase()
      key = key.replace(/xlink(H|:h)/, 'h')
    } else if (custom && key in node && key !== 'className') {
      // Custom elements take any value, objects and functions included, through their properties.
      node[key] = value
      return
    } else if (key in node && !AS_ATTRIBUTE.test(key)) {
      if (key === 'value') {
        const text = '' + (value ?? '')
        const number = value != null && node.type === 'number'
        // Avoid touching the DOM value when it already says the same: it would move the caret.
        // A number input may spell the number differently ("1.0", or "1." while it is being typed).
        if (number ? (value === 0 && node.value === '') || node.value != value : node.value !== text) node.value = text
        // The attribute follows a controlled value, so that a form reset does not discard it.
        if (value != null && node.defaultValue !== undefined && !(number && node.ownerDocument.activeElement === node)) node.defaultValue = text
        watch(node.ownerDocument)
        return
      }
      try {
        node[key] = value == null ? '' : value
        // Clearing a property can leave an empty attribute behind (`id=""`).
        if (value == null) node.removeAttribute(key === 'className' ? 'class' : key === 'htmlFor' ? 'for' : key)
        if (key === 'checked') watch(node.ownerDocument)
        if (old === undefined) {
          // The first value is also the initial state: later changes of a default only change
          // what a form reset goes back to, and a control that starts checked resets to checked.
          if (key === 'defaultValue') node.value = value
          if (key === 'defaultChecked') node.checked = value
          if (key === 'checked') node.defaultChecked = value
        }
        return
      } catch {}
    }
    // aria-* and data-* keep "true"/"false" as strings, and so do spellCheck and focusable, which
    // unlike draggable are not set through a property, and contentEditable where it is not one (jsdom).
    const dashed = key[4] === '-' || /^spellC|^focusa|^contentE/.test(key)
    if (value == null || (value === false && !dashed) || typeof value === 'function') node.removeAttribute(key)
    else node.setAttribute(key, value === true && !dashed ? '' : value)
  }
}
