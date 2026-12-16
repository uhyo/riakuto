// Hydration: `hydrateRoot`, and what the reconciler asks while it renders such a root (`Hydration`
// in core.ts). Nothing else imports this file, so a bundle that does not use `hydrateRoot` is
// without it.
//
// The first render of the root takes the DOM nodes that the server's markup was parsed into,
// instead of creating them. `at` goes through the nodes as the fibers are rendered, and each fiber
// takes its node. What the server sent and nothing took is removed in the commit (`stale`).
//
// As in React, markup that is not what the client renders is not patched up: the render is
// thrown away (`miss` throws the hydration itself, which `handleThrow` in core.ts catches) and
// rendered again on the client, from the Suspense boundary that is being hydrated, or else from
// the root, whose container is then cleared in the commit. `onRecoverableError` is told once for
// each. Only attributes are not compared: those of the server stay. In the container itself, as in
// React, elements that the client does not render are passed over and left there, and so is what
// is left after the root's last node: others may have put it there.
//
// A Suspense boundary is found by the comment that the server starts it with:
// - `$`: the content is there, and is hydrated. When that suspends, the boundary stays as the
//   server sent it, a fiber with no child, and is tried again when the promise settles.
// - `$!`: the server gave up on the content. The fallback is removed, and the content rendered.
// - `<?start>`, a processing instruction (a comment `?start` where the parser does not know
//   those): the fallback of a streamed boundary whose content has not arrived. While the document
//   is loading, the boundary waits for the parser to put the content there. After that, nothing
//   will arrive, and it is rendered like `$!`.
// The comments around an `<Activity>` (`&` and `/&`) are passed over, like any other comment.
// Until a boundary is hydrated, nothing in the render phase changes the DOM between its markers.
import { makeRoot, type Fiber, type Hydration } from './core.js'
import { SINGLE, hydrateProps, updateProps } from './dom.js'
import { DEV_ } from './env.js'
import { checkAttributes, hydrationMismatch, warn } from './dev.js'
import type { Container, HydrateRootOptions, ReactNode, Root } from './types.js'

/** This module's own copy of the flag: see env.ts. */
const DEV = DEV_

/** What `onRecoverableError` is told about a boundary whose content the server left to the client. */
const GAVE_UP = 'The server could not finish this Suspense boundary. Switched to client rendering.'

/** What marks a boundary in the server's markup: the text of a comment, or `?` and the name of a processing instruction. */
const mark = (n: any): string => (n.nodeType === 8 ? n.data : n.nodeType === 7 ? '?' + n.target : '')

/**
 * Elements that may be what the server wrote for the head, in front of everything else, when
 * there was no `<head>` to write it into, or that a stream sent late: they are passed over, and the
 * client finds them by itself (`hoist` and `acquire` in dom.ts).
 */
const HEAD = /^(title|meta|link|style|script)$/

/** A hidden input, which the client may not render: one that the server wrote for a Server Action. */
const hidden = (n: any) => n.localName === 'input' && n.type === 'hidden'

/**
 * The nodes of a boundary in the server's markup, from `n`: its first marker or a node in front of
 * that, up to the marker that ends it. `?start` ends at `?end`, the others at `/$`. While the
 * parser is putting content between `?start` and `?end`, that content has no `/$` yet.
 */
const range = (n: any): any[] => {
  const r = []
  /** Whether it is a `?start`. */
  let q: any
  /** Boundaries that are open inside of it: of comments, and of `?start`. */
  let d = 0
  let p = 0
  for (; n; n = n.nextSibling) {
    r.push(n)
    const k = mark(n)
    if (q === undefined) {
      if (k) q = k[0] === '?'
    } else if (k[0] === '?') {
      if (k[1] === 's') p++
      else if (p) p--
      else if (q) break
    } else if (!q && !p) {
      if (k[0] === '$') d++
      else if (k === '/$' && !d--) break
    }
  }
  return r
}

/** Resolved when `parent` gets or loses a child, or when the document is parsed: the content of a boundary may be there. */
const arrival = (parent: any): Promise<void> =>
  (parent._a ||= new Promise<void>((resolve) => {
    const doc = parent.ownerDocument
    const done = () => {
      observer.disconnect()
      doc.removeEventListener('DOMContentLoaded', done)
      parent._a = 0
      resolve()
    }
    const observer = new MutationObserver(done)
    observer.observe(parent, { childList: true })
    doc.addEventListener('DOMContentLoaded', done)
  }))

/** Development: a document without a window, where an element that is made to look at loads nothing. */
let inert: any

/** The hydration of one root. `prefix` starts the ids of `useId`. `tell`: the `onRecoverableError` of the root. */
function hydration(prefix: string, tell: HydrateRootOptions['onRecoverableError'], fs: HydrateRootOptions['formState']): Hydration {
  /** The first render has not been committed: it hydrates the container. */
  let first = true
  /** Hydrating: fibers take their nodes from the server's markup. */
  let on = false
  /** The next node of the server's markup. */
  let at: any
  /** The fiber that hydration was turned off for: it goes on after it. */
  let resume: Fiber | null = null
  /** The fiber whose markup is elsewhere, in the head, and where to go on after it. */
  let away: Fiber | null = null
  let ret: any
  /** Where to go on after the `<head>`. */
  let out: any
  /** Nodes of the server's markup that nothing took, to remove in the commit. */
  let stale: any[] = []
  /** The container of the root. */
  let box: any
  /**
   * What `onRecoverableError` is told: for the root and for each boundary that the client renders
   * again because the markup did not match, a message, and how many boundaries the server left to
   * the client.
   */
  let errors: Error[] = []
  let gaveUp = new Set<any>()
  /** The message about the markup that did not match, until the render that it threw away is rendered again. */
  let last: any
  /** The boundaries whose content the client renders, as its markup did not match. */
  const failed = new WeakSet<Fiber>()
  /**
   * Nodes of others, which are left alone (extensions, scripts): in the document, the head and the
   * body, anything; in the container, elements.
   */
  const foreign = (n: any) => {
    const p = n.parentNode
    return p.nodeType === 9 || /^(html|head|body)$/.test(p.localName) || (p === box && n.nodeType === 1)
  }
  const miss = (client?: any, server?: any, type?: string) => {
    // What goes into the head is not hydrated in React: the client corrects it, and goes on.
    if (away) return
    last =
      DEV && process.env.NODE_ENV !== 'production'
        ? hydrationMismatch(type ? `<${type}>` : client, server || undefined)
        : "Hydration failed because the server rendered HTML didn't match the client."
    throw self
  }
  /** For each boundary of this render: `[on, at, stale.length, resume]` when it was begun, then the marker that ends it. */
  const marks = new WeakMap<Fiber, any[]>()

  const drop = (n: any) => {
    // The preloads that the server wrote for the head stay, as in React, and so do hidden inputs,
    // which are the fields that a Server Action has the browser send.
    if (!foreign(n) && n.rel !== 'preload' && !hidden(n)) {
      stale.push(n)
      // An element or a text that the client does not render. Not what may be for the head.
      if (n.nodeType === 1 ? !HEAD.test(n.localName) : n.nodeType === 3 && /\S/.test(n.data)) miss(undefined, n)
    }
  }
  /**
   * Takes the next node that `ok` accepts. Text and comments in front of it are dropped. An element
   * that is in the way, or the marker of a boundary, means that the node is not there. Where there
   * may be elements of others, those are passed over, unless `strict`. The server's preloads
   * always are.
   */
  const claim = (ok: (n: any, mark: string) => any, strict?: any) => {
    for (let n = at; n; n = n.nextSibling) {
      const k = mark(n)
      if (ok(n, k)) {
        for (; at !== n; at = at.nextSibling) drop(at)
        return n
      }
      if (/^([$?]|\/\$)/.test(k) || (n.nodeType === 1 && n.rel !== 'preload' && !hidden(n) && !foreign(n) && (strict || !HEAD.test(n.localName)))) return
    }
  }
  /** Drops what is left, up to `end`. */
  const sweep = (end?: any) => {
    for (; at && at !== end; at = at.nextSibling) drop(at)
  }

  const self: Hydration = {
    get on_() {
      return on
    },
    get first_() {
      return first
    },
    reset_() {
      on = false
      resume = away = null
      stale = []
      errors = []
      gaveUp.clear()
    },
    miss_: miss,
    hydrating_(f) {
      const m = marks.get(f)
      return m && m[4]
    },
    fail_(f, e) {
      // What the first render throws where it does not hydrate: as in React, the root is rendered
      // again, and what that render found is forgotten.
      if (!on && !f) {
        errors = []
        gaveUp.clear()
      }
      errors.push(
        e === self
          ? Error(last)
          : Error('There was an error while hydrating but riakuto was able to recover by instead client rendering ' + (f ? 'from the nearest Suspense boundary.' : 'the entire root.'), { cause: e }),
      )
      if (f) failed.add(f)
      else {
        first = on = false
        stale = []
        resume = away = null
      }
    },
    drop_() {
      errors = []
    },
    root_(container) {
      box = container
      if (first) {
        on = true
        at = container.firstChild
      }
    },
    save_(f) {
      marks.set(f, [on, at, stale.length, resume])
    },
    restore_(f) {
      ;[on, at, stale.length, resume] = marks.get(f)!
    },
    caught_(f) {
      let end = at
      self.restore_(f)
      if (!on) return
      // An error boundary caught what its content threw, which is not what was hydrated: what the
      // content took of the server's markup goes, with the boundaries that the server left to the
      // client in there, and the boundary renders what it shows instead, as React does.
      const p = at && at.parentNode
      for (let n = end; n && n.parentNode !== p; n = n.parentNode) end = n.parentNode && n.parentNode.nextSibling
      for (; at && at !== end; at = at.nextSibling) {
        stale.push(at)
        for (const s of gaveUp) if (at.contains(s)) gaveUp.delete(s)
      }
      on = false
      resume = f
    },
    off_(f, node) {
      if (node) {
        away = f
        ret = at
        at = node.firstChild
      } else if (on) {
        on = false
        resume = f
        return true
      }
    },
    back_(f) {
      if (away === f) {
        away = null
        sweep()
        at = ret
      }
      if (resume === f) {
        resume = null
        on = true
      }
    },
    element_(type, props) {
      // A hidden input of the server is the one that the client renders only when it has the same name, as in React.
      // Where others may put things (the head), as in React, a link is the one with the same `rel` and `href`, and an
      // async script, the one with the same `src`; a resource is no element of a component's.
      const n =
        on &&
        claim(
          (n) =>
            n.localName === type &&
            (!hidden(n) || (props.type === 'hidden' && n.name === (props.name ?? '') + '')) &&
            !(
              foreign(n) &&
              (n.matches('[data-precedence]') ||
                (type === 'link'
                  ? [n.getAttribute('rel'), n.getAttribute('href')] + '' !== [props.rel, props.href] + ''
                  : type === 'script' && n.async && [n.getAttribute('src')] + '' !== [props.src] + ''))
            ),
        )
      if (n) at = n.firstChild
      return n
    },
    single_(n) {
      if (!on) return
      // What is in an <html> or a <body> is hydrated where it is; the <head> is a place of its own.
      if (n.localName === 'head') {
        out = at
        at = n.firstChild
      }
      return 1
    },
    close_(node, kept) {
      // As in React, what is left in a form (the inputs of an action) or a button is not looked
      // at, nor what is left in a singleton, which is the document's.
      if (SINGLE.test(node.localName)) {
        if (node.localName === 'head') at = out
      } else {
        if (!kept && !/^(form|button)$/.test(node.localName)) sweep()
        at = node.nextSibling
      }
    },
    form_(initial) {
      // With `formState`, the server writes a comment for each `useActionState`, in front of what
      // the component renders: `F!` for the one that the state is for.
      if (!fs) return initial
      const n = claim((_, k) => /^F!?$/.test(k))
      if (!n) return miss(), initial
      at = n.nextSibling
      return n.data[1] ? fs[0] : initial
    },
    text_() {
      const n = on && claim((n) => n.nodeType === 3, 1)
      if (n) at = n.nextSibling
      return n
    },
    boundary_(f, a, captured, changed) {
      if (a) {
        on = true
        for (at = a; !mark(at); at = at.nextSibling);
      }
      if (!on) return
      const m = marks.get(f)!
      const s = claim((_, k) => k[0] === '$' || k.startsWith('?s'))
      const k = s ? mark(s) : ''
      const r = s && range(a || s)
      const e = s && r[r.length - 1]
      if (s) at = e.nextSibling
      m[4] = 0
      const x = (a && changed > 1) || failed.has(f)
      if (!x && (k[0] === '?' ? !(a && changed) && s.ownerDocument.readyState === 'loading' : k === '$' && captured)) {
        // It stays as it is: until its content arrives from the server, or until what suspended is ready.
        on = m[0]
        if (k[0] !== '?') return [a || s]
        // The parser will replace the markers, so the place is kept by a node in front of them.
        if (!a) s.before((a = s.ownerDocument.createComment('')))
        return [a, arrival(s.parentNode)]
      }
      if (k === '$' && !x) {
        // The content is there: hydrate it.
        stale.push(a || s, s)
        at = s.nextSibling
        m[4] = e
        return 0
      }
      // The server left the content to the client (`$!`), or it will not arrive any more, or its
      // markup is not what the client renders: it is rendered here. (Without a boundary in the
      // markup, `miss` throws.)
      if (s) stale.push(...r)
      else miss(0, 0, 'Suspense')
      // The digest of the server's error, which is '' for `browser()`: that is not reported.
      if (k === '$!' && (s._g = s.nextSibling?.dataset?.dgst) !== '') gaveUp.add(s)
      on = false
      if (m[0]) resume = f
      return 1
    },
    end_(f) {
      // A boundary has the marker that ends it when its content was hydrated. The root has none,
      // and leaves what is after its last node, but for templates of content that never arrived.
      const m = marks.get(f)
      if (on && (!m || m[4])) {
        if (!m) for (; at; at = at.nextSibling) if (at.localName === 'template' && at.hasAttribute('for')) stale.push(at)
        if (m) {
          sweep(m[4])
          if (at) {
            stale.push(at)
            at = at.nextSibling
          }
          m[4] = 0
        }
        on = !!m && m[0]
      }
    },
    range_: range,
    listen_:
      DEV && process.env.NODE_ENV !== 'production'
        ? (node, props) => {
            hydrateProps(node, props)
            // An element with the props of the client, in a document that loads nothing: not a
            // custom element, which would be constructed for it.
            if (!props.suppressHydrationWarning && !node.localName.includes('-') && !props.is) {
              const probe = (inert ||= node.ownerDocument.implementation.createHTMLDocument('')).createElementNS(node.namespaceURI, node.localName)
              updateProps(probe, {}, props)
              checkAttributes(node, probe, props)
            }
          }
        : hydrateProps,
    commit_() {
      // A resource stays wherever the server put it, and so does a title, meta or link that the client took.
      for (const n of stale) n._h || (n.matches && n.matches('[data-precedence],script[async]')) || n.remove()
      first = false
      // As in React, `onRecoverableError` is told about each render that markup which was not what
      // the client renders threw away, and about each boundary that the server left to the client.
      // Without it, a development build says what differed.
      if (tell) {
        const info = { componentStack: '' }
        if (DEV && process.env.NODE_ENV !== 'production')
          Object.defineProperty(info, 'digest', {
            get: () =>
              console.error(
                'You are accessing "digest" from the errorInfo object passed to onRecoverableError. This property is no longer provided as part of errorInfo but can be accessed as a property of the Error instance itself.',
              ),
          })
        for (const e of errors) tell(e, info)
        gaveUp.forEach((s) => {
          const e: any = Error(GAVE_UP)
          if (s._g) e.digest = s._g
          tell(e, info)
        })
      } else if (DEV && process.env.NODE_ENV !== 'production') errors.forEach((e) => warn(e.message))
      errors = []
      gaveUp.clear()
    },
    // Where the component is in the tree, which is the same on the server whatever is rendered
    // first: the index of each fiber on the way down from the root. One that is not 0 is written
    // in base 32 between two `x`, with the number of zeros in a row in between. `serverRender` in
    // core.ts is given the same by server.ts.
    id_(f) {
      let id = ''
      let z = 0
      for (; f.parent_; f = f.parent_) {
        if (f.index_) {
          id = 'x' + f.index_.toString(32) + 'x' + (z || '') + id
          z = 0
        } else z++
      }
      return prefix + (z || '') + id
    },
  }
  return self
}

/**
 * Renders `children` into the markup that the server rendered them to, which is in `container`:
 * the elements stay, and get their event handlers and refs. Where the markup is not what the
 * client renders, the client renders it again, from the nearest Suspense boundary or the root.
 */
export function hydrateRoot(container: Container | Document, children: ReactNode, options?: HydrateRootOptions): Root {
  const o = options || {}
  const root = makeRoot(container, o, hydration((o.identifierPrefix || '') + 'R_', o.onRecoverableError, o.formState))
  root.render(children)
  return root
}
