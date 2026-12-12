// `preload` and the others: what a component knows that the document will need, said before
// anything is rendered that needs it. In a browser the document gets a `<link>` for it, or the
// stylesheet or script itself; on the server it is written into the `<head>`. One of each, however
// often it is asked for.
import { S, acquire } from './dom.js'

export type CrossOrigin = 'anonymous' | 'use-credentials' | '' | undefined

export interface PreconnectOptions {
  crossOrigin?: CrossOrigin
}
export interface PreloadOptions {
  /** What it is: `'style'`, `'script'`, `'font'`, `'image'`, `'fetch'`, … */
  as: string
  crossOrigin?: CrossOrigin
  integrity?: string | undefined
  type?: string | undefined
  nonce?: string | undefined
  fetchPriority?: 'high' | 'low' | 'auto' | undefined
  /** For an image: these are loaded in place of `href`. */
  imageSrcSet?: string | undefined
  imageSizes?: string | undefined
  referrerPolicy?: string | undefined
  media?: string | undefined
}
export interface PreloadModuleOptions {
  /** `'script'` when left out. */
  as?: string | undefined
  crossOrigin?: CrossOrigin
  integrity?: string | undefined
  nonce?: string | undefined
}
export interface PreinitOptions {
  as: 'style' | 'script'
  /** For a stylesheet: where it goes among the others, as on `<link rel="stylesheet" precedence>`. `'default'` when left out. */
  precedence?: string | undefined
  crossOrigin?: CrossOrigin
  integrity?: string | undefined
  fetchPriority?: 'high' | 'low' | 'auto' | undefined
  nonce?: string | undefined
}
export interface PreinitModuleOptions {
  as?: 'script' | undefined
  crossOrigin?: CrossOrigin
  integrity?: string | undefined
  nonce?: string | undefined
}

/**
 * `first`, then the options, are the props of the element that is needed, with `last` in place of
 * what the options say. As in React, of `crossOrigin` only `use-credentials` is written out.
 */
const need = (type: string, first: any, options?: any, last?: any) => {
  const c = options && options.crossOrigin
  const props = { ...first, ...options, crossOrigin: typeof c === 'string' ? (c === 'use-credentials' ? c : '') : undefined, as: undefined, ...last }
  // The server takes it while it renders.
  if (!(S.rs && S.rs(type, props, 1)) && typeof document !== 'undefined') acquire(type, props, document)
}

/** The address of `href` will be looked up: `<link rel="dns-prefetch">`. */
export function prefetchDNS(href: string): void {
  if (href) need('link', { href, rel: 'dns-prefetch' })
}

/** There will be requests to the server of `href`: `<link rel="preconnect">`. */
export function preconnect(href: string, options?: PreconnectOptions): void {
  if (href) need('link', { rel: 'preconnect', href }, options)
}

/** `href` will be used, so it is downloaded now: `<link rel="preload">`. */
export function preload(href: string, options: PreloadOptions): void {
  const as = options && options.as
  // An image with `imageSrcSet` has no `href` to load, and a font is always loaded as from another origin.
  if (href && as) need('link', { rel: 'preload', href }, options, as === 'image' && options.imageSrcSet ? { as, href: undefined } : as === 'font' ? { as, crossOrigin: '' } : { as })
}

/** As `preload`, for a module: `<link rel="modulepreload">`. */
export function preloadModule(href: string, options?: PreloadModuleOptions): void {
  const as = options && options.as
  if (href) need('link', { rel: 'modulepreload', href }, options, as !== 'script' && { as })
}

/** `href` will be used, so it is downloaded and applied now: the stylesheet is put into the document, the script is run. */
export function preinit(href: string, options: PreinitOptions): void {
  const as = options && options.as
  if (href && as === 'style') need('link', { rel: 'stylesheet', href }, options, { precedence: options.precedence || 'default' })
  else if (href && as === 'script') need('script', { src: href, async: true }, options)
}

/** As `preinit`, for a module, which is run. */
export function preinitModule(href: string, options?: PreinitModuleOptions): void {
  if (href) need('script', { src: href, type: 'module', async: true }, options)
}
