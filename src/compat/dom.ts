// `riakuto/compat/dom`: alias `react-dom` to this module.
import './setup.js'
import { browser, createPortal, flushSync, preconnect, prefetchDNS, preinit, preinitModule, preload, preloadModule, useActionState, useFormStatus } from '../index.js'
import { version } from './react.js'
import * as ReactDOM from './dom.js'

export { browser, createPortal, flushSync, useFormStatus, version }
export const useFormState = useActionState
export { preconnect, prefetchDNS, preinit, preinitModule, preload, preloadModule }
export const unstable_batchedUpdates = <R>(fn: (...args: any[]) => R, ...args: any[]): R => fn(...args)
export { requestFormReset } from '../core.js'

/**
 * What React Server Components (`react-server-dom-*`) call when the server has said what the page
 * will need: React's dispatcher of resource hints, in the form of its arguments. Nothing else of
 * React's internals is here. Unused, it is shaken out of a bundle.
 */
export const __DOM_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE = {
  d: {
    D: prefetchDNS,
    C: (href: string, crossOrigin?: any) => preconnect(href, { crossOrigin }),
    L: (href: string, as: any, options?: any) => preload(href, { ...options, as }),
    m: preloadModule,
    X: (src: string, options?: any) => preinit(src, { ...options, as: 'script' }),
    S: (href: string, precedence?: string, options?: any) => preinit(href, { ...options, as: 'style', precedence }),
    M: preinitModule,
  },
}

/** The module itself, as with `react` (index.ts). */
export default ReactDOM as Omit<typeof import('./dom.js'), 'default'>
