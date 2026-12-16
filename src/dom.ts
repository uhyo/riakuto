// DOM host: element creation, prop diffing and events.
// Events use native listeners attached directly to the node (no synthetic event system). The one
// place where React's event path leaves the DOM tree, a portal, is handled by portal.ts.
import { queueTask } from './env.js'

/**
 * Shared with the reconciler: `ev` is the lane forced while a DOM event handler runs. What is
 * not set is left out, as undefined.
 * `on`, when set (by the compat layer), sees every event before its handler does.
 * `w`, when set (by the compat layer), turns a component type into the function to render.
 * `busy` tells whether a DOM event still has handlers to run, and `fl` (set by the reconciler)
 * renders synchronous updates in a microtask: see `fire`.
 * `fa` (set by the reconciler) is what every `<form>` runs for a submit, after its own `onSubmit`.
 * `fs` is set by form.ts, which is only in a bundle that uses `useFormStatus`, when that is first
 * called. It is told each action that a form runs: the form, the data it sends, the action, and
 * what the action returned.
 * `rs` (set by the server renderer) takes what a document needs once, see `acquire`, and returns
 * true, while the server is rendering. `api`: it is asked for by `preload` or the like, not rendered.
 * `pt` is set by portal.ts, which is only in a bundle that uses `createPortal`, when the first
 * portal is made. It is told each top-level node of a portal, with the DOM parent that it would
 * have without the portal, and, without one, each event name that gets its first handler.
 * `vi` and `vt` are set by transition.ts, which is only in a bundle that uses `<ViewTransition>`.
 * `vi` makes what a `<ViewTransition>` with these props gives to its `ref` and its events. `vt` is
 * given a commit that is not urgent: the container of the root, the root fiber that is committed,
 * and the function that makes the commit, which it has to call once. When it has not called it by
 * the time it returns, it returns a function that makes the commit right away.
 */
export const S: {
  ev?: number
  on?: (e: Event) => void
  w?: (type: any) => any
  rs?: (type: string, props: any, api?: any) => boolean
  pt?: (x: any, owner?: any) => void
  vi?: (props: any) => any
  vt?: (container: any, finished: any, commit: () => void) => (() => void) | void
  busy: () => boolean
  fl?: () => void
  fa?: (e: any) => void
  fs?: (form: any, data: FormData, action: any, result: any) => void
  /** Set by form.ts: a submit that `onSubmit` prevented, in whose event a transition was started (see `submit` in core.ts), with the async actions that run, as one thenable. */
  fp?: (form: any, by: any, action: any, running: any) => void
  /** Set by server.ts: `useActionState` on the server. */
  as?: (action: any, initial: any, permalink: any, f: any, h: any) => any
  /** Set by server.ts: the error that `use(browser(reason))` throws on the server. */
  rc?: (x: any) => Error
  /** Set by fragment.ts: the instance that the `ref` of a <Fragment> is given, and what changes in it. */
  fi?: (f: any) => any
  fc?: (f: any, how: number) => void
  /**
   * Development: React's internals, as riakuto/compat/renderers exports them, so that `act` (core.ts) also runs the
   * work that another renderer (a react-reconciler that a library brings) puts in their act queue, as React's does.
   */
  i?: any
} = {
  busy: () => (open = open.filter(([e, k]) => e[k] && e.eventPhase)).length > 0,
}

/**
 * Events that are being dispatched and have handlers left to call, as `[event, key]`. The number
 * of handlers left is kept on the event, under `_c` for the capture phase and `_n` for the rest.
 */
let open: [any, string][] = []

export const report = (e: any) => (typeof reportError === 'function' ? reportError(e) : console.error(e))

const HTML = 'http://www.w3.org/1999/xhtml'
const SVG = 'http://www.w3.org/2000/svg'
const MATH = 'http://www.w3.org/1998/Math/MathML'
// The properties React writes a number for as it is, without `px`. A vendor prefix is accepted on any of them.
export const NON_DIMENSIONAL =
  /^(moz|ms|webkit)?(animationIterationCount|aspectRatio|borderImage(Outset|Slice|Width)|box(Flex(Group)?|OrdinalGroup)|column(Count|s)|flex(Grow|Positive|Shrink|Negative|Order)?|grid(Area|(Row|Column)(End|Span|Start)?)|fontWeight|line(Clamp|Height)|(fill|flood|stop|stroke)?opacity|order|orphans|scale|tabSize|widows|zIndex|zoom|stroke(Dash(array|offset)|Miterlimit|Width))$/i
export const SVG_KEBAB =
  /^(accent|alignment|arabic|baseline|cap|clip(?!PathU)|color|dominant|fill|flood|font|glyph(?!R)|horiz|image|letter|lighting|marker(?!H|W|U)|overline|paint|pointer|shape|stop|strikethrough|stroke|text(?!L)|transform|underline|unicode|units|v|vector|vert|word|writing|x(?!C))[A-Z]/
/** A name that cannot be an attribute: the server leaves it out, and so does the client (`setAttribute` would throw). */
export const BAD_NAME = /[\s"'<>/=\0-\x1f\x7f]|^$/
const AS_ATTRIBUTE = /^(width|height|href|list|form|tabIndex|download|rowSpan|colSpan|role|popover|nonce|translate)$/
/** Present or absent, depending on whether the value is truthy (also on the server). */
export const BOOLEAN =
  /^(allowFullScreen|async|autoFocus|autoPlay|checked|controls|default|defer|disabled|disablePictureInPicture|disableRemotePlayback|formNoValidate|hidden|inert|itemScope|loop|multiple|muted|noModule|noValidate|open|playsInline|readOnly|required|reversed|scoped|seamless|selected)$/
/** The elements whose value and checked state are kept as React keeps them: see `control`. */
const CONTROL = /^(input|select|textarea)$/
const EVENT_ALIAS: Record<string, string> = { doubleclick: 'dblclick', focus: 'focusin', blur: 'focusout' }

/** The props that are an address, which React does not let be a `javascript:` one (also on the server). */
const URL_PROP = /^(href|src|action|formAction|xlinkHref|xlink:href)$/
const JS_URL = RegExp('^[\\0- ]*' + [...'javascript:'].join('[\\t\\n\\r]*'), 'i')
/**
 * An address as React writes it: one that a browser would run as a script, however it is spelled,
 * is replaced with one that only throws. What is not written (no string) is left as it is.
 */
const safeUrl = (v: any) =>
  typeof v !== 'function' && typeof v !== 'symbol' && JS_URL.test(v)
    ? "javascript:throw new Error('React has blocked a javascript: URL as a security precaution.')"
    : v
/**
 * The value of a prop as it is written, for what is an address: one that a browser would run as a
 * script is made safe (see `safeUrl`), and as in React, an empty one is not written, since a browser would
 * load the page itself again from it. The `data` of an `<object>` is one too, and the `href` of an `<a>` may
 * be empty (also on the server).
 */
export const urlValue = (type: string, k: string, v: any) => {
  const obj = k === 'data' && type === 'object'
  if (obj || URL_PROP.test(k)) v = safeUrl(v)
  return v === '' && (k === 'src' || k === 'href' || obj) && !(type === 'a' && k === 'href') ? null : v
}
/** The value of a form control: as in React, a symbol or a function is an empty string. */
export const toValue = (v: any) => (typeof v === 'symbol' || typeof v === 'function' ? '' : v)

/** The namespace of an element of this type in `parent`. */
const namespace = (type: string, parent: any): string =>
  type === 'svg' ? SVG : type === 'math' ? MATH : parent.localName === 'foreignObject' ? HTML : parent.namespaceURI || HTML

export const createNode = (type: string, props: any, parent: any): Element => {
  const n: any = document.createElementNS(namespace(type, parent), type, props.is ? { is: props.is } : undefined)
  // As in React, a list box is one before its options go in: a select that is not one selects the first option it gets.
  if (type === 'select') props.multiple ? (n.multiple = true) : props.size && (n.size = props.size)
  return n
}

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

/** The elements that a document has one of, which are never created: see "Singletons" in core.ts. */
export const SINGLE = /^(html|head|body)$/

/** Where what is rendered in a container goes: in a document, or in its `<html>`, the `<body>`. */
export const body = (c: any) => c.body || (c.localName === 'html' ? c.ownerDocument.body : c)

/**
 * A singleton is rendered (`on`): what it had before goes, and it gets its props. Or it is no
 * longer rendered, or is hidden: what its props put there goes.
 */
export const single = (n: any, p: any, on?: any) => {
  if (on) for (const a of [...n.attributes]) n.removeAttribute(a.name)
  else if (p.dangerouslySetInnerHTML) n.textContent = ''
  updateProps(n, on ? {} : p, on ? p : {})
}

/**
 * Empties a container, as React does. In a document and in its `<html>`, `<head>` and `<body>`,
 * the doctype, scripts, styles and stylesheets stay, and so do those three.
 */
export const clear = (c: any) => {
  if (c.nodeType !== 9 && !SINGLE.test(c.localName)) c.textContent = ''
  else for (const n of [...c.childNodes]) SINGLE.test(n.localName) ? clear(n) : (n.matches?.('script,style,link[rel=stylesheet i]') ?? n.nodeType === 10) || n.remove()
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
 * not a stylesheet: the head gets one for each that is asked for here, unless the document has it already.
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
    // Any other link has a `rel` that `preload` and the like give, which is a plain word.
    const all: any[] = [...root.querySelectorAll(sheet ? 'link[rel=stylesheet][data-precedence],style[data-precedence]' : type === 'script' ? 'script[async]' : 'link[rel=' + props.rel + ']')]
    // The server writes the styles of one precedence as one element, which has the `href` of each.
    // A preload of an image can have no `href`: then it is told by its `imagesrcset`.
    n = all.find((o) =>
      (o.dataset.href ? o.dataset.href.split(' ') : [o.getAttribute('href') ?? o.getAttribute('src') ?? o.getAttribute('imagesrcset')]).includes(props.href ?? props.src ?? props.imageSrcSet),
    )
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

const LATE = ['value', 'defaultValue', 'checked', 'defaultChecked']

export function updateProps(node: any, old: any, next: any) {
  const mount = !node._p
  for (const k in old) if (!(k in next) && !LATE.includes(k)) setProp(node, k, null, old[k])
  for (const k in next) if (old[k] !== next[k] && !LATE.includes(k)) setProp(node, k, next[k], old[k])
  node._p = next
  if (mount) submits(node)
  // Values go last, whatever the prop order: they depend on `type`, `min`, `max` and `multiple`.
  if (CONTROL.test(node.localName)) control(node, old, next, mount)
  else for (const k of LATE) if (old[k] !== next[k]) setProp(node, k, next[k], old[k])
}

/**
 * The value and checked state of an input, a textarea or a select, as React sets them. A value
 * that is null is no value. A control shows its value or else its default when it is mounted; after
 * that, a default only changes the attribute, which the browser shows only while nobody has set
 * the value. A value is applied again on every update: the DOM may have diverged.
 */
function control(n: any, o: any, p: any, mount: boolean) {
  let { value: v, defaultValue: d, checked: c, multiple: m } = p
  v = toValue(v)
  d = toValue(d)
  const input = n.localName === 'input'
  if (n.localName === 'select') {
    if (v != null || (mount ? d != null : !o.multiple !== !m)) pick(n, v ?? d ?? (m ? [] : ''), v == null && d != null)
  } else if (mount) {
    // A textarea shows its children, which are its text, when it has neither.
    const x = v ?? d ?? (n.textContent || null)
    if (x != null) {
      setValue(n, x)
      if (input || n.defaultValue !== '' + x) n.defaultValue = '' + x
    }
    if (input) n.checked = n.defaultChecked = !!(c ?? p.defaultChecked)
  } else {
    if (v != null) setValue(n, v)
    // The attribute follows a controlled value, so that a form reset does not discard it.
    const x = v != null && (d == null || input) ? (n.type === 'number' && n.value == v ? n.value : v) : (d ?? (input ? null : ''))
    if (x == null) o.defaultValue != null && n.removeAttribute('value')
    else if (p.children == null && n.defaultValue !== '' + x) n.defaultValue = '' + x
    if (c != null) n.checked = !!c
    else if (p.defaultChecked != null) n.defaultChecked = !!p.defaultChecked
  }
  if (v != null || c != null) watch(n.ownerDocument)
  track(n)
}

/** Selects the options of these values; `d`: they are also the default, which a form reset goes back to. */
const pick = (n: any, v: any, d?: any) => {
  const values = [].concat(v).map(String)
  for (const o of n.options) if ((o.selected = values.includes(o.value)) && d) o.defaultSelected = true
}

/** Sets the value of a control, but leaves the DOM alone when it says the same: that would move the caret. */
const setValue = (n: any, v: any) => {
  if (n.localName === 'select') return pick(n, v)
  // A number input may spell the number differently ("1.0", or "1." while it is being typed).
  if (n.type === 'number' ? (v === 0 && n.value === '') || n.value != v : n.value !== '' + v) n.value = '' + v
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
  submits(node)
  // As React does, it takes the checked state, and the text of a textarea that has one, as set,
  // so that a default that changes later does not change them. (What the user typed is kept.)
  if (node.localName === 'input') node.checked = node.checked
  else if (node.localName === 'textarea' && node.textContent) node.value = node.value
  if (props.value != null || props.checked != null) watch(node.ownerDocument)
  track(node)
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
  if (p) {
    if (p.value != null) setValue(n, toValue(p.value))
    if (p.checked != null) n.checked = !!p.checked
    track(n)
  }
}
/**
 * What a control holds, as React tracks it (`_y`): its checked state or its value, as it was when it
 * was last set here or seen by an `onChange`. Tells whether it holds something else now; a file
 * input always does, as in React, which does not track it.
 */
const track = (n: any) => n.type === 'file' || n._y !== (n._y = /^(checkbox|radio)$/.test(n.type) ? n.checked : n.value)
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
// `e._x`: the nodes that are on the path only in React, which portal.ts finds.
export const fire = (node: any, e: any, id: string, k: string) => {
  if (!Object.hasOwn(e, 'currentTarget')) Object.defineProperty(e, 'currentTarget', currentTarget)
  e._t = node
  const prev = S.ev
  S.ev = 1 // updates inside DOM event handlers are synchronous-priority
  if (e[k] === undefined) {
    e[k] = 0
    for (const n of [...e.composedPath().filter((n: any) => k === '_c' || e.bubbles || e._rl || n === e.target), ...(e._x || [])]) if (has(n, id)) e[k]++
    open.push([e, k])
  }
  // As in React, what an event on a text has as its target is the element that the text is in.
  if (e.target && e.target.nodeType === 3) Object.defineProperty(e, 'target', { value: e.target.parentNode })
  try {
    if (S.on) S.on(e)
    const l = node._l
    // As in React, a disabled control gets none of the mouse events that a browser does not send it either.
    if (!(node._p?.disabled && /^(input|select|textarea|button)$/.test(node.localName) && /^(click|dblclick|mouse(down|move|up|enter))$/.test(e.type))) {
      if (l[id]) l[id](e)
      // onChange (see `setProp`) runs, as in React, only when the value of the control is not the one it had.
      if (l[id + '@'] && (e.type !== 'input' || (e._z ??= track(e.composedPath()[0])))) l[id + '@'](e)
    }
  } finally {
    delete e._t
    S.ev = prev
    e[k] = e.cancelBubble ? 0 : e[k] - 1
    if (!S.busy()) S.fl?.()
    // An edit that will not reach the document: it was stopped, or it does not leave a shadow tree.
    if ((e.cancelBubble || (!e.composed && node.getRootNode().host)) && /^(input|change)$/.test(e.type)) restore(e)
  }
}
function proxy(this: any, e: any) {
  // `_i`: from portal.ts, for a `mouseenter` or `mouseleave` where there is a portal.
  if (!e._i?.(this)) fire(this, e, e.type, '_n')
}
function proxyCapture(this: any, e: Event) {
  fire(this, e, e.type + '!', '_c')
}

// Events that do not bubble in the DOM, but that React passes on to the parents of their target
// as if they did: the media events, `invalid`, `toggle`, `close` and the like. (Not `scroll`, nor
// mouse enter and leave.) React listens for them only on the elements that fire them natively
// (<video>, <dialog>, ...); riakuto passes them on from any element, which is the same for the
// events that a browser fires, and simpler.
/** Such an event's name. */
export const PASSED =
  /^(invalid|(before)?toggle|cancel|close|load|abort|canplay(through)?|durationchange|emptied|encrypted|ended|error|loaded(meta)?data|loadstart|pause|play(ing)?|progress|ratechange|resize|seek(ed|ing)|stalled|suspend|timeupdate|volumechange|waiting)$/
/**
 * An element with a handler for such an event sees it on its way down to the target, and leaves
 * `pass` on the target, which runs after the target's own handlers. `e._rl`: it is passed on.
 */
export function relay(e: any) {
  if (!e._rl && !e.bubbles && PASSED.test(e.type)) {
    e._rl = 1
    e.composedPath()[0].addEventListener(e.type, pass, { once: true })
  }
}
function pass(e: any) {
  if (e._rl)
    for (const n of [...e.composedPath().slice(1), ...(e._x || [])]) if (has(n, e.type) && !e.cancelBubble) fire(n, e, e.type, '_n')
}

/**
 * A form that is new here listens for a submit, to run an action that is a function: its own, or
 * that of the button that submits it. That goes after its `onSubmit`, which can prevent it, so it is
 * in the slot that runs second (see `onChange` in `setProp`).
 */
const submits = (node: any) => {
  if (node.localName === 'form') {
    ;(node._l ||= {})['submit@'] = S.fa
    node.addEventListener('submit', proxy)
  }
}

/** The events that have had a handler: once there is a portal, portal.ts listens for each of them. */
export const types = new Set<string>()
/** Whether `n` has a handler for the event of this `id`. */
export const has = (n: any, id: string) => {
  const l = n._l
  return l && (l[id] || l[id + '@'])
}

function setProp(node: any, key: string, value: any, old: any) {
  const custom = node.localName.includes('-')
  // autoFocus is not written, as in React: the element is focused when it is mounted.
  if (/^(children|key|ref|is|autoFocus)$|^suppress/.test(key)) return
  if (key === 'style') {
    const s = node.style
    if (typeof value === 'string') s.cssText = value
    else {
      if (typeof old === 'string') s.cssText = old = ''
      for (const k in old) if (!(value && k in value)) setStyle(s, k, '')
      for (const k in value) if (!old || value[k] !== old[k]) setStyle(s, k, value[k])
    }
  } else if (key === 'dangerouslySetInnerHTML') {
    // Taking it away is up to the commit, which does it before it puts in the children that replace it.
    if (value && value.__html !== (old && old.__html)) node.innerHTML = value.__html ?? ''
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
    const had = has(node, id)
    listeners[id + slot] = typeof value === 'function' ? value : null
    if (!had !== !has(node, id)) {
      const m = had ? 'removeEventListener' : 'addEventListener'
      node[m](name, capture ? proxyCapture : proxy, capture)
      if (!capture && PASSED.test(name)) node[m](name, relay, true)
    }
    if (!types.has(name)) {
      types.add(name)
      S.pt?.(name)
    }
    // Any other prop that starts with `on` is not written, as in React (also on the server): a string
    // must not become a handler that the browser runs. A custom element gets it as any other.
  } else if (custom || !/^on./i.test(key)) {
    // As in React and on the server, a boolean className is not written (a development build warns).
    if (typeof value === 'symbol' || (key === 'className' && value === !!value)) value = null
    else if (!custom) value = urlValue(node.localName, key, value)
    // A function is not written, as in React, apart from on a custom element, which gets it as a
    // property: so the action of a form is not. The address that it takes the place of goes.
    if (typeof value === 'function' && !custom) {
      if (typeof old !== 'string') return
      value = null
    }
    const svg = node.ownerSVGElement !== undefined
    if (svg) {
      if (key === 'className') key = 'class'
      else if (key === 'tabIndex') key = 'tabindex'
      else if (SVG_KEBAB.test(key)) key = key.replace(/[A-Z0-9]/g, '-$&').toLowerCase()
      key = key.replace(/xlink(H|:h)/, 'h')
    } else if (custom && key in node && key !== 'className') {
      // Custom elements take any value, objects and functions included, through their properties.
      node[key] = value
      return
    } else if (key in node && !AS_ATTRIBUTE.test(key)) {
      try {
        node[key] = value == null ? '' : value
        // Clearing a property can leave an empty attribute behind (`id=""`, `value=""`). As in
        // React, `muted` is only a property: an attribute that the server wrote stays.
        if (value == null && key !== 'muted') node.removeAttribute(key === 'className' ? 'class' : key === 'htmlFor' ? 'for' : key)
        return
      } catch {}
    }
    // aria-* and data-* keep "true"/"false" as strings, and so do spellCheck, focusable and
    // draggable where they are not set through a property (SVG), and contentEditable where it is not one (jsdom).
    const dashed = key[4] === '-' || /^spellC|^focusa|^contentE|^draggable$/.test(key)
    // Any other boolean is written only for an attribute that is one, as React knows them, or on a custom element.
    if (value == null || typeof value === 'function' || (value === !!value && !dashed && !(value && (custom || /^(capture|download)$/.test(key) || BOOLEAN.test(key)))))
      node.removeAttribute(key)
    else BAD_NAME.test(key) || node.setAttribute(key, value === true && !dashed ? '' : value)
  }
}
