// Development: the warnings and the component stacks. Everything here is only called behind
// `DEV && process.env.NODE_ENV !== 'production'` (env.ts says why), so nothing of this module is
// in a production bundle: `npm run size:check` fails if a byte of it is.
//
// The wording follows React's, so that a search for a message finds what has been written about it.
import { ELEMENT, MEMO, PORTAL, Suspense, Activity, VIEW_TRANSITION } from './element.js'

const seen = new Set<string>()
/** Each message is written once, with `console.error` as in React. */
export const warn = (message: string) => {
  if (!seen.has(message)) {
    seen.add(message)
    console.error(message)
  }
}

interface FiberLike { type_: any; parent_: FiberLike | null; state_?: any; tag_?: number }

const nameOfType = (type: any): string => {
  // What a memo wraps, and what a lazy (riakuto's or Flight's) has loaded: as in React, one still
  // loading has no name.
  while (type && (type.$$typeof === MEMO || type._init))
    try {
      type = type.$$typeof === MEMO ? type.type : type._init(type._payload)
    } catch {
      return ''
    }
  return (typeof type === 'function' && (type.displayName || type.name)) || ''
}
/** The name of the component that `f` is, or else is rendered by. */
const componentOf = (f: FiberLike | null) => {
  for (; f; f = f.parent_) {
    const name = nameOfType(f.type_)
    if (name) return name
  }
  return ''
}

// ---------------------------------------------------------------------------------------------
// Component stacks
// ---------------------------------------------------------------------------------------------

/**
 * Where `f` is in the tree, for the `componentStack` that is given with an error: a line for each
 * component, host element and Suspense boundary from `f` up to the root, as React writes them. The
 * lines of React also say where in the source a component is, which takes calling it once more to
 * find out; these only have the names. `host`: the `tag_` of a host element.
 */
export const componentStack = (f: FiberLike | null, host: number) => {
  let stack = ''
  for (; f; f = f.parent_) {
    const name = f.tag_ === host || typeof f.type_ == 'string' ? f.type_ : f.type_ === Suspense ? 'Suspense' : f.type_ === Activity ? 'Activity' : f.type_ === VIEW_TRANSITION ? 'ViewTransition' : nameOfType(f.type_)
    if (name) stack += '\n    at ' + name
  }
  return stack
}

// ---------------------------------------------------------------------------------------------
// Keys
// ---------------------------------------------------------------------------------------------

/** A `key` is spread into the props of an element, which React warns about. */
export const spreadKey = (type: any, props: any) => {
  const keys = Object.keys(props).filter((k) => k !== 'key')
  const name = typeof type === 'string' ? type : nameOfType(type) || 'Component'
  const rest = keys.map((k) => k + ': ...').join(', ')
  warn(
    'A props object containing a "key" prop is being spread into JSX:\n' +
      `  let props = {key: someKey${rest && ', ' + rest}};\n  <${name} {...props} />\n` +
      'React keys must be passed directly to JSX without using spread:\n' +
      `  let props = {${rest}};\n  <${name} key={someKey} {...props} />`,
  )
}

/** The arrays that are the children written in one JSX element: those need no keys. */
const statics = new WeakSet<object>()
export const staticChildren = (children: any) => {
  if (Array.isArray(children)) statics.add(children)
}

/** `kids`: an array that is rendered as the children of `parent`. */
export function checkKeys(kids: any[], parent: FiberLike) {
  const keys = new Set<string>()
  let missing = statics.has(kids)
  const by = () => {
    const name = componentOf(parent)
    return name ? `\n\nCheck the render method of \`${name}\`.` : ''
  }
  for (const c of kids)
    if (c && (c.$$typeof === ELEMENT || c.$$typeof === PORTAL)) {
      if (c.key == null) {
        // An element that Flight made says whether the server checked it: `validated` 1 is a child
        // written in the element itself, which needs no key.
        if (!missing && c.$$typeof === ELEMENT && !(c._store && c._store.validated === 1)) {
          missing = true
          warn('Each child in a list should have a unique "key" prop.' + by())
        }
      } else if (keys.has(c.key))
        warn(
          `Encountered two children with the same key, \`${c.key}\`. Keys should be unique so that components maintain their identity ` +
            'across updates. Non-unique keys may cause children to be duplicated and/or omitted.' +
            by(),
        )
      else keys.add(c.key)
    }
}

// ---------------------------------------------------------------------------------------------
// Hooks
// ---------------------------------------------------------------------------------------------

/** What `core.ts` keeps for each hook; `k` is only there in development. */
interface HookLike { k?: string; n: HookLike | null }

/** The component that is called, and the hooks that the call before it left. */
let fiber: FiberLike
let before: HookLike | null
let reported = false
/** The name for the next hook, and how many more hooks belong to the same call. */
let label = ''
let left = 0

/** A component is about to be called. `prev`: its hooks as they are, which it has to call again in that order. */
export const hooksBegin = (f: FiberLike, prev: HookLike | null) => {
  fiber = f
  before = prev
  reported = false
  label = ''
  left = 0
}

/**
 * A hook of the public API is called, which keeps `n` hooks. Only the outermost call counts: what
 * `useTransition` is made of is not what the component's author wrote.
 */
export const hookCalled = (name: string, n = 1) => {
  if (!left) {
    label = name
    left = n
  }
}

const names = (h: HookLike | null) => {
  const out: string[] = []
  for (; h; h = h.n) if (h.k) out.push(h.k)
  return out
}
const orderChanged = () => {
  if (reported) return
  reported = true
  const was = names(before)
  const is = names(fiber.state_)
  // Up to the first difference, as React shows it.
  let end = 0
  while (end < was.length && was[end] === is[end]) end++
  let table = ''
  for (let i = 0; i <= end && i < Math.max(was.length, is.length); i++) table += `${i + 1}. ${('' + was[i]).padEnd(27)}${is[i]}\n`
  warn(
    `riakuto has detected a change in the order of Hooks called by ${componentOf(fiber) || 'a component'}. ` +
      'This will lead to bugs and errors if not fixed. For more information, read the Rules of Hooks: https://react.dev/link/rules-of-hooks\n\n' +
      '   Previous render            Next render\n' +
      '   ------------------------------------------------------\n' +
      table +
      '   ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^\n',
  )
}

/** A hook is made. `prev`: the one that was in its place in the call before. */
export const hookMade = (h: HookLike, prev: HookLike | null) => {
  h.k = label
  label = ''
  if (left) left--
  // A component that had no hooks may get some, as in React.
  if (before && (!prev || prev.k !== h.k)) orderChanged()
}

/** The component has returned. `rest`: the hooks of the call before that it did not get to. */
export const hooksEnd = (rest: HookLike | null) => {
  if (rest) orderChanged()
}

/** Code compiled by React Compiler asks its memo cache for another size than it did before. */
export const memoCacheSize = (had: number, asked: number) =>
  warn(
    'Expected a constant size argument for each invocation of useMemoCache. ' +
      `The previous cache was allocated with size ${had} but size ${asked} was requested.`,
  )

// ---------------------------------------------------------------------------------------------
// Updates
// ---------------------------------------------------------------------------------------------

/** A component updates the state of another one while it renders. */
export const updateInRender = (target: FiberLike, rendering: FiberLike) => {
  const a = componentOf(target) || 'a component'
  const b = componentOf(rendering) || 'a different component'
  warn(
    `Cannot update a component (\`${a}\`) while rendering a different component (\`${b}\`). ` +
      `To locate the bad setState() call inside \`${b}\`, follow the stack trace as described in https://react.dev/link/setstate-in-render`,
  )
}

/** The name of what has the state, as React gives it: a forwardRef that is not given a name of its own is `ForwardRef(name)`. */
const updatedName = (type: any) => {
  while (type && type.$$typeof === MEMO) type = type.type
  const name = nameOfType(type)
  return type && type._fwd !== undefined && type._fwd === type.displayName ? (name ? `ForwardRef(${name})` : 'ForwardRef') : name || null
}
const wrapNote =
  "When testing, code that causes React state updates should be wrapped into act(...):\n\nact(() => {\n  /* fire events that update state */\n});\n/* assert on the output */\n\nThis ensures that you're testing the behavior the user would see in the browser. Learn more at https://react.dev/link/wrap-tests-with-act"
/** In a test (`IS_REACT_ACT_ENVIRONMENT`), what React says of an update outside of `act`, each time. `f`: what is updated, or null for a root. */
export const updateNotInAct = (f: FiberLike | null) => {
  if ((globalThis as any).IS_REACT_ACT_ENVIRONMENT)
    console.error('An update to %s inside a test was not wrapped in act(...).\n\n' + wrapNote, f ? updatedName(f.type_) : 'Root')
}
/** In a test, what React says when something that a render waits for settles outside of `act`. */
export const pingNotInAct = () => {
  if ((globalThis as any).IS_REACT_ACT_ENVIRONMENT)
    console.error(
      'A suspended resource finished loading inside a test, but the event was not wrapped in act(...).\n\nWhen testing, code that resolves suspended data should be wrapped into act(...):\n\nact(() => {\n  /* finish loading suspended data */\n});\n/* assert on the output */\n\nThis ensures that you\'re testing the behavior the user would see in the browser. Learn more at https://react.dev/link/wrap-tests-with-act',
    )
}

/**
 * Without compat's class support (`S.w` in dom.ts), a class cannot be called: say how to load it,
 * instead of failing to call `fn`.
 */
export const noClassSupport = (fn: any) => {
  if (fn.prototype && fn.prototype.isReactComponent)
    throw Error(
      `${fn.displayName || fn.name || 'A component'} is a class component, but class support is not loaded. ` +
        "Extend Component or PureComponent from the same 'react' as the app, or import 'riakuto/compat/external-classes' once before rendering.",
    )
}

// ---------------------------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------------------------

/** Elements that cannot have content. */
const VOID = /^(?:area|base|br|col|embed|hr|img|input|keygen|link|meta|param|source|track|wbr|menuitem)$/

/**
 * An element is created, hydrated or updated with these props. What React throws for, or treats in
 * its own way, as a mistake of the program, is only written here: a production build does what
 * comes of it and has no code for it.
 */
export const checkProps = (type: string, props: any, created?: boolean) => {
  const { children, dangerouslySetInnerHTML: inner, className } = props
  if (created && props.contentEditable && !props.suppressContentEditableWarning && children != null)
    warn(
      'A component is `contentEditable` and contains `children` managed by riakuto. It is now your responsibility to guarantee that ' +
        'none of those nodes are unexpectedly modified or duplicated. This is probably not intentional.',
    )
  if (VOID.test(type) && (children != null || inner != null))
    warn(`${type} is a void element tag and must neither have \`children\` nor use \`dangerouslySetInnerHTML\`.`)
  if (inner != null) {
    if (children != null) warn('Can only set one of `children` or `props.dangerouslySetInnerHTML`.')
    if (typeof inner !== 'object' || !('__html' in inner))
      warn('`props.dangerouslySetInnerHTML` must be in the form `{__html: ...}`. Please visit https://react.dev/link/dangerously-set-inner-html for more information.')
  }
  if (type === 'textarea' && children != null) {
    warn('Use the `defaultValue` or `value` props instead of setting children on <textarea>.')
    if (Array.isArray(children) && children.length > 1) warn('<textarea> can only have at most one child.')
  }
  // The client would write "true" or "false"; React, and the server, leave it out.
  if (typeof className === 'boolean' && !type.includes('-'))
    warn(
      `Received \`${className}\` for a non-boolean attribute \`className\`.\n\nIf you want to write it to the DOM, pass a string instead: className="${className}" or className={value.toString()}.` +
        (className ? '' : '\n\nIf you used to conditionally omit it with className={condition && value}, pass className={condition ? value : undefined} instead.'),
    )
  for (const k in props) if (/[\s"'<>/=\0-\x1f\x7f]|^$/.test(k)) warn(`Invalid attribute name: \`${k}\``)
  for (const k of ['src', 'href'])
    if (props[k] === '' && !(type === 'a' && k === 'href') && !type.includes('-'))
      warn(
        `An empty string ("") was passed to the ${k} attribute. ` +
          (k === 'src' ? 'This may cause the browser to download the whole page again over the network. ' : '') +
          `To fix this, either do not render the element at all or pass null to ${k} instead of an empty string.`,
      )
}

// ---------------------------------------------------------------------------------------------
// View transitions
// ---------------------------------------------------------------------------------------------

/**
 * After a commit: two <ViewTransition> with one name cannot both be on the page. `f`: the root, or
 * a fiber in it; `vt`: the flag in `sub_` of a fiber that has a <ViewTransition> in it, or is one.
 * `off`: the `tag_` of content that can be hidden, which it is when it has a `state_`.
 */
export const checkTransitionNames = (f: any, vt: number, off: number, names = new Set<string>()) => {
  for (let c = f.child_; c; c = c.sibling_)
    if (c.sub_ & vt && !(c.tag_ === off && c.state_)) {
      const name = c.type_ === VIEW_TRANSITION && c.props_.name
      if (name && name !== 'auto') {
        if (names.has(name))
          warn(
            `There are two <ViewTransition name=${JSON.stringify(name)}> components with the same name mounted at the same time. ` +
              'This is not supported and will cause View Transitions to error. Try to use a more unique name e.g. by using a namespace prefix and adding the id of an item to the name.',
          )
        names.add(name)
      }
      checkTransitionNames(c, vt, off, names)
    }
}

// ---------------------------------------------------------------------------------------------
// Hydration
// ---------------------------------------------------------------------------------------------

const MISMATCH =
  'This can happen if a SSR-ed Client Component used:\n\n' +
  "- A server/client branch `if (typeof window !== 'undefined')`.\n" +
  "- Variable input such as `Date.now()` or `Math.random()` which changes each time it's called.\n" +
  "- Date formatting in a user's locale which doesn't match the server.\n" +
  '- External changing data without sending a snapshot of it along with the HTML.\n' +
  '- Invalid HTML tag nesting.\n\n' +
  'It can also happen if the client has a browser extension installed which messes with the HTML before riakuto loaded.\n\n' +
  'https://react.dev/link/hydration-mismatch\n\n'

const show = (n: any) => (typeof n === 'string' ? JSON.stringify(n) : n.nodeType === 3 ? JSON.stringify(n.data) : `<${n.localName}>`)

/**
 * The markup of the server is not what the client renders. `client`: what the client has in that
 * place, a text or the type of an element in `<>`; `server`: what the server sent, a text or a
 * node. One of them may be missing. Where React renders the whole boundary again, on the client,
 * riakuto corrects what differs. Returns the message.
 */
export const hydrationMismatch = (client?: any, server?: any) =>
  `Hydration failed because the server rendered ${typeof client === 'string' && client[0] !== '<' && server != null ? 'text' : 'HTML'} didn't match the client. ` +
  'As a result this tree will be regenerated on the client. ' +
  MISMATCH +
  (client == null ? '' : `+ ${client[0] === '<' ? client : show(client)}\n`) +
  (server == null ? '' : `- ${show(server)}\n`)

/**
 * What a form control holds is the user's, a `nonce` is hidden by the browser, and an `xlink:href`
 * is written as `href` by the client.
 */
const NOT_COMPARED = /^(?:value|checked|selected|muted|nonce|is|style)$|:/

/**
 * An element of the server's markup is taken over, and keeps the attributes that it has. `probe`:
 * an element that was given the props of the client, to compare it with.
 */
export const checkAttributes = (node: any, probe: any, props: any) => {
  let diff = ''
  // What the server writes for an action that is a function is up to it (a Server Action has the
  // browser send it somewhere until the client takes over), as React says.
  const acts = typeof props.action === 'function' ? /^(?:action|enctype|method|target)$/ : typeof props.formAction === 'function' ? /^(?:name|form(?:action|enctype|method|target))$/ : NEVER
  const differs = (name: string, c: any, s: any) => {
    // As in React, line breaks and `\0` are compared as the HTML parser leaves them.
    const norm = (v: any) => v?.replace(/\r\n?/g, '\n').replace(/\0|\uFFFD/g, '')
    if (norm(c) !== norm(s)) diff += (c == null ? '' : `+   ${name}=${JSON.stringify(c)}\n`) + (s == null ? '' : `-   ${name}=${JSON.stringify(s)}\n`)
  }
  for (const name of new Set<string>([...probe.getAttributeNames(), ...node.getAttributeNames()]))
    if (!NOT_COMPARED.test(name) && !(name === 'href' && node.hasAttribute('xlink:href')) && !acts.test(name))
      differs(name, probe.getAttribute(name), node.getAttribute(name))
  // Styles are compared as the browser understands them, not as they are written.
  const style = probe.style.cssText
  probe.setAttribute('style', node.getAttribute('style') || '')
  differs('style', style, probe.style.cssText)
  if (diff)
    warn(
      "A tree hydrated but some attributes of the server rendered HTML didn't match the client properties. This won't be patched up. " +
        MISMATCH +
        `  <${node.localName}\n${diff}  >\n`,
    )
}

// ---------------------------------------------------------------------------------------------
// DOM nesting
// ---------------------------------------------------------------------------------------------

// What an HTML parser would not build as written: it closes or moves elements instead, so the
// markup of the server would not be what the client renders. These are the rules of React's
// `validateDOMNesting`, which are those of the parser. The children of a `<select>` are left
// alone, as React leaves them now: what a parser accepts there depends on the browser.

const HEADING = /^h[1-6]$/
/** Elements that close a `<p>` that is open. */
const CLOSES_P =
  /^(?:address|article|aside|blockquote|center|details|dialog|dir|div|dl|fieldset|figcaption|figure|footer|form|header|hgroup|main|menu|nav|ol|p|section|summary|ul|pre|listing|table|hr|xmp|h[1-6])$/
/** Elements that have to be a child of something in particular. */
const NEEDS_PARENT = /^(?:body|caption|col|colgroup|frameset|frame|head|html|tbody|td|tfoot|th|thead|tr)$/
/** An element that is open is not looked for beyond one of these. */
const SCOPE = /^(?:applet|caption|html|table|td|th|marquee|object|template|foreignObject|desc|title)$/
const BUTTON_SCOPE = /^(?:applet|caption|html|table|td|th|marquee|object|template|foreignObject|desc|title|button)$/
/** The "special" elements of the parser, without `address`, `div` and `p`: an open `<li>` is not looked for beyond one. */
const SPECIAL =
  /^(?:applet|area|article|aside|base|basefont|bgsound|blockquote|body|br|button|caption|center|col|colgroup|dd|details|dir|dl|dt|embed|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hgroup|hr|html|iframe|img|input|isindex|li|link|listing|main|marquee|menu|menuitem|meta|nav|noembed|noframes|noscript|object|ol|param|plaintext|pre|script|section|select|source|style|summary|table|tbody|td|template|textarea|tfoot|th|thead|title|tr|track|ul|wbr|xmp)$/
const NEVER = /^$/
const ROWS = /^(?:tr|style|script|template)$/
/** What may be a child of these. */
const CHILDREN: Record<string, RegExp> = {
  tr: /^(?:th|td|style|script|template)$/,
  tbody: ROWS,
  thead: ROWS,
  tfoot: ROWS,
  colgroup: /^(?:col|template)$/,
  table: /^(?:caption|colgroup|tbody|tfoot|thead|style|script|template)$/,
  head: /^(?:base|basefont|bgsound|link|meta|title|noscript|noframes|style|script|template)$/,
  html: /^(?:head|body|frameset)$/,
  frameset: /^frame$/,
}

/** The first ancestor that is a `target`, unless a `stop` comes before it. */
const open = (ancestors: string[], target: RegExp, stop: RegExp) => {
  for (const a of ancestors) {
    if (target.test(a)) return a
    if (stop.test(a)) return
  }
}

/**
 * `tag`: an HTML element that is created, or `#text` for a text. `ancestors`: the elements that it
 * is in, from the inside out, up to the container of the root or of the portal.
 */
export function checkNesting(tag: string, ancestors: string[], text?: string) {
  let parent = ancestors[0]
  if (!parent) return
  // In a root or a portal in an <html> or a <body>, as React has it: what is not a singleton goes into the body.
  if (ancestors.length < 2 && /^(html|body)$/.test(parent)) {
    if (tag === 'head' || (tag === 'body' && parent === 'html')) return
    ancestors = [(parent = 'body')]
  }
  const allowed = CHILDREN[parent]
  const what = tag !== '#text' ? `<${tag}>` : /\S/.test(text!) ? 'text nodes' : 'whitespace text nodes'
  let bad: string | undefined
  let relation = 'child'
  if (allowed ? !allowed.test(tag) : HEADING.test(tag) ? HEADING.test(parent) : NEEDS_PARENT.test(tag)) bad = parent
  else {
    relation = 'descendant'
    bad =
      (tag === 'form' && open(ancestors, /^form$/, NEVER)) ||
      (CLOSES_P.test(tag) && open(ancestors, /^p$/, BUTTON_SCOPE)) ||
      (tag === 'li' && open(ancestors, /^li$/, SPECIAL)) ||
      (/^d[dt]$/.test(tag) && open(ancestors, /^d[dt]$/, SPECIAL)) ||
      (tag === 'a' && open(ancestors, /^a$/, SCOPE)) ||
      (tag === 'button' && open(ancestors, /^button$/, SCOPE)) ||
      (tag === 'nobr' && open(ancestors, /^nobr$/, SCOPE)) ||
      undefined
  }
  if (bad)
    warn(
      `In HTML, ${what} cannot be a ${relation} of <${bad}>.` +
        (what[0] === 'w' ? " Make sure you don't have any extra whitespace between tags on each line of your source code." : '') +
        '\nThis will cause a hydration error.',
    )
}
