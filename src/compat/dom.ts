// `riakuto/compat/dom`: alias `react-dom` to this module.
import './setup.js'
import { browser, createPortal, flushSync, preconnect, prefetchDNS, preinit, preinitModule, preload, preloadModule, useActionState, useFormStatus } from '../index.js'
import { version } from './react.js'
import * as ReactDOM from './dom.js'

export { browser, createPortal, flushSync, useFormStatus, version }
export const useFormState = useActionState
export { preconnect, prefetchDNS, preinit, preinitModule, preload, preloadModule }
export const unstable_batchedUpdates = <R>(fn: (...args: any[]) => R, ...args: any[]): R => fn(...args)
export const requestFormReset = (form: HTMLFormElement) => form.reset()

/** The module itself, as with `react` (index.ts). */
export default ReactDOM as Omit<typeof import('./dom.js'), 'default'>
