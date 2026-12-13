// `riakuto/compat/static`: alias `react-dom/static` to this module.
import './setup.js'
import { prerender as pre, resumeAndPrerender as again, type PostponedState, type PrerenderOptions, type ResumeOptions } from '../server.js'
import { version } from './react.js'

export { version }

/** As in React: the prelude is everything once it is all ready, or what was ready when `signal` aborted it. */
export const prerender = (children: any, options?: PrerenderOptions) => pre(children, options)

export const resumeAndPrerender = (children: any, postponedState: PostponedState, options?: Omit<ResumeOptions, 'nonce'>) => again(children, postponedState, options)

/**
 * A `Readable` of Node for a stream of the web. `stream` of Node is taken from the process when it is
 * needed, not imported, so that this module can be bundled for any runtime.
 */
const readable = (s: ReadableStream<Uint8Array>) => {
  const node = (globalThis as any).process?.getBuiltinModule?.('node:stream')
  if (!node) throw Error('A stream of Node needs Node.js 20.16 or later. Elsewhere, use prerender.')
  return node.Readable.fromWeb(s)
}

/** `prerender`, with the prelude as a `Readable` of Node. */
export async function prerenderToNodeStream(children: any, options: Omit<PrerenderOptions, 'onHeaders'> & { onHeaders?: (headers: { Link?: string }) => void } = {}) {
  const f = options.onHeaders
  const { prelude, postponed } = await pre(children, { ...options, onHeaders: f && ((h) => f(h.has('link') ? { Link: h.get('link')! } : {})) })
  return { prelude: readable(prelude), postponed }
}

/** `resumeAndPrerender`, with the prelude as a `Readable` of Node. */
export async function resumeAndPrerenderToNodeStream(children: any, postponedState: PostponedState, options?: Omit<ResumeOptions, 'nonce'>) {
  const { prelude, postponed } = await again(children, postponedState, options)
  return { prelude: readable(prelude), postponed }
}

export default { version, prerender, prerenderToNodeStream, resumeAndPrerender, resumeAndPrerenderToNodeStream }
