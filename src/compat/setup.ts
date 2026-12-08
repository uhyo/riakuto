// Side effects of the compat layer: make native events look enough like React's synthetic ones.
import { S } from '../dom'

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
