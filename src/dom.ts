// DOM host: element creation, prop diffing and events.
// Events use native listeners attached directly to the node (no synthetic event system). The one
// place where React's event path leaves the DOM tree, a portal, is handled by `down` and `up`.

/**
 * Shared with the reconciler: `ev` is the lane forced while a DOM event handler runs.
 * `on`, when set (by the compat layer), sees every event before its handler does.
 * `w`, when set (by the compat layer), turns a component type into the function to render.
 * `busy` tells whether a DOM event still has handlers to run, and `fl` (set by the reconciler)
 * renders synchronous updates in a microtask: see `fire`.
 */
export const S: { ev: number; on: ((e: Event) => void) | null; w: ((type: any) => any) | null; busy: () => boolean; fl: () => void } = {
  ev: 0,
  on: null,
  w: null,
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
const AS_ATTRIBUTE = /^(?:width|height|href|list|form|tabIndex|download|rowSpan|colSpan|role|popover)$/
const EVENT_ALIAS: Record<string, string> = { doubleclick: 'dblclick', focus: 'focusin', blur: 'focusout' }

export const createNode = (type: string, props: any, parent: any): Element =>
  document.createElementNS(
    type === 'svg' ? SVG : type === 'math' ? MATH : parent.localName === 'foreignObject' ? HTML : parent.namespaceURI || HTML,
    type,
    props.is ? { is: props.is } : undefined,
  )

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

const setStyle = (style: any, k: string, v: any) =>
  k[0] === '-'
    ? style.setProperty(k, v == null ? '' : v)
    : (style[k] = v == null ? '' : typeof v !== 'number' || NON_DIMENSIONAL.test(k) ? v : v + 'px')

// Controlled form controls. After an edit, once every handler has run and any synchronous
// re-render is done, the control is put back to what its props say. One listener per document sees
// the edits of all controls, with or without handlers of their own.
const sync = (n: any) => {
  const p = n._p
  if (p) for (const k of CONTROL) if (p[k] != null) setProp(n, k, p[k], p[k])
}
const restore = (e: Event) => {
  const n: any = e.composedPath()[0] // the control itself, also inside a shadow tree
  queueMicrotask(() => {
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

// Updates made by the handlers of an event are batched as in React: all capture handlers, then
// all the others, are each followed by one render, in a microtask after the last of them. (A
// browser runs microtasks between the listeners of an event, so the microtask queued by the first
// update would otherwise show a parent's handler the result of its child's.) The handlers on the
// event's path are counted when the first one of a phase is called; `k` is where the count is kept.
const fire = (node: any, e: any, id: string, k: string) => {
  const prev = S.ev
  S.ev = 1 // updates inside DOM event handlers are synchronous-priority
  if (e[k] === undefined) {
    e[k] = 0
    for (const n of [...e.composedPath(), ...(e._x || [])]) {
      const l = n._l
      if (l && (l[id] || l[id + '@']) && (k === '_c' || e.bubbles || n === e.target)) e[k]++
    }
    open.push([e, k])
  }
  try {
    if (S.on) S.on(e)
    const l = node._l
    if (l[id]) l[id](e)
    if (l[id + '@']) l[id + '@'](e)
  } finally {
    S.ev = prev
    e[k] = e.cancelBubble ? 0 : e[k] - 1
    if (!S.busy()) S.fl()
    // The event will not reach the document: it was stopped, or it does not leave a shadow tree.
    if (e.cancelBubble || (!e.composed && node.getRootNode().host)) restore(e)
  }
}
function proxy(this: any, e: Event) {
  fire(this, e, e.type, '_n')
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
    Object.defineProperty(e, 'currentTarget', { value: n, configurable: true })
    try {
      fire(n, e, id, k)
    } catch (err) {
      report(err)
    }
    delete e.currentTarget
  }
}
const down = (e: any) => {
  const path = e.composedPath()
  const x: any[] = (e._x = [])
  path.forEach((n: any, i: number) => {
    if (n._o) {
      path[i + 1].addEventListener(e.type, up)
      for (n = n._o; n && !path.includes(n); n = n._o || n.parentNode || n.host) x.push(n)
    }
  })
  for (let i = x.length; i--; ) pass(x[i], e, e.type + '!', '_c')
}
// It stays on the container, so it can be called for any event, and by several containers for one.
const up = (e: any) => {
  if (e.bubbles) for (const n of e._x || []) pass(n, e, e.type, '_n')
  e._x = []
}

function setProp(node: any, key: string, value: any, old: any) {
  const custom = node.localName.includes('-')
  if (key === 'children' || key === 'key' || key === 'ref' || key === '$f' || key === 'is') return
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
    // unlike draggable and contentEditable are not set through a property.
    const dashed = key[4] === '-' || /^spellC|^focusa/.test(key)
    if (value == null || (value === false && !dashed) || typeof value === 'function') node.removeAttribute(key)
    else node.setAttribute(key, value === true && !dashed ? '' : value)
  }
}
