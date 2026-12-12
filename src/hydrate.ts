// Hydration: `hydrateRoot`, and what the reconciler asks while it renders such a root (`Hydration`
// in core.ts). Nothing else imports this file, so a bundle that does not use `hydrateRoot` is
// without it.
//
// The first render of the root takes the DOM nodes that the server's markup was parsed into,
// instead of creating them. `at` goes through the nodes as the fibers are rendered. A fiber that
// finds its node keeps it (a text that differs is corrected in the commit). One that does not is
// built as in a client render, with everything in it, and is inserted in the commit, where what
// the server sent and nothing took is removed (`stale`).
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
import { makeRoot, type Fiber, type Hydration } from './core'
import { hydrateProps, updateProps } from './dom'
import { DEV } from './env'
import { checkAttributes, hydrationMismatch, warn } from './dev'
import type { Container, HydrateRootOptions, ReactNode, Root } from './types'

/** What `onRecoverableError` is told about a boundary whose content the server left to the client. */
const GAVE_UP = 'The server could not finish this Suspense boundary. Switched to client rendering.'

/** What marks a boundary in the server's markup: the text of a comment, or `?` and the name of a processing instruction. */
const mark = (n: any): string => (n.nodeType === 8 ? n.data : n.nodeType === 7 ? '?' + n.target : '')
/** In the document, the head and the body there may be nodes of others (extensions, scripts): those are left alone. */
const foreign = (n: any) => (n = n.parentNode).nodeType === 9 || /^(html|head|body)$/.test(n.localName)

/**
 * Elements that may be what the server wrote for the head, in front of everything else, when
 * there was no `<head>` to write it into, or that a stream sent late: they are passed over, and the
 * client finds them by itself (`hoist` and `acquire` in dom.ts).
 */
const HEAD = /^(title|meta|link|style|script)$/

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
function hydration(prefix: string, tell: HydrateRootOptions['onRecoverableError']): Hydration {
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
  /** Nodes of the server's markup that nothing took, to remove in the commit. */
  let stale: any[] = []
  /** Where the markup was not what this render has, as messages, and how many boundaries the server left to the client. */
  let misses: string[] = []
  let gaveUp = 0
  /** What is in the container goes, as the root renders nothing. */
  let quiet = false
  const miss = (client?: any, server?: any, type?: string) => {
    if (!quiet)
      misses.push(
        DEV && process.env.NODE_ENV !== 'production'
          ? hydrationMismatch(type ? `<${type}>` : client, server || undefined)
          : "Hydration failed because the server rendered HTML didn't match the client.",
      )
  }
  /** For each boundary of this render: `[on, at, stale.length, resume]` when it was begun, then the marker that ends it. */
  const marks = new WeakMap<Fiber, any[]>()

  const drop = (n: any) => {
    // The preloads that the server wrote for the head stay, as in React.
    if (!foreign(n) && n.rel !== 'preload') {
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
      if (/^([$?]|\/\$)/.test(k) || (n.nodeType === 1 && n.rel !== 'preload' && (strict || !(foreign(n) || HEAD.test(n.localName))))) return
    }
  }
  /** Drops what is left, up to `end`. */
  const sweep = (end?: any) => {
    for (; at && at !== end; at = at.nextSibling) drop(at)
  }

  return {
    get on() {
      return on
    },
    reset() {
      on = false
      resume = away = null
      stale = []
      misses = []
      gaveUp = 0
    },
    miss,
    root(container, empty) {
      quiet = empty
      if (first) {
        on = true
        at = container.firstChild
      }
    },
    save(f) {
      marks.set(f, [on, at, stale.length, resume])
    },
    restore(f) {
      ;[on, at, stale.length, resume] = marks.get(f)!
    },
    off(f, node) {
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
    back(f) {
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
    element(type) {
      const n = on && claim((n) => n.localName === type)
      if (n) at = n.firstChild
      return n
    },
    close(node, kept) {
      if (!kept) sweep()
      at = node.nextSibling
    },
    text() {
      const n = on && claim((n) => n.nodeType === 3, 1)
      if (n) at = n.nextSibling
      return n
    },
    boundary(f, a, captured) {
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
      if (k[0] === '?' ? s.ownerDocument.readyState === 'loading' : k === '$' && captured) {
        // It stays as it is: until its content arrives from the server, or until what suspended is ready.
        on = m[0]
        if (k[0] !== '?') return [a || s]
        // The parser will replace the markers, so the place is kept by a node in front of them.
        if (!a) s.before((a = s.ownerDocument.createComment('')))
        return [a, arrival(s.parentNode)]
      }
      if (k === '$') {
        // The content is there: hydrate it.
        stale.push(a || s, s)
        at = s.nextSibling
        m[4] = e
        return 0
      }
      // The server left the content to the client (`$!`), or it will not arrive any more, or there
      // is no boundary in the markup: it is rendered here.
      if (s) stale.push(...r)
      else miss(0, 0, 'Suspense')
      if (k === '$!') gaveUp++
      on = false
      if (m[0]) resume = f
      return 1
    },
    end(f) {
      // The root has none. A boundary has the marker that ends it when its content was hydrated.
      const m = marks.get(f)
      if (on && (!m || m[4])) {
        sweep(m && m[4])
        if (m && at) {
          stale.push(at)
          at = at.nextSibling
        }
        on = !!m && m[0]
      }
    },
    range,
    props:
      DEV && process.env.NODE_ENV !== 'production'
        ? (node, props) => {
            hydrateProps(node, props)
            // An element with the props of the client, in a document that loads nothing: not a
            // custom element, which would be constructed for it.
            if (!props.suppressHydrationWarning && !node.localName.includes('-') && !props.is) {
              const probe = (inert ||= node.ownerDocument.implementation.createHTMLDocument('')).createElementNS(node.namespaceURI, node.localName)
              updateProps(probe, {}, props)
              checkAttributes(node, probe)
            }
          }
        : hydrateProps,
    commit() {
      // A resource stays wherever the server put it, and so does a title, meta or link that the client took.
      for (const n of stale) n._h || (n.matches && n.matches('[data-precedence],script[async]')) || n.remove()
      first = false
      // As in React, `onRecoverableError` is told once about markup that was not what the client
      // renders, and about each boundary that the server left to the client. Without it, a
      // development build says what differed.
      if (tell) {
        const info = { componentStack: '' }
        if (misses[0]) tell(Error(misses[0]), info)
        while (gaveUp--) tell(Error(GAVE_UP), info)
      } else if (DEV && process.env.NODE_ENV !== 'production') misses.forEach(warn)
      misses = []
      gaveUp = 0
    },
    // Where the component is in the tree, which is the same on the server whatever is rendered
    // first: the index of each fiber on the way down from the root. One that is not 0 is written
    // in base 32 between two `x`, with the number of zeros in a row in between. `serverRender` in
    // core.ts is given the same by server.ts.
    id(f) {
      let id = ''
      let z = 0
      for (; f.parent; f = f.parent) {
        if (f.index) {
          id = 'x' + f.index.toString(32) + 'x' + (z || '') + id
          z = 0
        } else z++
      }
      return prefix + (z || '') + id
    },
  }
}

/**
 * Renders `children` into the markup that the server rendered them to, which is in `container`:
 * the elements stay, and get their event handlers and refs. Where the markup is not what the
 * client renders, the client wins: a text is corrected, and an element that is missing is built.
 */
export function hydrateRoot(container: Container | Document, children: ReactNode, options?: HydrateRootOptions): Root {
  const o = options || {}
  const root = makeRoot(container, o, hydration((o.identifierPrefix || '') + 'R_', o.onRecoverableError))
  root.render(children)
  return root
}
