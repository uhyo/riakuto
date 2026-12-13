// `riakuto/compat/server`: alias `react-dom/server` to this module.
import './setup.js'
import {
  renderToString as render,
  renderToStaticMarkup as renderStatic,
  renderToReadableStream as stream,
  resume as resumeStream,
  type PostponedState,
  type RenderToReadableStreamOptions,
  type RenderToStringOptions,
  type ResumeOptions,
  type RiakutoReadableStream,
} from '../server.js'
import { version } from './react.js'

export { version }

export const renderToString = (children: any, options?: RenderToStringOptions): string => render(children, options)

export const renderToStaticMarkup = (children: any, options?: RenderToStringOptions): string => renderStatic(children, options)

/** As in React, except that the content of a boundary arrives as a `<template for>` instead of a script. */
export const renderToReadableStream = (children: any, options?: RenderToReadableStreamOptions) => stream(children, options)

export interface RenderToPipeableStreamOptions extends Omit<RenderToReadableStreamOptions, 'signal' | 'onHeaders'> {
  /** As in `renderToReadableStream`, with the headers as an object: `{ Link }`, or `{}`. */
  onHeaders?: (headers: { Link?: string }) => void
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
  const { onHeaders: f } = options
  return pipeable((signal, rest) => stream(children, { ...rest, signal, onHeaders: f && ((h) => f(h.has('link') ? { Link: h.get('link')! } : {})) }), options)
}

export interface ResumeToPipeableStreamOptions extends Omit<ResumeOptions, 'signal'>, Pick<RenderToPipeableStreamOptions, 'onShellReady' | 'onShellError' | 'onAllReady'> {}

/** `resume`, for a response of Node. */
export function resumeToPipeableStream(children: any, postponedState: PostponedState, options: ResumeToPipeableStreamOptions = {}): PipeableStream {
  return pipeable((signal, rest) => resumeStream(children, postponedState, { ...rest, signal }), options)
}

/** A stream of `render` that is piped to a destination of Node. */
function pipeable<O extends { onShellReady?: () => void; onShellError?: (e: unknown) => void; onAllReady?: () => void }>(
  render: (signal: AbortSignal, rest: Omit<O, 'onShellReady' | 'onShellError' | 'onAllReady'>) => Promise<RiakutoReadableStream>,
  options: O,
): PipeableStream {
  const { onShellReady, onShellError, onAllReady, ...rest } = options
  const ctrl = new AbortController()
  let piped = false
  const shell = render(ctrl.signal, rest)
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

/** Sends what `prerender` of `react-dom/static` postponed, after its prelude. */
export const resume = (children: any, postponedState: PostponedState, options?: ResumeOptions) => resumeStream(children, postponedState, options)

export default { version, renderToString, renderToStaticMarkup, renderToReadableStream, renderToPipeableStream, resume, resumeToPipeableStream }
