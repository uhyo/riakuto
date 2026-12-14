// `riakuto/compat/dom` in an environment with the `react-server` condition, where React Server
// Components run: the resource hints, which the server of React Server Components (`react-server-dom-*`)
// takes from React's dispatcher below and sends to the client. Their options are checked as in React.
import { version } from './version.js'

const noop = () => {}
export const __DOM_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE: { d: Record<string, (...args: any[]) => any>; p: number; findDOMNode: null } = {
  d: {
    f: noop,
    r: () => {
      throw Error('Invalid form element. requestFormReset must be passed a form that was rendered by React.')
    },
    D: noop,
    C: noop,
    L: noop,
    m: noop,
    X: noop,
    S: noop,
    M: noop,
  },
  p: 0,
  findDOMNode: null,
}
const d = () => __DOM_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE.d

const str = (x: unknown) => (typeof x === 'string' ? x : undefined)
const crossOriginAs = (as: unknown, c: unknown) => (as === 'font' ? '' : typeof c === 'string' ? (c === 'use-credentials' ? c : '') : undefined)

export function prefetchDNS(href: string): void {
  if (typeof href === 'string') d().D(href)
}
export function preconnect(href: string, options?: { crossOrigin?: string }): void {
  if (typeof href === 'string') d().C(href, options ? crossOriginAs(undefined, options.crossOrigin) : null)
}
export function preload(href: string, options: any): void {
  if (typeof href === 'string' && options && typeof options === 'object' && typeof options.as === 'string') {
    const as = options.as
    d().L(href, as, {
      crossOrigin: crossOriginAs(as, options.crossOrigin),
      integrity: str(options.integrity),
      nonce: str(options.nonce),
      type: str(options.type),
      fetchPriority: str(options.fetchPriority),
      referrerPolicy: str(options.referrerPolicy),
      imageSrcSet: str(options.imageSrcSet),
      imageSizes: str(options.imageSizes),
      media: str(options.media),
    })
  }
}
export function preloadModule(href: string, options?: any): void {
  if (typeof href === 'string')
    if (options)
      d().m(href, {
        as: typeof options.as === 'string' && options.as !== 'script' ? options.as : undefined,
        crossOrigin: crossOriginAs(options.as, options.crossOrigin),
        integrity: str(options.integrity),
        nonce: str(options.nonce),
        fetchPriority: str(options.fetchPriority),
      })
    else d().m(href)
}
export function preinit(href: string, options: any): void {
  if (typeof href === 'string' && options && typeof options.as === 'string') {
    const as = options.as
    const crossOrigin = crossOriginAs(as, options.crossOrigin)
    const integrity = str(options.integrity)
    const fetchPriority = str(options.fetchPriority)
    if (as === 'style') d().S(href, str(options.precedence), { crossOrigin, integrity, fetchPriority })
    else if (as === 'script') d().X(href, { crossOrigin, integrity, fetchPriority, nonce: str(options.nonce) })
  }
}
export function preinitModule(href: string, options?: any): void {
  if (typeof href === 'string')
    if (typeof options === 'object' && options !== null) {
      if (options.as == null || options.as === 'script')
        d().M(href, {
          crossOrigin: crossOriginAs(options.as, options.crossOrigin),
          integrity: str(options.integrity),
          nonce: str(options.nonce),
          fetchPriority: str(options.fetchPriority),
        })
    } else if (options == null) d().M(href)
}
export { version }
