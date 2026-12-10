// Server rendering: `renderToString`.
//
// One synchronous pass over the element tree that writes HTML. Components are called through the
// reconciler's hooks (see "Server rendering" in core.ts), so every hook works: state has its
// initial value, a state update during render re-runs the component, and effects never run.
//
// The markup is React's: `<!-- -->` keeps apart two texts that the HTML parser would merge, a
// Suspense boundary is `<!--$-->content<!--/$-->`, and one whose content could not be rendered is
// `<!--$!--><template></template>fallback<!--/$-->`, which tells the client to render the content.
import { ELEMENT, PORTAL, Suspense } from './element'
import { NON_DIMENSIONAL, SVG_KEBAB } from './dom'
import { readThenable, serverRender, serverScope, type Fiber } from './core'
import type { ReactNode } from './types'

/** The HTML written so far. `t`: it ends with a text, which the next text has to be kept apart from. */
interface Out {
  h: string
  t: boolean
}
/**
 * What an element gets from the host elements around it. `svg`: it is an SVG element.
 * `sel`: the values of the enclosing select, when it has a value. `raw`: how text is written, see `RAW`.
 */
interface Host {
  svg: boolean
  sel: string[] | null
  raw: number
}
/**
 * Elements whose content is text only, so that a comment between two texts would be shown as text.
 * 1: escaped as usual. 2, 3: not escaped at all, only kept from closing the element.
 */
const RAW: Record<string, number | undefined> = { title: 1, script: 2, style: 3 }
const ROOT: Host = { svg: false, sel: null, raw: 0 }

const isArray = Array.isArray

const VOID = /^(?:area|base|br|col|embed|hr|img|input|keygen|link|meta|param|source|track|wbr)$/
const TAG = /^[a-zA-Z][\w:.-]*$/
/** A name that cannot be written as an attribute. */
const BAD_NAME = /[\s"'<>/=\0-\x1f\x7f]|^$/
const SKIP = /^(?:children|key|ref|\$f|dangerouslySetInnerHTML|innerHTML|defaultValue|defaultChecked|suppress\w+Warning)$/
/** Present or absent, depending on whether the value is truthy. */
const BOOLEAN =
  /^(?:allowFullScreen|async|autoFocus|autoPlay|checked|controls|default|defer|disabled|disablePictureInPicture|disableRemotePlayback|formNoValidate|hidden|inert|itemScope|loop|multiple|muted|noModule|noValidate|open|playsInline|readOnly|required|reversed|scoped|seamless|selected)$/
/** Attributes for which `true` and `false` are written out. `aria-*` and `data-*` are too. */
const STRINGY = /^(?:contentEditable|draggable|spellCheck|value|autoReverse|externalResourcesRequired|focusable|preserveAlpha)$/
// Names are written as given, which an HTML parser reads without regard to case. These are the
// ones that are spelled differently, plus three that React writes in lower case.
const ALIAS = new Map([
  ['className', 'class'],
  ['htmlFor', 'for'],
  ['httpEquiv', 'http-equiv'],
  ['acceptCharset', 'accept-charset'],
  ['tabIndex', 'tabindex'],
  ['autoFocus', 'autofocus'],
  ['crossOrigin', 'crossorigin'],
])

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#x27;' }
const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ESCAPES[c])

const css = (style: any) => {
  let s = ''
  for (const k in style) {
    const v = style[k]
    if (v == null || typeof v === 'boolean' || v === '') continue
    const name = k[0] === '-' ? k : k === 'cssFloat' ? 'float' : k.replace(/[A-Z]/g, '-$&').toLowerCase().replace(/^ms-/, '-ms-')
    s += (s && ';') + name + ':' + (typeof v !== 'number' || !v || k[0] === '-' || NON_DIMENSIONAL.test(k) ? ('' + v).trim() : v + 'px')
  }
  return s
}

/** One attribute, with the space in front of it, or nothing when the prop is not written. */
function attr(k: string, v: any, svg: boolean, custom: boolean): string {
  const t = typeof v
  if (v == null || t === 'function' || t === 'symbol' || SKIP.test(k) || BAD_NAME.test(k)) return ''
  if (k === 'style') {
    if (!(v = t === 'string' ? v : css(v))) return ''
  } else if (!custom && BOOLEAN.test(k)) {
    if (!v) return ''
    if (k !== 'hidden' || t !== 'string') v = '' // hidden="until-found"
  } else if (t === 'boolean') {
    if (STRINGY.test(k) || k[4] === '-') v = '' + v
    else if (!v) return ''
    else v = ''
  } else if (custom && t === 'object') return '' // a property of the element, which the client sets
  const name =
    (!custom || k === 'className' ? ALIAS.get(k) : '') ||
    (svg ? (SVG_KEBAB.test(k) ? k.replace(/[A-Z0-9]/g, '-$&').toLowerCase() : k.replace(/^(xlink|xmlns|xml)([A-Z])/, (_, p, c) => p + ':' + c.toLowerCase())) : k)
  return ' ' + name + '="' + escape('' + v) + '"'
}

/** The text that is the value of an option without a `value`. */
const textOf = (c: any): string => (isArray(c) ? c.map(textOf).join('') : c == null || typeof c === 'boolean' || typeof c === 'object' ? '' : '' + c)

function text(o: Out, s: string, raw: number) {
  if (raw > 1) {
    // As React does: `</script>` in a script becomes `</script>`, and `</style>` in a style `</\73 tyle>`.
    const [name, lower, upper] = raw > 2 ? ['tyle', '\\73 ', '\\53 '] : ['cript', '\\u0073', '\\u0053']
    o.h += s.replace(RegExp('(</?)(s)(?=' + name + ')', 'gi'), (_, lt, c) => lt + (c === 's' ? lower : upper))
  } else {
    if (o.t && !raw) o.h += '<!-- -->'
    o.h += escape(s)
    o.t = true
  }
}

function host(o: Out, type: string, props: any, parent: Fiber | null, h: Host) {
  if (!TAG.test(type)) throw Error('Invalid tag: ' + type)
  const svg = h.svg || type === 'svg'
  const custom = !svg && type.includes('-')
  const input = type === 'input'
  const control = input || type === 'textarea' || type === 'select'
  // As on the client: `value` wins over `defaultValue`, and both end up in the same place.
  const value = control ? (props.value ?? props.defaultValue) : null
  const option = type === 'option'
  let html = '<' + type
  for (const k in props)
    if (!(control && k === 'value') && !(input && k === 'checked') && !(option && k === 'selected')) html += attr(k, props[k], svg, custom)
  if (input) {
    if (props.checked ?? props.defaultChecked) html += ' checked=""'
    html += attr('value', value, false, false)
  }
  // The value of the select decides, when it has one.
  if (option && (h.sel ? h.sel.includes('' + (props.value ?? textOf(props.children))) : props.selected)) html += ' selected=""'

  const inner = props.dangerouslySetInnerHTML
  const kids = inner ? null : props.children
  o.t = false
  if (VOID.test(type)) {
    if (inner || kids != null) throw Error(`<${type}> is a void element: it cannot have children`)
    o.h += html + '/>'
    return
  }
  o.h += html + '>'
  const start = o.h.length
  if (type === 'textarea') o.h += escape('' + (value ?? textOf(kids)))
  else if (inner) o.h += inner.__html ?? ''
  else {
    const sel = type === 'select' ? (value == null ? null : (isArray(value) ? value : [value]).map(String)) : h.sel
    const inSvg = svg && type !== 'foreignObject'
    const raw = RAW[type] || 0
    node(o, kids, parent, inSvg === h.svg && sel === h.sel && raw === h.raw ? h : { svg: inSvg, sel, raw })
  }
  // An HTML parser drops a newline at the very start of these elements.
  if (/^(?:pre|listing|textarea)$/.test(type) && o.h[start] === '\n') o.h = o.h.slice(0, start) + '\n' + o.h.slice(start)
  o.h += '</' + type + '>'
  o.t = false
}

function suspense(o: Out, props: any, parent: Fiber | null, h: Host) {
  const content: Out = { h: '', t: false }
  try {
    node(content, props.children, parent, h)
    o.h += '<!--$-->'
  } catch {
    // The content suspended or threw. Either way the client renders it, and reports the error if
    // it fails there too. An error in the fallback goes to the boundary above.
    content.h = ''
    node(content, props.fallback, parent, h)
    o.h += '<!--$!--><template></template>'
  }
  o.h += content.h + '<!--/$-->'
  o.t = false
}

function node(o: Out, c: any, parent: Fiber | null, h: Host): void {
  const t = typeof c
  if (t === 'string' || t === 'number' || t === 'bigint') {
    if (c !== '') text(o, '' + c, h.raw)
  } else if (t === 'object' && c) {
    if (c.$$typeof === ELEMENT) {
      const { type, props } = c
      if (typeof type === 'string') host(o, type, props, parent, h)
      else if (type === Suspense) suspense(o, props, parent, h)
      else {
        const [kids, p] = serverRender(type, props, parent)
        node(o, kids, p, h)
      }
    } else if (c.$$typeof === PORTAL) throw Error('Portals cannot be rendered on the server')
    else if (typeof c.then === 'function') node(o, readThenable(c), parent, h)
    else if (c[Symbol.iterator]) for (const x of c) node(o, x, parent, h)
    else throw Error('Objects are not valid as a child')
  }
}

/**
 * Renders to an HTML string, synchronously. It does not wait for data: a Suspense boundary whose
 * content suspends (or throws) is rendered as its fallback, for the client to render the content.
 * Outside of a Suspense boundary, an error is thrown to the caller, and so is suspending.
 */
export function renderToString(children: ReactNode): string {
  const o: Out = { h: '', t: false }
  try {
    serverScope(() => node(o, children, null, ROOT))
  } catch (e: any) {
    throw e && typeof e.then === 'function'
      ? Error('A component suspended outside of a Suspense boundary. renderToString does not wait for data: wrap the component in <Suspense>.')
      : e
  }
  return o.h
}
