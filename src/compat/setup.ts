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
