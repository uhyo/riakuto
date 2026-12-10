// `riakuto/compat/dom`: alias `react-dom` to this module.
import './setup'
import { createPortal, flushSync, preconnect, prefetchDNS, preinit, preinitModule, preload, preloadModule, useActionState, useFormStatus } from '../index'
import { version, unstable_batchedUpdates } from './react'

export { createPortal, flushSync, useFormStatus, version, unstable_batchedUpdates }
export const useFormState = useActionState
export { preconnect, prefetchDNS, preinit, preinitModule, preload, preloadModule }
export const requestFormReset = (form: HTMLFormElement) => form.reset()

export default {
  createPortal,
  flushSync,
  useFormStatus,
  useFormState,
  version,
  unstable_batchedUpdates,
  preconnect,
  prefetchDNS,
  preinit,
  preinitModule,
  preload,
  preloadModule,
  requestFormReset,
}
