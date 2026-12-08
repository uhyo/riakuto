// `riakuto/compat/dom`: alias `react-dom` to this module.
import './setup'
import { createPortal, flushSync, useActionState, useFormStatus } from '../index'
import { version, unstable_batchedUpdates } from './react'

const noop = (..._args: any[]) => {}

export { createPortal, flushSync, useFormStatus, version, unstable_batchedUpdates }
export const useFormState = useActionState
// Resource hints are optimizations; without a resource system they do nothing.
export { noop as preconnect, noop as prefetchDNS, noop as preinit, noop as preinitModule, noop as preload, noop as preloadModule }
export const requestFormReset = (form: HTMLFormElement) => form.reset()

export default {
  createPortal,
  flushSync,
  useFormStatus,
  useFormState,
  version,
  unstable_batchedUpdates,
  preconnect: noop,
  prefetchDNS: noop,
  preinit: noop,
  preinitModule: noop,
  preload: noop,
  preloadModule: noop,
  requestFormReset,
}
