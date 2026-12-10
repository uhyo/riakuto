// `riakuto/compat/server`: alias `react-dom/server` to this module.
import './setup'
import {
  renderToString as render,
  renderToStaticMarkup as renderStatic,
  renderToReadableStream as stream,
  type RenderToReadableStreamOptions,
  type RenderToStringOptions,
} from '../server'
import { version } from './react'

export { version }

export const renderToString = (children: any, options?: RenderToStringOptions): string => render(children, options)

export const renderToStaticMarkup = (children: any, options?: RenderToStringOptions): string => renderStatic(children, options)

/** As in React, except that the content of a boundary arrives as a `<template for>` instead of a script. */
export const renderToReadableStream = (children: any, options?: RenderToReadableStreamOptions) => stream(children, options)

export interface RenderToPipeableStreamOptions extends Omit<RenderToReadableStreamOptions, 'signal'> {
  /** Everything outside of Suspense boundaries is rendered: the time to set the status and to call `pipe`. */
  onShellReady?: () => void
  /** The shell failed, so there is nothing to send. */
  onShellError?: (error: unknown) => void
  /** Nothing is waiting for data any more. Calling `pipe` here sends a page without fallbacks. */
  onAllReady?: () => void
}

/** What `pipe` needs of a `Writable` of Node. */
export interface PipeDestination {
  write(chunk: Uint8Array): boolean
  end(): void
  on(event: 'drain' | 'close', listener: () => void): unknown
  destroy?(error?: any): unknown
  /** Of a compression stream: sends what it has buffered. */
  flush?(): void
}

export interface PipeableStream {
  pipe<W extends PipeDestination>(destination: W): W
  abort(reason?: unknown): void
}

/**
 * The stream of `renderToReadableStream`, for a response of Node: `pipe(res)`. No module of Node is
 * loaded, so it can be bundled for any runtime.
 */
export function renderToPipeableStream(children: any, options: RenderToPipeableStreamOptions = {}): PipeableStream {
  const { onShellReady, onShellError, onAllReady, ...rest } = options
  const ctrl = new AbortController()
  let piped = false
  const shell = stream(children, { ...rest, signal: ctrl.signal })
  shell.then(
    (s) => {
      onShellReady && onShellReady()
      s.allReady.then(onAllReady)
    },
    (e) => onShellError && onShellError(e),
  )
  const abort = (reason: unknown = Error('The render was aborted by the server without a reason.')) => ctrl.abort(reason)
  return {
    pipe(dest) {
      if (piped) throw Error('React currently only supports piping to one writable stream.')
      piped = true
      let closed = false
      /** Continues the loop below when the destination takes more, or is gone. */
      let wake: (() => void) | undefined
      const go = () => wake && wake()
      dest.on('drain', go)
      dest.on('close', () => {
        closed = true
        // Nobody is left to render for. This is also how a destination ends that got everything,
        // which the render has ended by then.
        abort(Error('The destination stream closed early.'))
        go()
      })
      shell.then(
        async (s) => {
          const reader = s.getReader()
          for (;;) {
            const { done, value } = await reader.read()
            if (closed) return reader.cancel()
            if (done) return dest.end()
            const more = dest.write(value)
            dest.flush && dest.flush()
            if (!more && !closed) await new Promise<void>((res) => (wake = res))
            wake = undefined
          }
        },
        (e) => dest.destroy && dest.destroy(e),
      )
      return dest
    },
    abort,
  }
}

const unsupported = (name: string) => () => {
  throw Error(name + ' is not supported by riakuto: nothing is postponed, so there is nothing to resume')
}
/** They continue a render that `prerender` of `react-dom/static` has postponed, which riakuto does not do. */
export const resume = unsupported('resume')
export const resumeToPipeableStream = unsupported('resumeToPipeableStream')

export default { version, renderToString, renderToStaticMarkup, renderToReadableStream, renderToPipeableStream, resume, resumeToPipeableStream }
