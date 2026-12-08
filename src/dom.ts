// DOM host: element creation, prop diffing and events.
// Events use native listeners attached directly to the node (no synthetic event system).

/**
 * Shared with the reconciler: `ev` is the lane forced while a DOM event handler runs.
 * `on`, when set (by the compat layer), sees every event before its handler does.
 */
export const S: { ev: number; on: ((e: Event) => void) | null } = { ev: 0, on: null }

const isArray = Array.isArray
const HTML = 'http://www.w3.org/1999/xhtml'
const SVG = 'http://www.w3.org/2000/svg'
const MATH = 'http://www.w3.org/1998/Math/MathML'
const NON_DIMENSIONAL = /acit|ex(?:s|g|n|p|$)|rph|grid|ows|mnc|ntw|ine[ch]|zoo|^ord|itera/i
const SVG_KEBAB =
  /^(?:accent|alignment|arabic|baseline|cap|clip(?!PathU)|color|dominant|fill|flood|font|glyph(?!R)|horiz|image|letter|lighting|marker(?!H|W|U)|overline|paint|pointer|shape|stop|strikethrough|stroke|text(?!L)|transform|underline|unicode|units|v|vector|vert|word|writing|x(?!C))[A-Z]/
const AS_ATTRIBUTE = /^(?:width|height|href|list|form|tabIndex|download|rowSpan|colSpan|role|popover)$/
const EVENT_ALIAS: Record<string, string> = { doubleclick: 'dblclick', focus: 'focusin', blur: 'focusout' }

export const createNode = (type: string, props: any, parent: any): Element =>
  document.createElementNS(
    type === 'svg' ? SVG : type === 'math' ? MATH : parent.localName === 'foreignObject' ? HTML : parent.namespaceURI || HTML,
    type,
    props.is ? { is: props.is } : undefined,
  )

export function updateProps(node: any, old: any, next: any) {
  for (const k in old) if (!(k in next)) setProp(node, k, null, old[k])
  for (const k in next) {
    const v = next[k]
    // value/checked are re-applied on every update: the DOM may have diverged (controlled inputs).
    if (old[k] !== v || ((k === 'value' || k === 'checked') && v != null)) setProp(node, k, v, old[k])
  }
  node._p = next
}

const setStyle = (style: any, k: string, v: any) =>
  k[0] === '-'
    ? style.setProperty(k, v == null ? '' : v)
    : (style[k] = v == null ? '' : typeof v !== 'number' || NON_DIMENSIONAL.test(k) ? v : v + 'px')

// After a handler ran, put a controlled input back to what its props say (after any sync re-render).
const restore = (n: any) => {
  const p = n._p
  if (p.value != null && n.value !== '' + p.value) n.value = p.value
  if (p.checked != null && n.checked !== !!p.checked) n.checked = p.checked
}

const fire = (node: any, e: Event, id: string) => {
  const prev = S.ev
  S.ev = 1 // updates inside DOM event handlers are synchronous-priority
  try {
    if (S.on) S.on(e)
    return node._l[id](e)
  } finally {
    S.ev = prev
    const p = node._p
    if (p && (p.value != null || p.checked != null)) queueMicrotask(() => restore(node))
  }
}
function proxy(this: any, e: Event) {
  return fire(this, e, e.type)
}
function proxyCapture(this: any, e: Event) {
  return fire(this, e, e.type + '!')
}

function setProp(node: any, key: string, value: any, old: any) {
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
  } else if (key[0] === 'o' && key[1] === 'n') {
    let name = key.slice(2)
    const capture = name !== (name = name.replace(/(PointerCapture)$|Capture$/, '$1'))
    name = name.toLowerCase()
    name = EVENT_ALIAS[name] || name
    // React's onChange fires on every edit, which is the native `input` event.
    if (name === 'change' && /^(in|te)/.test(node.localName)) name = 'input'
    const listeners = node._l || (node._l = {})
    const id = capture ? name + '!' : name
    if (typeof value === 'function') {
      if (!listeners[id]) node.addEventListener(name, capture ? proxyCapture : proxy, capture)
      listeners[id] = value
    } else if (listeners[id]) {
      node.removeEventListener(name, capture ? proxyCapture : proxy, capture)
      listeners[id] = null
    }
  } else if (typeof value !== 'function') {
    if (node.localName === 'select' && /alue$/.test(key)) {
      // value / defaultValue of a select: its options exist by now (children are built first).
      if (key === 'value' || old === undefined)
        for (const o of node.options) o.selected = isArray(value) ? value.includes(o.value) : o.value == value
      return
    }
    const svg = node.ownerSVGElement !== undefined
    if (svg) {
      if (key === 'className') key = 'class'
      else if (SVG_KEBAB.test(key)) key = key.replace(/[A-Z0-9]/g, '-$&').toLowerCase()
      key = key.replace(/xlink(H|:h)/, 'h')
    } else if (key in node && !AS_ATTRIBUTE.test(key)) {
      if (key === 'value') {
        // Avoid touching the DOM value when it already matches: it would move the caret.
        if (node.value !== '' + (value ?? '')) node.value = value ?? ''
        return
      }
      try {
        node[key] = value == null ? '' : value
        // Clearing a property can leave an empty attribute behind (`id=""`).
        if (value == null) node.removeAttribute(key === 'className' ? 'class' : key === 'htmlFor' ? 'for' : key)
        return
      } catch {}
    }
    const dashed = key[4] === '-' // aria-* and data-* keep "true"/"false" as strings
    if (value == null || (value === false && !dashed)) node.removeAttribute(key)
    else node.setAttribute(key, value === true && !dashed ? '' : value)
  }
}
