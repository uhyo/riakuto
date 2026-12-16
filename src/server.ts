// Server rendering: `renderToString`, `renderToStaticMarkup` and `renderToReadableStream`.
//
// `renderToString` is one synchronous pass over the element tree that writes HTML. Components are called through the
// reconciler's hooks (see "Server rendering" in core.ts), so every hook works: state has its
// initial value, a state update during render re-runs the component, and effects never run.
//
// The markup is React's: `<!-- -->` keeps apart two texts that the HTML parser would merge, a
// Suspense boundary is `<!--$-->content<!--/$-->`, and one whose content could not be rendered is
// `<!--$!--><template></template>fallback<!--/$-->`, which tells the client to render the content.
import { ELEMENT, PORTAL, Fragment, Suspense, Activity, RECOVERABLE } from './element.js'
import { BAD_NAME, BOOLEAN, NON_DIMENSIONAL, S, SVG_KEBAB, hoistable, isResource, resourceKey, resourceProps, toValue, urlValue } from './dom.js'
import { readThenable, serverRender, serverScope, thenables, type Fiber } from './core.js'
import { DEV_ } from './env.js'
import { componentStack } from './dev.js'
//
// `renderToReadableStream` waits for data. What suspends becomes a task that is run again when its
// promise settles, writing into a segment of its own (an `Out` inside an `Out`). Everything outside
// of a Suspense boundary is the shell, which is sent first and complete. A boundary whose content
// is not ready by then is sent as its fallback between two processing instructions,
// `<?start name="B:0">fallback<?end>`, and its content follows later in the same response as
// `<template for="B:0"><!--$-->content<!--/$--></template>`. The HTML parser of the browser puts
// that in place of the fallback (Declarative Partial Updates), so no script is involved.
import type { ErrorInfo, ReactFormState, ReactNode } from './types.js'

/** This module's own copy of the flag: see env.ts. */
const DEV = DEV_

/**
 * The HTML written so far: `p`, then `h`. `p` alternates a string and what was not ready when the
 * string ended: a segment or a boundary. `t`: it ends with a text, which the next text has to be
 * kept apart from. `b`: the boundary whose content this is part of, null for the shell.
 */
interface Out {
  h: string
  t: boolean
  p: (string | Out | Boundary)[]
  b: Boundary | null
  /** For a segment: the segment that ends where this one starts. */
  a?: Out | null
  /** For a segment: a text follows it, so one that it ends with has to be kept apart from that. */
  sep?: boolean
  /** For the segment of a task: the task. */
  w?: Task
  /**
   * For `resume`: a place in the content of a postponed boundary that the prerender had not got to,
   * which is all that is rendered of that content now. `[id, z]`, and whether it is rendered.
   */
  y?: [id: string, z: number, kind: string, done?: boolean]
}
/** A Suspense boundary that is streamed. `s`: 0 waiting, 1 content ready, 2 failed. `n`: tasks left. */
interface Boundary {
  id: number
  s: number
  n: number
  /** The client has its fallback, so the content has to be sent as a patch. */
  sent: boolean
  o: Out
  /** The fallback. */
  f: Out
  /** Where it is in the tree, as `useId` numbers it: what `resume` finds it by. */
  k: [id: string, z: number]
  /**
   * For `resume`: its content was sent before, and is rendered again only to get to the boundaries in
   * it that were postponed. Nothing of it is sent.
   */
  d?: boolean
  /** Called once its content is rendered. */
  m?: () => void
  /** When it failed: the digest that `onError` returned, written for the client. '' for `browser()`. */
  g?: string
  /** The boundary whose fallback it is in, if any (see `fb`). */
  u?: Boundary
}
/** Something that suspended, to be rendered into `o` when its promise settles. */
interface Task {
  /** `list` for what is rendered into the root, `node` for a child. */
  f: typeof node
  c: any
  parent: Fiber | null
  h: Host
  o: Out
  id: string
  z: number
  /** Development: the elements that it is in. */
  t: Trail | null
  /** The thenables that the component read before it suspended, for its next try. */
  u?: any[]
  /** The boundary whose fallback it is in, if any (see `fb`). */
  k?: Boundary
  /** It was given up (see `less`). */
  g?: 1
}
interface Request {
  /** The shell. */
  o: Out
  /** Tasks left in the shell. */
  n: number
  ids: number
  prefix: string
  /** Tasks whose promise has settled. */
  pinged: Task[]
  /** Tasks that have not been run yet: what an abort tells `onError` about. */
  waits: Set<Task>
  /** Boundaries that became ready after their fallback was sent. */
  q: Boundary[]
  /** 0 rendering the shell, 1 streaming, 2 ended: finished, failed or aborted. */
  s: number
  work: () => void
  /** Leaves `b` to the client, for the error `e`. */
  fail: (b: Boundary, e: unknown, info: ErrorInfo) => void
  fatal: (e: unknown, info: ErrorInfo) => void
  /** What it has for the head. */
  c: Head
  /** `prerender`: nothing is sent before everything is ready, and what is not ready then is postponed. */
  pre?: boolean
  /** `resume`: the boundaries that were postponed, `[id, z, number]`, and those of them that it has got to. */
  rp?: Postponed[]
  seen?: Set<Postponed>
  /** `resume`: the places in postponed boundaries that the prerender had not got to, by `id,z`. */
  ry?: Map<string, { o: Out; b: Boundary }>
  /** `resume`: where what is rendered again, and not sent, puts what it has for the head. */
  x?: Head
  /** The `nonce` of styles. */
  st?: string
  /**
   * `onHeaders`, until it is called: the `Link` headers of the connections, the fonts and the images
   * of a high priority (which are then not written into the HTML), and how much more fits.
   */
  hd?: { l: string[]; n: number } | null
  /** The keys of what went into the headers. */
  hk: string[]
  /** See `forms`. */
  fm: [string, number]
  /** The `formState` option. */
  fs?: ReactFormState | null
}
/** A boundary that was sent as its fallback, and waits for its content: where it is in the tree, and its number. */
type Postponed = [id: string, z: number, n: number, s?: Skeleton | null]
/**
 * What a prerender had of the content of a boundary that it postponed: HTML, with a place between
 * each two strings that it had not got to, `[id, z, a text is before it, a text follows it]`.
 */
type Skeleton = [h: string[], w: [id: string, z: number, t: number, sep: number, kind: string][]]
/** What is at a place, which has to be the same when `resume` gets to it: the type and the key of an element. */
const kindOf = (c: any): string =>
  c && c.$$typeof === ELEMENT ? (typeof c.type === 'string' ? c.type : c.type?.displayName || c.type?.name || '?') + '#' + c.key : c && typeof c.then === 'function' ? 'then' : typeof c
/** The stream that is rendering now. */
let req: Request | null = null
/**
 * Which stream what runs now is for, as React keeps track of it: an `AsyncLocalStorage`, where
 * the runtime has one, that each task of a stream runs in. What a task starts, such as the reading
 * of a payload of Server Components, is then known to be that stream's when it goes on later.
 */
let als: any
try {
  const G: any = globalThis
  als = new (G.AsyncLocalStorage || G.process.getBuiltinModule('node:async_hooks').AsyncLocalStorage)()
} catch {}

// What is rendered anywhere and written into the <head>: see dom.ts. It is collected while the
// rest is rendered, and written where the `<head>` starts, or in front of everything when there
// is none. Once that is sent, what the content of a boundary turns out to have for the head is
// sent in front of that content: a browser takes a stylesheet from anywhere, and the client finds
// a title, meta or link wherever it is. The order is that of React: the encoding and the viewport, connections and what is loaded
// first (fonts, images of a high priority), stylesheets by precedence, scripts, other preloads,
// and then each title, meta and link.
interface Head {
  /** The keys of the resources that it has. */
  k: Set<string>
  /**
   * The HTML of the resources but the stylesheets: 0 connections, 1 fonts, 2 images of a high
   * priority, 3 the import map and the preloads of the scripts that start the client, 4 scripts,
   * 5 preloads.
   */
  b: string[]
  /** The `<meta>` of the encoding and of the viewport, which are first of all. */
  f: Out
  /** Every other title, meta and link. */
  e: Out
  /** The stylesheets of each precedence: `l` the HTML of the links, `p` their props, `h` and `c` the `href` and the rules of each `<style>`, which are written as one. */
  s: Map<string, { l: string; p: any[]; h: string[]; c: Out }>
  /** Where it is written, when a `<head>` is rendered. */
  o?: Out
  /** The start of the `<html>`, where a `<head>` goes when none is rendered. */
  n?: Out
  /** How many images are preloaded with a high priority. */
  i: number
}
/** What collects for the head now. */
let head: Head | null = null
/** How many fallbacks are being rendered, one inside the other: their titles, metas and links are not written. (Those of content that turns out not to be ready are, as in React.) */
let fallbacks = 0
/**
 * The boundary whose fallback is being rendered, innermost, in a stream. As in React, what waits in
 * a fallback is given up once the content of its boundary is ready (see `less`).
 */
let fb: Boundary | undefined
const newHead = (): Head => ({ k: new Set(), b: ['', '', '', '', '', ''], s: new Map(), f: out(null), e: out(null), i: 0 })
/** The HTML of what is collected, which is then collected anew. */
/** Writes what is collected into the `<head>`, or into one at the start of the `<html>`, once the shell is done; what is left to put in front of everything. */
const placeHead = (c: Head, r: Request | null) => {
  const first = headHtml(c, r)
  const p = c.o || c.n
  return p ? ((p.h = p === c.o ? first : '<head>' + first + '</head>'), '') : first
}
const headHtml = (c: Head, r: Request | null) => {
  const st = r && r.st
  const sheets = [...c.s].map(([p, g]) => g.l + (g.h.length ? '<style' + (st ? ' nonce="' + escape(st) + '"' : '') + ' data-precedence="' + escape(p) + '" data-href="' + escape(g.h.join(' ')) + '">' + g.c.h + '</style>' : ''))
  const s = html(r!, c.f) + c.b.slice(0, 3).join('') + sheets.join('') + c.b.slice(3).join('') + html(r!, c.e)
  Object.assign(c, newHead(), { k: c.k })
  return s
}

// The order that React writes the attributes in of what `preload` and the like ask for, whatever
// the order of the options. What is not listed comes first, as it is given: `rel`, `href`, `src`.
const LINK_ORDER = ['as', 'data-precedence', 'crossOrigin', 'integrity', 'nonce', 'type', 'fetchPriority', 'referrerPolicy', 'imageSrcSet', 'imageSizes', 'media']
const SCRIPT_ORDER = ['crossOrigin', 'integrity', 'fetchPriority', 'nonce']

/**
 * A resource that is rendered, or with `api`, that `preload` and the like ask for. `img`: the
 * preload of an image that is rendered, which has a high priority when it is one of the first ten.
 */
const collect = (S.rs = (type: string, props: any, api?: any, img?: any): boolean => {
  const c = head
  if (!c && api) {
    // Asked for while nothing renders: by the payload of Server Components that a stream renders,
    // as it arrives. It is the stream's that started to read it; where that is not known, it is
    // left out, as in React.
    const r = als && als.getStore()
    if (r) {
      const saved = req
      req = r
      head = r.c
      try {
        return collect(type, props, api)
      } finally {
        req = saved
        head = null
      }
    }
  }
  const key = resourceKey(type, props)
  if (!c || c.k.has(key)) return !!c
  c.k.add(key)
  const o = out(null)
  const { precedence, rel, as } = props
  if (precedence != null) {
    let g = c.s.get(precedence)
    if (!g) c.s.set(precedence, (g = { l: '', p: [], h: [], c: out(null) }))
    if (type === 'style') {
      // As in React, rules are only sent with the nonce of the render, if it has one.
      const st = req && req.st
      if (DEV && process.env.NODE_ENV !== 'production' && (st ? st !== props.nonce : props.nonce))
        console.error(
          `React encountered a style tag with \`precedence\` "${precedence}" and \`nonce\` "${props.nonce}". When React manages style rules using \`precedence\` it will ` +
            (st ? `only include rules if the nonce matches the style nonce "${st}" that was included with this render.` : 'only include a nonce attributes if you also provide the same style nonce value as a render option.'),
        )
      if (st && st !== props.nonce) return true
      g.h.push(props.href)
      list(g.c, props.children, null, STYLE, '', 0)
      return true
    }
    o.h = g.l
    g.p.push(props)
  }
  let p = resourceProps(type, props)
  if (api) {
    const order = type === 'script' ? SCRIPT_ORDER : LINK_ORDER
    p = Object.fromEntries(Object.entries(p).sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0])))
  }
  // As in React, what `prefetchDNS`, `preconnect` and `preload` ask for of a font or an image of a
  // high priority, and the preload of a rendered image, go into the `Link` header while it has room.
  const hd = req && req.hd
  if (hd && (api || img)) {
    const k =
      /^(dns|preco)/.test(rel) ? 0
      : rel !== 'preload' ? -1
      : as === 'font' ? 1
      : as === 'image' && typeof props.imageSrcSet !== 'string' && (img ? props.fetchPriority === 'high' || hd.l[2].length < 500 : props.fetchPriority === 'high') ? 2
      : -1
    if (k >= 0 && hd.n > 0) {
      const h = linkHeader(props.href, rel, k && as, img || p)
      if ((hd.n -= h.length + 2) >= 0) {
        hd.l[k] += (hd.l[k] && ', ') + h
        req!.hk.push(key)
        return true
      }
    }
  }
  host(o, type, p, null, ROOT, '', 0)
  if (precedence != null) c.s.get(precedence)!.l = o.h
  else c.b[type === 'script' ? 4 : /^(dns|preco)/.test(rel) ? 0 : as === 'font' ? 1 : as === 'image' && (props.fetchPriority === 'high' || (img && c.i < 10)) ? (c.i++, 2) : 5] += o.h
  return true
})
/** An entry of a `Link` header: `<href>; rel=…`, with `as` and the string values of `params`. */
const linkHeader = (href: string, rel: string, as: any, params: any) => {
  const pc = (m: string) => '%' + m.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')
  const q = (v: string) => '"' + v.replace(/["';,\n\r]/g, pc) + '"'
  let h = '<' + ('' + href).replace(/[<>\n\r]/g, pc) + '>; rel=' + rel + (as ? '; as=' + q(as) : '')
  for (const k in params) if (typeof params[k] === 'string' && LINK_ORDER.indexOf(k) > 1) h += '; ' + k.toLowerCase() + '=' + q(params[k])
  return h
}
// `browser()`: `use` of it throws an error that leaves the nearest Suspense boundary to the client,
// which is told with its digest, '', not to report it. It goes to `onBrowserBailout`, not `onError`.
const BAILED = 'The reason for browser-only rendering could not be determined because its initializer threw.'
const recoverable = (S.rc = (x: any) => {
  const r = x._reason
  let c = r
  if (typeof r === 'function')
    try {
      c = r()
    } catch {
      c = BAILED
    }
  const e = Error('Browser-only rendering was requested by `browser()`.', r === undefined ? undefined : { cause: c })
  Object.defineProperty(e, RECOVERABLE, { value: true })
  return e
})
const isBailout = (e: any) => !!e && e[RECOVERABLE] === true
/** What a bailout outside of a Suspense boundary fails the render with: a new error, with the same cause and stack. */
const asFatal = (e: any) => {
  const f = Error("The server render could not complete because client rendering was requested outside a Suspense boundary. See this error's cause for additional details.", 'cause' in e ? { cause: e.cause } : undefined)
  const s = e.stack
  const i = s ? s.indexOf('\n') : -1
  f.stack = s === undefined ? s : f.name + ': ' + f.message + (i < 0 ? '' : s.slice(i))
  return f
}
/** What `onError` returned: a digest for the client, which is not ''. */
const digest = (v: unknown) => (typeof v === 'string' && v ? v : undefined)
/** The start of a boundary that the client renders, with the digest of the error. */
const errored = (g?: string) => '<!--$!--><template' + (g != null ? ' data-dgst="' + escape(g) + '"' : '') + '></template>'

/** Renders `fallback`, whose titles, metas and links are not for the head. */
const fallback: typeof list = (...args) => {
  fallbacks++
  try {
    list(...args)
  } finally {
    fallbacks--
  }
}
/** `renderToStaticMarkup` is rendering: nothing is written that only a client needs. */
let plain = false

// Development: the component stack of an error. `trail` is the element that is being rendered,
// and through `parent` the ones that it is in. An element is taken off when it is done, not when
// something is thrown in it: whoever catches that finds where it was thrown, and puts `trail` back.
interface Trail {
  /** 1 for a host element. */
  tag_: number
  type_: any
  parent_: Trail | null
}
let trail: Trail | null = null
/** What `onError` is told with an error that was thrown just now. */
const thrownAt = (): ErrorInfo => ({ componentStack: DEV && process.env.NODE_ENV !== 'production' ? componentStack(trail, 1) : '' })

const out = (b: Boundary | null, t = false): Out => ({ h: '', t, p: [], b })
/**
 * What an element gets from the host elements around it. `svg`: it is an SVG element.
 * `sel`: the values of the enclosing select, when it has a value. `raw`: how text is written, see `RAW`.
 * `math`: it is in MathML.
 */
interface Host {
  svg: boolean
  sel: string[] | null
  raw: number
  math: boolean
  /**
   * 1: in a `<picture>`, where an image is not preloaded. 2: in a `<noscript>`, where nothing is preloaded,
   * hoisted or made a resource either, as in React.
   */
  pic: number
}
/**
 * Elements whose content is text only, so that a comment between two texts would be shown as text.
 * 1: escaped as usual. 2, 3: not escaped at all, only kept from closing the element.
 */
const RAW: Record<string, number | undefined> = { title: 1, script: 2, style: 3 }
const ROOT: Host = { svg: false, sel: null, raw: 0, math: false, pic: 0 }
/** Inside of a `<style>`. */
const STYLE: Host = { ...ROOT, raw: 3 }

const isArray = Array.isArray

// Where an element is in the tree, for `useId`: `id` and `z` (see `useId` in core.ts). It has to be
// what the client finds when it hydrates, so the tree is numbered as the reconciler of the client
// builds it: `list` renders the children of one fiber, and `node` one of them.
/** The id of child `i` of the fiber at `id` and `z`. */
const at = (id: string, z: number, i: number) => (i ? id + (z || '') + 'x' + i.toString(32) + 'x' : id)

const VOID = /^(?:area|base|br|col|embed|hr|img|input|keygen|link|meta|param|source|track|wbr)$/
const TAG = /^[a-zA-Z][\w:.-]*$/
const SKIP = /^(?:children|key|ref|dangerouslySetInnerHTML|innerHTML|defaultValue|defaultChecked|suppress\w+Warning)$/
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

/** What a form, or the button that submits it, says about how it is sent: not written when its action is a function. */
const FORM_HOW = /^(?:encType|method|target)$/
const SUBMIT_HOW = /^(?:name|formEncType|formMethod|formTarget)$/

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
  if (v == null || t === 'function' || t === 'symbol' || SKIP.test(k) || BAD_NAME.test(k) || (!custom && /^on./i.test(k))) return ''
  if (k === 'style') {
    if (!(v = t === 'string' ? v : css(v))) return ''
  } else if (!custom && BOOLEAN.test(k)) {
    if (!v) return ''
    if (k !== 'hidden' || t !== 'string') v = '' // hidden="until-found"
  } else if (t === 'boolean') {
    if (STRINGY.test(k) || k[4] === '-') v = '' + v
    // As in React, an attribute that it does not know as a boolean one is left out.
    else if (!v || !(custom || /^(?:capture|download)$/.test(k))) return ''
    else v = ''
  } else if (custom && t === 'object') return '' // a property of the element, which the client sets
  const name =
    (!custom || k === 'className' ? ALIAS.get(k) : '') ||
    (svg ? (SVG_KEBAB.test(k) ? k.replace(/[A-Z0-9]/g, '-$&').toLowerCase() : k.replace(/^(xlink|xmlns|xml)([A-Z])/, (_, p, c) => p + ':' + c.toLowerCase())) : k)
  return ' ' + name + '="' + escape('' + v) + '"'
}

/** As React does, an image that is not lazy is preloaded from the head, unless its address is in it (`data:`) or it is of a low priority. */
const preloadImage = ({ src, srcSet, sizes, loading, crossOrigin: x, integrity, nonce, type, fetchPriority, referrerPolicy }: any) => {
  const ok = (a: any) => a == null || (typeof a === 'string' && !/^data:/i.test(a))
  if (loading !== 'lazy' && (src || srcSet) && ok(src) && ok(srcSet) && fetchPriority !== 'low') {
    const crossOrigin = typeof x === 'string' ? (x === 'use-credentials' ? x : '') : undefined
    const imageSizes = typeof sizes === 'string' ? sizes : undefined
    // `img`: what its entry in the `Link` header has, which is its nonce too.
    collect('link', { rel: 'preload', as: 'image', href: srcSet ? undefined : src, imageSrcSet: srcSet, imageSizes, crossOrigin, integrity, type, fetchPriority, referrerPolicy }, 0, {
      imageSizes,
      crossOrigin,
      integrity,
      nonce,
      type,
      fetchPriority,
      referrerPolicy,
    })
  }
}

/** Where the hidden inputs of the actions of forms get their names from: a prefix, and how many there have been. */
let forms: [string, number] = ['', 0]

/** What the hook of a `useActionState` has, on the server: whether `formState` is for it. */
const MATCH = {}
const NOT = {}
S.as = (action, initial, permalink, f, h) => {
  // Which one it is of the component: its key, if it has no permalink, says so.
  let n = 0
  for (let x = f.state_; x !== h; x = x.n) if (x.s === MATCH || x.s === NOT) n++
  h.s = NOT
  const fs = req && req.fs
  let state = initial
  let key: string | undefined
  const keyOf = () => (key ||= permalink !== undefined ? 'p' + permalink : 'k' + f.node_ + '_' + (f.index_ || 0) + '_' + n)
  // As in React: the state that a Server Action gave back is for this one when it is the same
  // action, and the same place in the tree or the same permalink.
  if (typeof action.$$FORM_ACTION === 'function' && fs && typeof action.$$IS_SIGNATURE_EQUAL === 'function' && action.$$IS_SIGNATURE_EQUAL(fs[2], fs[3]) && fs[1] === keyOf()) {
    h.s = MATCH
    state = fs[0]
  }
  const bound = action.bind(null, state)
  const run: any = (payload: any) => {
    bound(payload)
  }
  // The browser sends it with the key, and to the permalink.
  if (typeof action.$$FORM_ACTION === 'function' && typeof bound.$$FORM_ACTION === 'function')
    run.$$FORM_ACTION = (prefix: string) => {
      const m = bound.$$FORM_ACTION(prefix)
      if (permalink !== undefined) m.action = permalink + ''
      if (m.data) m.data.append('$ACTION_KEY', keyOf())
      return m
    }
  return [state, run, false]
}
const hiddenInput = (name: string, value?: string) => '<input type="hidden"' + attr('name', name, false, false) + attr('value', value, false, false) + '/>'

/** How the browser sends a Server Action by itself, as `$$FORM_ACTION` says, or nothing when that fails: then the client does. */
function fields(fn: any): any {
  if (typeof fn.$$FORM_ACTION === 'function')
    try {
      const f = fn.$$FORM_ACTION(forms[0] + forms[1]++)
      if (f && f.data)
        f.data.forEach((v: any) => {
          if (typeof v !== 'string') throw Error('File/Blob fields are not yet supported in progressive forms. Will fallback to client hydration.')
        })
      return f
    } catch (e: any) {
      if (e && typeof e.then === 'function') throw e
      if (DEV && process.env.NODE_ENV !== 'production') console.error('Failed to serialize an action for progressive enhancement:\n%s', e)
    }
}

/** The text that is the value of an option without a `value`. */
const textOf = (c: any): string => (isArray(c) ? c.map(textOf).join('') : c == null || typeof c === 'boolean' || typeof c === 'object' ? '' : '' + c)

function text(o: Out, s: string, raw: number) {
  if (raw > 1) {
    // As React does: `</script>` in a script becomes `</script>`, and `</style>` in a style `</\73 tyle>`.
    const [name, lower, upper] = raw > 2 ? ['tyle', '\\73 ', '\\53 '] : ['cript', '\\u0073', '\\u0053']
    o.h += s.replace(RegExp('(</?)(s)(?=' + name + ')', 'gi'), (_, lt, c) => lt + (c === 's' ? lower : upper))
  } else {
    if (o.t && !raw && !plain) o.h += '<!-- -->'
    const before = raw ? null : segmentBefore(o)
    if (before) before.sep = true
    o.h += escape(s)
    o.t = true
  }
}

function host(o: Out, type: string, props: any, parent: Fiber | null, h: Host, id: string, z: number) {
  if (!TAG.test(type)) throw Error('Invalid tag: ' + type)
  const svg = h.svg || type === 'svg'
  const custom = !svg && type.includes('-')
  const input = type === 'input'
  const control = input || type === 'textarea' || type === 'select'
  // As on the client: `value` wins over `defaultValue`, and both end up in the same place.
  const value = control ? (props.value ?? props.defaultValue) : null
  const option = type === 'option'
  let html = '<' + type
  // An action that is a function is run by the client. Until that has taken the form over, the
  // browser must not send it anywhere, so it gets what React writes: an address that only throws.
  // What says how to send it is left out, as in React.
  const action = type === 'form' ? 'action' : input || type === 'button' ? 'formAction' : ''
  const form = type === 'form'
  const acts = action && typeof props[action] === 'function'
  // A Server Action says what the browser sends instead (`$$FORM_ACTION`): where, and the fields
  // that the hidden inputs carry. Then the form works before the client has taken it over.
  const sa = acts && fields(props[action])
  for (const k in props)
    if (!(control && k === 'value') && !(input && k === 'checked') && !(option && k === 'selected') && !(acts && (form ? FORM_HOW : SUBMIT_HOW).test(k)))
      html += attr(k, custom ? props[k] : urlValue(type, k, props[k]), svg, custom)
  if (sa) {
    if (!form) html += attr('name', sa.name, false, false)
    html += attr(action, urlValue(type, action, sa.action || ''), false, false)
    for (const k of ['encType', 'method', 'target']) html += attr(form ? k : 'form' + k[0].toUpperCase() + k.slice(1), sa[k], false, false)
  }
  else if (acts) html += attr(action, "javascript:throw new Error('React form unexpectedly submitted.')", false, false)
  const hidden = sa ? (form && sa.name == null ? '' : (form ? hiddenInput(sa.name) : '') + (sa.data ? [...sa.data].map(([k, v]) => hiddenInput(k, v)).join('') : '')) : ''
  if (type === 'img' && !h.pic) preloadImage(props)
  if (input) {
    if (props.checked ?? props.defaultChecked) html += ' checked=""'
    html += attr('value', value, false, false)
  }
  // The value of the select decides, when it has one.
  if (option && (h.sel ? h.sel.includes('' + toValue(props.value ?? textOf(props.children))) : props.selected)) html += ' selected=""'

  const inner = props.dangerouslySetInnerHTML
  const kids = inner ? null : props.children
  o.t = false
  if (VOID.test(type)) {
    if (inner || kids != null) throw Error(`<${type}> is a void element: it cannot have children`)
    o.h += html + '/>' + hidden
    return
  }
  o.h += html + '>' + hidden
  // What is collected for the head is written here, once it is all known. As in React, an `<html>`
  // that turns out to have no `<head>` gets one, right at its start (`n`).
  if (head && !head.o) type === 'head' ? hole(o, (head.o = out(o.b))) : type === 'html' && hole(o, (head.n = out(o.b)))
  const start = o.h.length
  const parts = o.p.length
  if (type === 'textarea') o.h += escape('' + toValue(value ?? textOf(kids)))
  else if (inner) o.h += inner.__html ?? ''
  else {
    const sel = type === 'select' ? (value == null ? null : (isArray(value) ? value : [value]).map((v) => '' + toValue(v))) : h.sel
    const inSvg = svg && type !== 'foreignObject'
    const raw = RAW[type] || 0
    const math = h.math || type === 'math'
    const pic = type === 'noscript' ? 2 : h.pic || +(type === 'picture')
    list(o, kids, parent, inSvg === h.svg && sel === h.sel && raw === h.raw && math === h.math && pic === h.pic ? h : { svg: inSvg, sel, raw, math, pic }, id, z)
  }
  // An HTML parser drops a newline at the very start of these elements.
  if (/^(?:pre|listing|textarea)$/.test(type)) {
    // The start is in `p` when something inside the element suspended.
    const s = o.p.length > parts ? (o.p[parts] as string) : o.h
    if (s[start] === '\n') {
      const fixed = s.slice(0, start) + '\n' + s.slice(start)
      if (o.p.length > parts) o.p[parts] = fixed
      else o.h = fixed
    }
  }
  o.h += '</' + type + '>'
  o.t = false
}

/** The segment that ends where `o` ends now, if there is one. */
const segmentBefore = (o: Out): Out | null | undefined => {
  const last = o.p[o.p.length - 1] as Out | Boundary | undefined
  return o.h ? null : last ? ('p' in last ? last : null) : o.a
}
/** Whether what is before the end of `o` is a text, once everything is rendered. */
const endsWithText = (o: Out): boolean => {
  const before = segmentBefore(o)
  return before ? endsWithText(before) : o.t
}

/** Leaves a place in `o` for what is not ready. */
function hole(o: Out, x: Out | Boundary) {
  o.p.push(o.h, x)
  o.h = ''
  o.t = false
}

/** How many elements deep `node` is, in the task that it renders. */
let depth = 0

/** The thenables of the component that a task renders again, which it starts with. */
let tried: any[] | undefined

/**
 * When `e` is a promise thrown while a stream renders `c`: makes a task that renders `c` into a
 * segment of `o` once the promise settles, and returns true.
 */
function defer(o: Out, c: any, parent: Fiber | null, h: Host, id: string, z: number, e: any, u?: any[]): boolean {
  const r = req
  if (!r || !e || typeof e.then !== 'function') return false
  // The task renders `c` again, which is the last of the trail when it is an element.
  const task: Task = { f: node, c, parent, h, o: out(o.b, o.t), id, z, t: trail && c.$$typeof === ELEMENT ? trail.parent_ : trail, u, k: fb }
  task.o.a = segmentBefore(o)
  task.o.w = task
  hole(o, task.o)
  r.waits.add(task)
  if (o.b) o.b.n++
  else r.n++
  const ping = () => {
    r.pinged.push(task) === 1 && queueMicrotask(r.work)
  }
  e.then(ping, ping)
  return true
}

/** A boundary of a stream: its content may come later than what is around it. */
function streamed(r: Request, o: Out, props: any, parent: Fiber | null, h: Host, id: string, z: number) {
  // The content of a patch is parsed as HTML, whatever it replaces: text in a <title> is not markup,
  // and an SVG or MathML element would become an HTML element. There, the boundary is only content
  // that the parent waits for.
  if (h.raw || h.svg || h.math) {
    if (!h.raw) o.h += '<!--$-->'
    list(o, props.children, parent, h, id, z + 1)
    if (!h.raw) o.h += '<!--/$-->'
    o.t = false
    return
  }
  // `resume` renders again what was sent, to get to the boundaries that were postponed. One of those
  // is sent now as a patch of the fallback that the client has; any other is rendered as if it was
  // in the shell, and its fallback not at all.
  const again = replayed(r, o)
  const was = again ? r.rp!.find((x) => x[0] === id && x[1] === z) : undefined
  if (was && was[3]) return skeleton(r, o, was, was[3], props, parent, h, id, z)
  const b: Boundary = { id: was ? was[2] : again ? -1 : r.ids++, s: 0, n: 0, sent: !!was, f: out(o.b), o: null!, k: [id, z], d: again && !was, u: fb }
  b.o = out(b)
  hole(o, b)
  const up = trail
  const savedHead = head
  if (was) {
    r.seen!.add(was)
    head = r.c
  }
  try {
    list(b.o, props.children, parent, h, id, z + 1)
    if (!b.n) {
      b.s = 1
      if (b.sent) r.q.push(b)
    }
  } catch (e) {
    r.fail(b, e, thrownAt())
    trail = up
  } finally {
    head = savedHead
  }
  // The fallback belongs to what is around the boundary: that waits for it, and gets its errors.
  if (b.s !== 1 && !again) {
    const up = fb
    fb = b
    try {
      fallback(b.f, props.fallback, parent, h, at(id, z, 1), 0)
    } finally {
      fb = up
    }
  }
}

/**
 * `resume` of a boundary whose content the prerender had in part: what it had is sent as it was, and
 * only the places that it had not got to are rendered. The content is rendered again to get to
 * those, as what was sent is, into a boundary that is not sent.
 */
function skeleton(r: Request, o: Out, was: Postponed, [hs, ws]: Skeleton, props: any, parent: Fiber | null, h: Host, id: string, z: number) {
  r.seen!.add(was)
  const b: Boundary = { id: was[2], s: 0, n: ws.length, sent: true, f: out(o.b), o: null!, k: [id, z] }
  b.o = out(b)
  let prev: Out | null = null
  ws.forEach(([wid, wz, t, sep, kind], i) => {
    const x = out(b, !!t)
    x.y = [wid, wz, kind]
    x.sep = !!sep
    if (!hs[i] && prev) x.a = prev
    b.o.p.push(hs[i], x)
    r.ry!.set(wid + ',' + wz, { o: x, b })
    prev = x
  })
  b.o.h = hs[ws.length]
  hole(o, b)
  const d: Boundary = { id: -1, s: 0, n: 0, sent: false, f: out(o.b), o: null!, k: [id, z], d: true }
  d.o = out(d)
  hole(o, d)
  // Once the content is rendered again, each place should have been got to: when the tree is not
  // what was prerendered, the client renders the content.
  d.m = () => {
    if (b.s || !b.o.p.some((x) => typeof x !== 'string' && 'p' in x && !x.y![3])) return
    r.fail(b, Error("Couldn't find all resumable slots by key/index during replaying. The tree doesn't match so the client renders this boundary."), { componentStack: '' })
  }
  const up = trail
  const savedHead = head
  head = r.x!
  try {
    list(d.o, props.children, parent, h, id, z + 1)
    if (!d.n) {
      d.s = 1
      d.m()
    }
  } catch (e) {
    d.s = 2
    r.fail(b, e, thrownAt())
    trail = up
  } finally {
    head = savedHead
  }
}

/** A boundary has one thing less to wait for. */
function less(r: Request, b: Boundary) {
  if (!--b.n && !b.s) {
    b.s = 1
    if (b.sent) r.q.push(b)
    b.m?.()
    // What waits in its fallback is given up: what is around the boundary does not wait for it
    // any more. (A boundary inside of that fallback is given up with it.)
    for (const t of r.waits)
      if (inFallback(t.k, b)) {
        r.waits.delete(t)
        t.g = 1
        if (!t.o.b) r.n--
        else if (!inFallback(t.o.b, b)) less(r, t.o.b)
      }
  }
}
/** Whether `x` is in the fallback of `b`: `x` is `b` itself, or a boundary there, or the boundary of a fallback there. */
const inFallback = (x: Boundary | undefined, b: Boundary): boolean => !!x && (x === b || inFallback(x.u, b))

/** For `resume`: what is rendered into `o` was sent before, so it is rendered again and not sent. */
const replayed = (r: Request, o: Out) => !!r.rp && (!o.b || !!o.b.d)

/**
 * Whether the place at `id` and `z` is that of a boundary at `bid` and `bz`, or has it inside. A child
 * is at the same `id` and a greater `z`, or at an `id` that goes on with the `z` of the place that it
 * branches off from (see `at`).
 */
function holds(id: string, z: number, bid: string, bz: number) {
  if (bid === id) return bz >= z
  const m = bid.startsWith(id) && /^(\d*)x/.exec(bid.slice(id.length))
  return !!m && +m[1] >= z
}

// On the client, the content of a boundary is the only child of a fiber that is child 0 of the
// boundary, and the fallback the only child of child 1.
function suspense(o: Out, props: any, parent: Fiber | null, h: Host, id: string, z: number) {
  if (req) return streamed(req, o, props, parent, h, id, z)
  const content = out(null)
  const up = trail
  try {
    list(content, props.children, parent, h, id, z + 1)
    if (!plain) o.h += '<!--$-->'
  } catch (e) {
    trail = up
    // The content suspended or threw. Either way the client renders it, and reports the error if
    // it fails there too. An error in the fallback goes to the boundary above.
    content.h = ''
    fallback(content, props.fallback, parent, h, at(id, z, 1), 0)
    if (!plain) o.h += errored(isBailout(e) ? '' : undefined)
  }
  o.h += content.h + (plain ? '' : '<!--/$-->')
  o.t = false
}

/** The children of one fiber. As on the client, a fragment without a key stands for its children. */
function list(o: Out, c: any, parent: Fiber | null, h: Host, id: string, z: number): void {
  if (c && c.$$typeof === ELEMENT && c.type === Fragment && c.key === null) c = c.props.children
  if (isArray(c)) c.forEach((x, i) => node(o, x, parent, h, at(id, z, i), i ? 0 : z + 1))
  else node(o, c, parent, h, id, z + 1)
}

function node(o: Out, c: any, parent: Fiber | null, h: Host, id: string, z: number): void {
  // `resume` passes over what was sent and has no postponed boundary in it.
  const r = req
  if (r && replayed(r, o)) {
    const w = r.ry!.get(id + ',' + z)
    if (w && !w.o.y![3] && w.o.y![2] === kindOf(c)) {
      w.o.y![3] = true
      if (w.b.s) return
      const savedHead = head
      const up = trail
      head = r.c
      try {
        node(w.o, c, parent, h, id, z)
      } catch (e) {
        r.fail(w.b, e, thrownAt())
        trail = up
        return
      } finally {
        head = savedHead
      }
      return less(r, w.b)
    }
    if (!r.rp!.some((x) => holds(id, z, x[0], x[1]) || (!!x[3] && x[3][1].some((y) => holds(id, z, y[0], y[1]))))) return
  }
  const t = typeof c
  if (t === 'string' || t === 'number' || t === 'bigint') {
    if (c !== '') text(o, '' + c, h.raw)
  } else if (t === 'object' && c) {
    if (c.$$typeof === ELEMENT) {
      // As in React, a tree that is deeper than the stack has room for is rendered in parts, each by
      // a task of its own, with a stack of its own.
      if (depth > 199 && defer(o, c, parent, h, id, z, Promise.resolve())) return
      const d = depth++
      const el = c
      const { type, props } = c
      const up = trail
      if (DEV && process.env.NODE_ENV !== 'production') trail = { tag_: +(typeof type === 'string'), type_: type, parent_: up }
      if (typeof type === 'string') {
        const c = !h.svg && !h.math && h.pic < 2 && head
        if (c && isResource(type, props)) collect(type, props)
        else if (c && hoistable(type, props)) {
          if (!fallbacks) host(props.charSet != null || props.name === 'viewport' ? c.f : c.e, type, props, parent, h, id, z)
        } else {
          const n = o.h.length
          try {
            host(o, type, props, parent, h, id, z)
          } catch (e) {
            // The fields of a Server Action may not be ready (`$$FORM_ACTION` suspends), which is
            // before anything of the element is written.
            if (o.h.length !== n || !defer(o, el, parent, h, id, z, e)) throw e
          }
        }
      }
      else if (type === Suspense) suspense(o, props, parent, h, id, z)
      else if (type === Activity) {
        // What is hidden is left to the client, which renders it when it has nothing else to do.
        if (props.mode !== 'hidden') {
          if (!plain) o.h += '<!--&-->'
          o.t = false
          list(o, props.children, parent, h, id, z)
          if (!plain) o.h += '<!--/&-->'
          o.t = false
        }
      }
      else {
        let r
        const u = tried
        tried = undefined
        try {
          r = serverRender(type, props, parent, id, z, u)
        } catch (e) {
          if (!defer(o, c, parent, h, id, z, e, thenables())) throw e
        }
        if (r) {
          // With `formState`, a comment for each `useActionState` of the component, for the client
          // to find the one that the state is for.
          if (req && req.fs) for (let x = r[2].state_; x; x = x.n) if (x.s === MATCH || x.s === NOT) (o.h += x.s === MATCH ? '<!--F!-->' : '<!--F-->'), (o.t = false)
          list(o, r[0], r[1], h, id, z)
        }
      }
      trail = up
      depth = d
    } else if (c.$$typeof === PORTAL) throw Error('Portals cannot be rendered on the server')
    else if (typeof c.then === 'function' || c._init) {
      let v
      try {
        v = c._init ? c._init(c._payload) : readThenable(c)
      } catch (e) {
        if (defer(o, c, parent, h, id, z, e)) return
        throw e
      }
      node(o, v, parent, h, id, z)
    } else if (c[Symbol.iterator]) {
      // An array among the children is a fiber of its own.
      let i = 0
      for (const x of c) node(o, x, parent, h, at(id, z, i), i++ ? 0 : z + 1)
    } else throw Error('Objects are not valid as a child')
  }
}

export interface RenderToStringOptions {
  /** Starts the ids of `useId`, which have to be unique in the document. Letters, digits and `_ : . -`. */
  identifierPrefix?: string
}

/** The start of the ids of `useId`, which `hydrateRoot` has to be given the same prefix for. */
const ids = (prefix = '') => {
  if (/[^\w:.-]/.test(prefix)) throw Error('Invalid identifierPrefix: ' + prefix)
  return prefix + 'R_'
}

/**
 * Renders to an HTML string, synchronously. It does not wait for data: a Suspense boundary whose
 * content suspends (or throws) is rendered as its fallback, for the client to render the content.
 * Outside of a Suspense boundary, an error is thrown to the caller, and so is suspending.
 */
export function renderToString(children: ReactNode, options?: RenderToStringOptions): string {
  return sync(children, options, false)
}

/**
 * As `renderToString`, for HTML that no client takes over: an e-mail, a static page. It leaves out
 * what only `hydrateRoot` needs, which is the `<!-- -->` between two texts and the comments around
 * a Suspense boundary. The result cannot be hydrated.
 */
export function renderToStaticMarkup(children: ReactNode, options?: RenderToStringOptions): string {
  return sync(children, options, true)
}

function sync(children: ReactNode, options: RenderToStringOptions | undefined, isPlain: boolean): string {
  const o = out(null)
  const saved = req
  const savedPlain = plain
  const savedTrail = trail
  const savedHead = head
  const c = (head = newHead())
  const savedForms = forms
  const id = ids(options && options.identifierPrefix)
  req = null
  plain = isPlain
  trail = null
  forms = [(options && options.identifierPrefix) || '', 0]
  try {
    serverScope(() => list(o, children, null, ROOT, id, 0))
  } catch (e: any) {
    throw e && typeof e.then === 'function'
      ? Error('A component suspended outside of a Suspense boundary. renderToString does not wait for data: wrap the component in <Suspense>.')
      : e
  } finally {
    req = saved
    plain = savedPlain
    trail = savedTrail
    head = savedHead
    forms = savedForms
  }
  return placeHead(c, null) + html(null!, o)
}

// ---------------------------------------------------------------------------------------------
// Streaming
// ---------------------------------------------------------------------------------------------

export interface RenderToReadableStreamOptions {
  /** Starts the names of the boundaries and the ids of `useId`, which have to be unique in the document. Letters, digits and `_ : . -`. */
  identifierPrefix?: string
  /** Ends the render: what is still waiting keeps its fallback, and the stream is closed. */
  signal?: AbortSignal
  /**
   * Called with an error that leaves a boundary as its fallback, and with the one that fails the
   * render. In a development build, `errorInfo.componentStack` says where it was thrown. A string
   * that it returns is the `digest` of the error that the client reports for the boundary.
   */
  onError?: (error: unknown, errorInfo: ErrorInfo) => unknown
  /** Called, instead of `onError`, when `use(browser())` or an abort with it leaves a boundary to the client. */
  onBrowserBailout?: (error: unknown, errorInfo: ErrorInfo) => void
  /** The text of a `<script>` that is sent right after the shell, before the scripts below. */
  bootstrapScriptContent?: string
  /** Scripts that are sent right after the shell, as `<script async>`: where `hydrateRoot` is called. */
  bootstrapScripts?: (string | BootstrapScript)[]
  /** As `bootstrapScripts`, for `<script type="module">`. */
  bootstrapModules?: (string | BootstrapScript)[]
  /**
   * For a Content Security Policy: the `nonce` of these scripts, or `{ script, style }`. A
   * `<style precedence>` is sent with the `nonce` of `style`, and only when it has that nonce too.
   */
  nonce?: string | { script?: string; style?: string }
  /** Written as a `<script type="importmap">`, ahead of every script. */
  importMap?: { imports?: Record<string, string>; scopes?: Record<string, Record<string, string>>; integrity?: Record<string, string> }
  /** What the stream is put into, when that is not HTML: the namespace of SVG or of MathML. */
  namespaceURI?: string
  /**
   * Called once, early, with a `Link` header for what the page will need: connections, fonts,
   * images of a high priority and, when the shell is not ready yet, its stylesheets. What it has
   * is then not written into the HTML.
   */
  onHeaders?: (headers: Headers) => void
  /** How long the `Link` header may get. 2000 when left out. */
  maxHeadersLength?: number
  /**
   * What a Server Action that the browser sent by itself gave back (`decodeFormState` of the
   * server of Server Components): the `useActionState` that it is for starts with its state. The
   * same has to be given to `hydrateRoot`.
   */
  formState?: ReactFormState | null
}

export interface BootstrapScript {
  src: string
  integrity?: string
  crossOrigin?: string
}

export interface RiakutoReadableStream extends ReadableStream<Uint8Array> {
  /** Resolved when nothing is waiting for data any more. A stream that is first read then has no fallbacks. */
  allReady: Promise<void>
}

/** The HTML of `o`. A boundary that is still waiting is written as its fallback, and marked as sent. */
function html(r: Request, o: Out): string {
  let s = ''
  for (const x of o.p)
    if (typeof x === 'string') s += x
    else if ('p' in x) s += html(r, x) + (x.sep && endsWithText(x) ? '<!-- -->' : '')
    else if (x.s === 1) s += '<!--$-->' + html(r, x.o) + '<!--/$-->'
    // Failed, or the render ended before the client got its fallback: the client renders the content.
    else if (x.s || (r.s > 1 && !r.pre)) s += errored(x.g) + html(r, x.f) + '<!--/$-->'
    else {
      x.sent = true
      s += '<?start name="' + r.prefix + x.id.toString(32) + '">' + html(r, x.f) + '<?end>'
    }
  return s + o.h
}

/**
 * The boundaries that the client gets as their fallback and whose content is not ready: those of a
 * prerender that `resume` sends. Once `html` has written `o`, as `[id, z, number, what is ready of
 * the content]`; that is null when a boundary in the content has a fallback that is not ready.
 */
function postponed(r: Request, o: Out, found: Postponed[] = []): Postponed[] {
  for (const x of o.p)
    if (typeof x === 'string') continue
    else if ('p' in x) postponed(r, x, found)
    else if (x.d || x.s === 1) postponed(r, x.o, found)
    else if (x.s) postponed(r, x.f, found)
    else if (x.sent) {
      // As React does, what is ready of its content is kept, and `resume` renders only the rest.
      const k: Skeleton = [[''], []]
      const ok = skel(r, x.o, k)
      found.push([...x.k, x.id, ok ? k : null])
      if (ok) postponed(r, x.o, found)
    }
  return found
}

/** Whether `x` is a place that is not rendered yet: a task that waits, or one that `resume` has not got to. */
const notYet = (r: Request, x: Out) => (x.w && r.waits.has(x.w)) || (x.y && !x.y[3])

/**
 * Writes into `k` what is ready of `o`, and the places in it that are not. A boundary in it that is
 * still waiting is sent as its fallback, and is postponed too. False when that fallback is not ready.
 */
function skel(r: Request, o: Out, k: Skeleton): boolean {
  const [h, w] = k
  const add = (s: string) => (h[h.length - 1] += s)
  for (const x of o.p)
    if (typeof x === 'string') add(x)
    else if ('p' in x) {
      if (notYet(r, x)) {
        const [id, z, kind] = x.w ? [x.w.id, x.w.z, kindOf(x.w.c)] : x.y!
        // A text right in front of it: a segment before it that is ready, and ends with a text.
        const t = x.t || (!!h[h.length - 1] && !!x.a && !notYet(r, x.a) && endsWithText(x.a))
        w.push([id, z, +t, +!!x.sep, kind])
        h.push('')
        continue
      }
      if (!skel(r, x, k)) return false
      if (x.sep) {
        // What it ends with is not rendered yet: the place is kept apart from the text instead.
        let e: Out | null | undefined = x
        while (e && !notYet(r, e)) e = segmentBefore(e)
        if (e) w[w.length - 1][3] = 1
        else if (endsWithText(x)) add('<!-- -->')
      }
    } else if (x.s === 1) {
      add('<!--$-->')
      if (!skel(r, x.o, k)) return false
      add('<!--/$-->')
    } else if (waiting(x.f)) return false
    else if (x.s) add(errored(x.g) + html(r, x.f) + '<!--/$-->')
    else {
      x.sent = true
      add('<?start name="' + r.prefix + x.id.toString(32) + '">' + html(r, x.f) + '<?end>')
    }
  add(o.h)
  return true
}

/** Whether a boundary that the client gets (or has got) is still waiting. */
const waiting = (o: Out): boolean => o.p.some((x) => typeof x !== 'string' && ('p' in x ? waiting(x) : x.s ? waiting(x.s === 1 ? x.o : x.f) : true))

/**
 * Renders to a stream of HTML that waits for data. The promise is resolved when everything outside
 * of Suspense boundaries is rendered, and rejected when that fails. The content of a boundary that
 * is not ready when the stream is read is sent later, as a `<template for>` that the HTML parser
 * of the browser puts in place of the fallback (Declarative Partial Updates).
 */
export function renderToReadableStream(children: ReactNode, options: RenderToReadableStreamOptions = {}): Promise<RiakutoReadableStream> {
  return start(children, options)
}

/**
 * The stream of `renderToReadableStream`. With `pre`, the prelude of `prerender`, which is all sent
 * at once, when nothing is waiting or the render is aborted. With `rp`, the rest of a render that
 * a prerender postponed.
 */
function start(children: ReactNode, options: RenderToReadableStreamOptions, pre?: false, rp?: PostponedState): Promise<RiakutoReadableStream>
function start(children: ReactNode, options: RenderToReadableStreamOptions, pre: true, rp?: PostponedState): Promise<PrerenderResult>
function start(children: ReactNode, options: RenderToReadableStreamOptions, pre = false, rp?: PostponedState): Promise<any> {
  const { identifierPrefix = '', signal, onError = () => {}, onBrowserBailout = () => {}, bootstrapScriptContent, bootstrapScripts = [], bootstrapModules = [], nonce: n, importMap, namespaceURI = '', onHeaders, maxHeadersLength: m, formState } = options
  if (DEV && process.env.NODE_ENV !== 'production' && onHeaders && typeof m === 'number' && m <= 0)
    console.error(
      `React expected a positive non-zero \`maxHeadersLength\` option but found ${m || 'zero'} instead. When using the \`onHeaders\` option you may supply an optional \`maxHeadersLength\` option as well however, when setting this value to zero or less no headers will be captured.`,
    )
  const nonce = typeof n === 'string' ? n : n && n.script
  const id = ids(identifierPrefix)
  /**
   * The scripts that start the client, which follow the shell. With `c`, what the head has for
   * them instead, so that they are loaded while the shell is: the import map and their preloads.
   */
  const bootstrap = (c?: Head) => {
    const o = out(null)
    const script = (x: string | BootstrapScript, type?: string) => {
      const { src, integrity, crossOrigin: co } = typeof x === 'string' ? ({ src: x } as BootstrapScript) : x
      const crossOrigin = co === 'use-credentials' ? co : co == null ? co : ''
      if (!c) host(o, 'script', { type, src, nonce, integrity, crossOrigin, async: true }, null, ROOT, '', 0)
      else {
        const rel = type ? 'modulepreload' : 'preload'
        // The page does not get another preload for it, when `preload` asks for one.
        c.k.add(resourceKey('link', { rel, href: src }))
        host(o, 'link', { rel, as: type ? undefined : 'script', fetchPriority: 'low', nonce, href: src, integrity, crossOrigin }, null, ROOT, '', 0)
      }
    }
    if (c ? importMap : bootstrapScriptContent) host(o, 'script', c ? { type: 'importmap', nonce, children: JSON.stringify(importMap) } : { nonce, children: bootstrapScriptContent }, null, ROOT, '', 0)
    bootstrapScripts.forEach((x) => script(x))
    bootstrapModules.forEach((x) => script(x, 'module'))
    return o.h
  }
  const encoder = new TextEncoder()
  let ctrl: ReadableStreamDefaultController<Uint8Array> | undefined
  /** What a resume continues was sent by the prerender, the shell with it. */
  let shellSent = !!rp
  /** What closes a document, kept back so that the patches are inside of the body. */
  let tail = ''
  let ready!: (s: any) => void
  let failed!: (e: unknown) => void
  let allReady!: () => void
  const promise = new Promise<any>((res, rej) => ((ready = res), (failed = rej)))

  /** Runs a task. `trail` is left as it is, for the caller to put back: after an error, it says where that was thrown. */
  const within = (task: Task) => {
    const saved = req
    const savedPlain = plain
    const savedHead = head
    req = r
    forms = r.fm
    head = replayed(r, task.o) ? r.x! : r.c
    plain = false
    trail = task.t
    tried = task.u
    fb = task.k
    depth = 0
    try {
      serverScope(() => {
        const f = () => task.f(task.o, task.c, task.parent, task.h, task.id, task.z)
        als ? als.run(r, f) : f()
      })
    } finally {
      req = saved
      plain = savedPlain
      head = savedHead
      fb = undefined
    }
  }

  /** What is ready to be sent, and whether that is the end. `hold`: the end of the document is kept back. */
  const next = (hold?: boolean): [string, boolean] => {
    let s = ''
    if (!shellSent) {
      shellSent = true
      const c = r.c
      const first = placeHead(c, r)
      s = html(r, r.o).replace(/<\/body>(?:<\/html>)?$/, (m) => ((tail = m), ''))
      // A document is not complete, and not in standards mode, without a doctype.
      s = (/^<html[\s>]/.test(s) ? '<!DOCTYPE html>' : '') + first + s + bootstrap()
    }
    // What the content that is sent now has for the head.
    else s = headHtml(r.c, r)
    // The content of a boundary that is ready, or what tells the client to render it.
    for (const b of r.q) s += '<template for="' + r.prefix + b.id.toString(32) + '">' + (b.s === 1 ? '<!--$-->' + html(r, b.o) : errored(b.g)) + '<!--/$--></template>'
    r.q = []
    const end = r.s > 1 || !waiting(r.o)
    if (end && !hold) s += tail
    return [s, end]
  }

  /** Sends what is ready, once the stream is being read. */
  const flush = () => {
    if (!ctrl || !r.s || pre) return
    const [s, end] = next()
    if (s) ctrl.enqueue(encoder.encode(s))
    if (end) {
      ctrl.close()
      ctrl = undefined
    }
  }

  /**
   * For a prerender: what the client gets, and what is left for `resume`. Once the shell is rendered
   * (`shell`), it is everything that is ready now.
   */
  let over = false
  const finish = (shell = true) => {
    if (over) return
    over = true
    let s = ''
    let left: PostponedState | null = rp || null
    headers(shell)
    if (shell) {
      s = next(true)[0]
      const b = (rp ? rp.b!.filter((x) => !r.seen!.has(x)) : []).concat(postponed(r, r.o))
      // As in React, the prelude is a whole document: what `resume` sends follows its end, and the
      // parser puts that into the body.
      left = b.length ? { o: { identifierPrefix, namespaceURI }, b, n: r.ids, k: [...r.c.k] } : null
      s += tail
    }
    // Nothing was sent: the shell is rendered again, from the start.
    // What went into the headers is not sent again.
    else if (!rp) left = { o: { identifierPrefix, namespaceURI, bootstrapScriptContent, bootstrapScripts, bootstrapModules, importMap }, b: null, n: 0, k: r.hk }
    const prelude = new ReadableStream<Uint8Array>({
      start(c) {
        if (s) c.enqueue(encoder.encode(s))
        c.close()
      },
    })
    ready({ prelude, postponed: left } satisfies PrerenderResult)
  }

  /**
   * Calls `onHeaders`, once. When the shell is not ready (`!done`), the header preloads its
   * stylesheets too, while there is room.
   */
  const headers = (done: boolean) => {
    const hd = r.hd
    if (!hd) return
    r.hd = null
    try {
      const l = hd.l.filter(Boolean)
      if (!done)
        out: for (const g of r.c.s.values())
          for (const p of g.p) {
            if (hd.n <= 0) break out
            const { href, crossOrigin, integrity, nonce, type, fetchPriority, referrerPolicy, media } = p
            const h = linkHeader(href, 'preload', 'style', { crossOrigin, integrity, nonce, type, fetchPriority, referrerPolicy, media })
            if ((hd.n -= h.length + 2) < 0) break out
            l.push(h)
            r.hk.push(resourceKey('link', { rel: 'preload', href }))
          }
      onHeaders!(new Headers(l.length ? { Link: l.join(', ') } : {}))
    } catch (e) {
      onError(e, {} as ErrorInfo)
    }
  }

  const settle = () => {
    if (r.s === 1 && !waiting(r.o)) r.s = 2
    if (r.s > 1) allReady()
    flush()
  }

  const r: Request = {
    o: out(null),
    n: 1,
    ids: 0,
    prefix: identifierPrefix + 'B:',
    pinged: [],
    waits: new Set(),
    q: [],
    s: 0,
    c: newHead(),
    pre,
    st: n && typeof n === 'object' ? n.style : undefined,
    hd: onHeaders && { l: ['', '', ''], n: 2 + (typeof m === 'number' ? m : 2000) },
    hk: [],
    fm: [identifierPrefix, 0],
    fs: formState,
    fail(b, e, info) {
      b.s = 2
      b.g = isBailout(e) ? (onBrowserBailout(e, info), '') : digest(onError(e, info))
      // The client has the fallback: it is told to render the content.
      if (b.sent) r.q.push(b)
    },
    fatal(e, info) {
      if (r.s) return
      if (isBailout(e)) e = asFatal(e)
      r.s = 2
      over = true
      onError(e, info)
      failed(e)
    },
    work() {
      const tasks = r.pinged
      const up = trail
      r.pinged = []
      for (const task of tasks) {
        const b = task.o.b
        r.waits.delete(task)
        // Nothing waits for it when it was given up (see `less`), when the boundary has failed, or when the render has ended.
        if (task.g || r.s > 1 || (b && b.s)) continue
        try {
          within(task)
        } catch (e) {
          const info = thrownAt()
          trail = up
          if (b) r.fail(b, e, info)
          else r.fatal(e, info)
          continue
        }
        trail = up
        if (!b) r.n--
        else less(r, b)
      }
      if (!r.s && !r.n) {
        r.s = 1
        if (!pre) {
          headers(true)
          ready(stream)
        }
      }
      settle()
    },
  }

  const stream = new ReadableStream<Uint8Array>(
    {
      pull(c) {
        ctrl = c
        flush()
      },
      cancel() {
        ctrl = undefined
        if (r.s < 2) r.s = 2
        allReady()
      },
    },
    { highWaterMark: 0 },
  ) as RiakutoReadableStream
  stream.allReady = new Promise<void>((res) => (allReady = res))
  promise.catch(() => allReady())
  if (pre) allReady = () => finish()

  const abort = () => {
    let reason = signal!.reason
    // `browser()`: what is waiting is left to the client, in a prerender too, and the shell fails.
    const rec = !!reason && reason.$$typeof === RECOVERABLE
    if (rec) reason = recoverable(reason)
    /** The error that fails the shell. */
    let shell: unknown = reason
    // As in React, `onError` is told once for each task that is still waiting, with where it is:
    // a prerender keeps each of them for `resume`; otherwise a boundary is left to the client
    // once, whatever is still waiting in it.
    const told = new Set<Boundary>()
    const tell = () => {
      let first = true
      for (const task of r.waits) {
        const b = task.o.b
        const keep = pre && !rec
        if (!keep && b) {
          if (told.has(b)) continue
          told.add(b)
        }
        const c = task.c
        const at = c && c.$$typeof === ELEMENT ? { tag_: +(typeof c.type === 'string'), type_: c.type, parent_: task.t } : task.t
        const info = { componentStack: DEV && process.env.NODE_ENV !== 'production' ? componentStack(at, 1) : '' }
        if (b && !keep && !b.s) r.fail(b, reason, info)
        else if (!b && rec) {
          const f = asFatal(reason)
          if (first) shell = f
          first = false
          onError(f, info)
        } else onError(reason, info)
      }
    }
    // A prerender keeps everything that is not ready for `resume`, the shell too.
    if (!r.s && pre && !rec) {
      r.s = 2
      tell()
      finish(false)
    } else if (!r.s) {
      tell()
      r.s = 2
      over = true
      failed(shell)
    } else if (r.s === 1) {
      r.s = 2
      tell()
      settle()
    }
  }
  if (signal) signal.aborted ? queueMicrotask(abort) : signal.addEventListener('abort', abort, { once: true })

  r.c.b[3] = bootstrap(r.c)
  if (rp) {
    r.rp = rp.b!
    r.seen = new Set()
    r.ry = new Map()
    r.x = newHead()
    r.ids = rp.n
    r.c.k = new Set(rp.k)
  }
  // The first pass is a task of the shell that was pinged.
  const h: Host = /svg$/.test(namespaceURI) ? { ...ROOT, svg: true } : /MathML$/.test(namespaceURI) ? { ...ROOT, math: true } : ROOT
  r.pinged.push({ f: list, c: children, parent: null, h, o: r.o, id, z: 0, t: null })
  r.work()
  // As in React, the headers wait for what the first pass leaves, unless the shell is ready first.
  if (r.hd && !pre) setTimeout(() => headers(r.s > 0))
  return promise
}

// ---------------------------------------------------------------------------------------------
// Prerendering, and resuming what a prerender postponed
// ---------------------------------------------------------------------------------------------

/**
 * What `prerender` leaves for `resume`: JSON, which can be kept with the prelude. It is not meant to
 * be read, and only the version of riakuto that wrote it reads it.
 */
export interface PostponedState {
  /** The options of the prerender that `resume` renders with again. */
  o: Pick<RenderToReadableStreamOptions, 'identifierPrefix' | 'namespaceURI' | 'bootstrapScriptContent' | 'bootstrapScripts' | 'bootstrapModules' | 'importMap'>
  /**
   * The boundaries that were sent as their fallback, `[id, z, number, what was ready of the content]`.
   * null: nothing was sent, not even the shell.
   */
  b: [id: string, z: number, n: number, s?: [h: string[], w: [id: string, z: number, t: number, sep: number, kind: string][]] | null][] | null
  /** The number of the next boundary. */
  n: number
  /** The keys of what was sent for the head. */
  k: string[]
}

export interface PrerenderResult {
  /** The HTML: everything, or what was ready when the prerender was aborted. */
  prelude: ReadableStream<Uint8Array>
  /** null when the prelude is everything. Otherwise what `resume` sends after the prelude. */
  postponed: PostponedState | null
}

export type PrerenderOptions = Omit<RenderToReadableStreamOptions, 'nonce'>

/** As in `renderToReadableStream`. `nonce` is for the scripts that start the client, when the prerender did not send them. */
export type ResumeOptions = Pick<RenderToReadableStreamOptions, 'signal' | 'onError' | 'onBrowserBailout' | 'nonce'>

/**
 * Renders to HTML once everything is ready, for a page that is built ahead of time. The promise is
 * resolved when nothing is waiting for data any more: the prelude is then the page, as
 * `renderToReadableStream` sends it when it is read after `allReady`, and `postponed` is null.
 * When `signal` aborts it before that, the prelude has what is ready, with the fallback of each
 * boundary that is not, and `postponed` is what `resume` needs to send the rest.
 */
export function prerender(children: ReactNode, options: PrerenderOptions = {}): Promise<PrerenderResult> {
  const { nonce: _, ...rest } = options as RenderToReadableStreamOptions
  return start(children, rest, true)
}

/**
 * Sends what a prerender postponed, as the rest of the response that begins with its prelude: the
 * content of each boundary that the prelude has the fallback of, as `renderToReadableStream` sends
 * it, and the end of the document. `children` must be what was prerendered: it is rendered again
 * as far as those boundaries. When the prelude is empty, this is the whole page.
 */
export function resume(children: ReactNode, postponed: PostponedState, options: ResumeOptions = {}): Promise<RiakutoReadableStream> {
  const { signal, onError, onBrowserBailout, nonce } = options
  return start(children, { ...postponed.o, signal, onError, onBrowserBailout, nonce }, false, postponed.b ? postponed : undefined)
}

/**
 * `resume` for a page that is built ahead of time: what it sends is all ready at once, as with
 * `prerender`. When it is aborted, `postponed` is what is still left, for `resume` after both.
 */
export function resumeAndPrerender(children: ReactNode, postponed: PostponedState, options: Omit<ResumeOptions, 'nonce'> = {}): Promise<PrerenderResult> {
  const { signal, onError, onBrowserBailout } = options
  return start(children, { ...postponed.o, signal, onError, onBrowserBailout }, true, postponed.b ? postponed : undefined)
}
