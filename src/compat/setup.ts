// Side effects of the compat layer: make native events look enough like React's synthetic ones.
import { S } from '../dom'
import { wrap } from './class'

const noop = () => {}
function isDefaultPrevented(this: Event) {
  return this.defaultPrevented
}
function isPropagationStopped(this: Event) {
  return this.cancelBubble
}

S.on = (e: any) => {
  if (!e.nativeEvent) {
    e.nativeEvent = e
    e.persist = noop
    e.isDefaultPrevented = isDefaultPrevented
    e.isPropagationStopped = isPropagationStopped
  }
}

// React also calls onChange for a native `change` event that reports an edit no `input` event has
// reported, which is how tests (Testing Library's `fireEvent.change`) change a text control. The
// core only listens for `input`, so such an event is preceded by one. What `input` last reported
// is kept on the control (`_v`, and `_i` for a file input, whose value says nothing); a controlled
// value that was put back by a render is known from `defaultValue`, which follows it.
const doc = globalThis.document
if (doc) {
  doc.addEventListener(
    'input',
    ({ target: t }: any) => {
      t._i = 1
      t._v = t.value
      // The report of a radio button covers the ones it unchecked.
      for (const o of t.type === 'radio' && t.name ? t.getRootNode().querySelectorAll('input[type=radio]') : [t])
        if (o.name === t.name && o.form === t.form) o._k = o.checked
    },
    true,
  )
  // React calls onChange of a checkbox or radio button from `click`, when it finds a checked state
  // that it has not reported. A real click is followed by `input`, which the core listens for. A
  // `click` that is not a mouse event toggles nothing: it is how a library reports the state it
  // has just given to a hidden input (Radix UI does). Such a click is followed by an `input` when
  // the state differs from the last one reported (`_k`), which for a controlled input is its prop
  // and is otherwise the default until there has been a report.
  doc.addEventListener(
    'click',
    (e: any) => {
      const t = e.target
      const p = t._p
      if (
        e.bubbles &&
        !('button' in e) &&
        (t.type === 'checkbox' || t.type === 'radio') &&
        t.checked !== (p && p.checked != null ? !!p.checked : '_k' in t ? t._k : t.defaultChecked)
      )
        t.dispatchEvent(new Event('input', { bubbles: true }))
    },
    true,
  )
  doc.addEventListener(
    'change',
    ({ target: t }: any) => {
      const type = t.type
      if (t.localName === 'textarea' || (t.localName === 'input' && type !== 'checkbox' && type !== 'radio')) {
        if (type === 'file' ? !t._i : t.value !== t._v && t.value !== t.defaultValue) t.dispatchEvent(new Event('input', { bubbles: true }))
        t._i = 0
      }
    },
    true,
  )
}

// An element keeps the class as its type; the reconciler asks for the function to call when it renders one.
S.w = wrap
