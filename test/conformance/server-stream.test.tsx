// @vitest-environment node
// The rest of `react-dom/server`: renderToStaticMarkup, renderToPipeableStream, and what
// renderToReadableStream sends when it is read after everything is ready. (What is sent earlier
// differs by design: React moves the content of a boundary into place with a script, riakuto
// with a `<template for>`; see test/stream.test.tsx.)
import { Writable } from 'node:stream'
import { Suspense, use, useId, type ReactNode } from 'react'
import { preload, preloadModule } from 'react-dom'
import * as server from 'react-dom/server'
import { renderToPipeableStream, renderToReadableStream, renderToStaticMarkup, renderToString, version } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

const never = new Promise<never>(() => {})
const Suspend = (): ReactNode => use(never)
const Boom = (): ReactNode => {
  throw new Error('boom')
}
const Show = ({ of }: { of: Promise<ReactNode> }) => use(of)
const Id = () => <i id={useId()} />
const later = <T,>(value: T, ms = 5) => new Promise<T>((r) => setTimeout(() => r(value), ms))
const tick = (ms = 0) => new Promise<void>((r) => setTimeout(r, ms))
/** In development, React describes on the template why the content is missing. */
const plain = (html: string) => html.replace(/<template[^>]*>/g, '<template>')
/** React gives the first of the bootstrap scripts an id. */
const scripts = (html: string) => html.replace(' id="_R_"', '')

/** A destination that keeps what it is sent. `slow`: it asks the stream to wait after every chunk. */
function sink(slow = false) {
  const chunks: string[] = []
  const w = new Writable({
    highWaterMark: slow ? 1 : undefined,
    write(chunk, _encoding, done) {
      chunks.push(chunk.toString())
      slow ? setTimeout(done, 1) : done()
    },
  })
  const ended = new Promise<string>((res, rej) => {
    w.on('finish', () => res(chunks.join('')))
    w.on('error', rej)
  })
  return Object.assign(w, { chunks, ended })
}

type When = 'onShellReady' | 'onAllReady' | 'atOnce'
/** Renders to a destination that is piped to at `when`. `html` is everything that was sent. */
function pipe(element: ReactNode, when: When = 'onAllReady', options: Parameters<typeof renderToPipeableStream>[1] = {}, dest = sink()) {
  const events: string[] = []
  const go = (name: When) => name === when && stream.pipe(dest)
  let done!: () => void
  /** Resolved when the render is over: everything is ready, or the shell failed. */
  const over = new Promise<void>((r) => (done = r))
  const stream = renderToPipeableStream(element, {
    ...options,
    onShellReady() {
      events.push('shell')
      go('onShellReady')
    },
    onShellError(e) {
      events.push('shellError: ' + (e as Error).message)
      done()
    },
    onAllReady() {
      events.push('all')
      go('onAllReady')
      done()
    },
    onError(e) {
      events.push('error: ' + (e as Error).message)
    },
  })
  go('atOnce')
  return { events, stream, dest, over, html: dest.ended }
}

it('has the exports of react-dom/server', () => {
  expect(version).toMatch(/^19\./)
  for (const name of ['renderToString', 'renderToStaticMarkup', 'renderToReadableStream', 'renderToPipeableStream', 'resume', 'resumeToPipeableStream'] as const)
    expect(typeof server[name], name).toBe('function')
})

describe('renderToStaticMarkup', () => {
  it('writes no comment between texts or around a boundary', () => {
    expect(renderToStaticMarkup(<div>a{'b'}{1}</div>)).toBe('<div>ab1</div>')
    expect(renderToStaticMarkup(<div>a<Suspense fallback="no">yes{'x'}</Suspense>b</div>)).toBe('<div>ayesxb</div>')
    expect(renderToStaticMarkup(<>{'a'}{'b'}</>)).toBe('ab')
  })

  it('writes the fallback of a boundary whose content suspends or throws, and nothing else', () => {
    expect(renderToStaticMarkup(<div>a<Suspense fallback="no"><Suspend /></Suspense>b</div>)).toBe('<div>anob</div>')
    expect(renderToStaticMarkup(<div><Suspense fallback={<b>no</b>}><Boom /></Suspense></div>)).toBe('<div><b>no</b></div>')
  })

  it('writes elements as renderToString does', () => {
    const app = (
      <form className="a" style={{ marginTop: 1 }}>
        <pre>{'\nx'}</pre>
        <select defaultValue="b">
          <option>a</option>
          <option>b</option>
        </select>
        <input defaultChecked type="checkbox" />
        <Id />
      </form>
    )
    expect(renderToStaticMarkup(app)).toBe(renderToString(app))
    expect(renderToStaticMarkup(<Id />, { identifierPrefix: 'p' })).toBe(renderToString(<Id />, { identifierPrefix: 'p' }))
  })

  it('throws an error, and when something suspends outside of a boundary', () => {
    expect(() => renderToStaticMarkup(<Boom />)).toThrow('boom')
    expect(() => renderToStaticMarkup(<Suspend />)).toThrow(/suspended/)
    expect(renderToStaticMarkup(<p>again</p>)).toBe('<p>again</p>')
  })

  it('does not change what renderToString writes afterwards', () => {
    renderToStaticMarkup(<div>a{'b'}</div>)
    expect(renderToString(<div>a{'b'}<Suspense>c</Suspense></div>)).toBe('<div>a<!-- -->b<!--$-->c<!--/$--></div>')
  })
})

describe('renderToPipeableStream', () => {
  it('sends what does not suspend as renderToString does', async () => {
    const app = (
      <div className="a">
        a{'b'}
        <Suspense fallback="no">yes</Suspense>
      </div>
    )
    const { events, html } = pipe(app, 'onShellReady')
    expect(await html).toBe(renderToString(app))
    expect(events).toEqual(['shell', 'all'])
  })

  it('returns the destination from pipe, and takes only one', async () => {
    const stream = renderToPipeableStream(<i />)
    const dest = sink()
    expect(stream.pipe(dest)).toBe(dest)
    expect(() => stream.pipe(sink())).toThrow('React currently only supports piping to one writable stream.')
    expect(await dest.ended).toBe('<i></i>')
  })

  it('can be piped before the shell is ready', async () => {
    const { events, html } = pipe(<p><Show of={later(<b>data</b>)} /></p>, 'atOnce')
    expect(events).toEqual([])
    expect(await html).toBe('<p><b>data</b></p>')
    expect(events).toEqual(['shell', 'all'])
  })

  it('has no fallbacks when it is piped once everything is ready', async () => {
    const { events, html } = pipe(
      <div>
        <Suspense fallback="no">
          <Show of={later(<b>yes</b>)} />
        </Suspense>
        <Suspense fallback="no">
          <Suspense fallback="no"><Show of={later(<i>inner</i>, 10)} /></Suspense>
        </Suspense>
      </div>,
    )
    expect(await html).toBe('<div><!--$--><b>yes</b><!--/$--><!--$--><!--$--><i>inner</i><!--/$--><!--/$--></div>')
    expect(events).toEqual(['shell', 'all'])
  })

  it('is ready with the shell before the content of a boundary', async () => {
    const { events, over } = pipe(<Suspense fallback="no"><Show of={later('yes', 20)} /></Suspense>, 'onAllReady')
    await tick(5)
    expect(events).toEqual(['shell'])
    await over
    expect(events).toEqual(['shell', 'all'])
  })

  it('waits for a slow destination', async () => {
    const dest = sink(true)
    const { html } = pipe(
      <div>
        <Suspense fallback="no"><Show of={later(<b>one</b>)} /></Suspense>
        <Suspense fallback="no"><Show of={later(<b>two</b>, 15)} /></Suspense>
        <Suspense fallback="no"><Show of={later(<b>three</b>, 30)} /></Suspense>
      </div>,
      'onShellReady',
      {},
      dest,
    )
    const sent = await html
    for (const text of ['one', 'two', 'three']) expect(sent).toContain(`<b>${text}</b>`)
    expect(dest.chunks.length).toBeGreaterThan(1)
  })

  it('leaves the fallback of a boundary whose content fails, and reports the error', async () => {
    const { events, html } = pipe(<div><Suspense fallback="no"><Boom /></Suspense></div>)
    expect(plain(await html)).toBe('<div><!--$!--><template></template>no<!--/$--></div>')
    expect(events).toEqual(['error: boom', 'shell', 'all'])
  })

  it('reports a shell that fails, and destroys a destination that was piped to', async () => {
    const first = pipe(<div><Boom /></div>)
    await first.over
    expect(first.events).toEqual(['error: boom', 'shellError: boom'])

    const second = pipe(<div><Boom /></div>, 'atOnce')
    await expect(second.html).rejects.toThrow('boom')
    expect(second.dest.destroyed).toBe(true)
    expect(second.events).toEqual(['error: boom', 'shellError: boom'])
  })

  it('ends with the fallbacks when it is aborted', async () => {
    const { events, stream, html } = pipe(<div><Suspense fallback="no"><Suspend /></Suspense></div>)
    await tick()
    expect(events).toEqual(['shell'])
    stream.abort(new Error('stop'))
    expect(plain(await html)).toBe('<div><!--$!--><template></template>no<!--/$--></div>')
    expect(events).toEqual(['shell', 'error: stop', 'all'])
  })

  it('tells onError once for each boundary that it leaves to the client when it is aborted', async () => {
    const { events, stream, over } = pipe(
      <div>
        <Suspense fallback="a">
          <Suspend />
          <Suspend />
        </Suspense>
        <Suspense fallback="b">
          <Suspend />
        </Suspense>
      </div>,
    )
    await tick()
    stream.abort(new Error('stop'))
    await over
    expect(events).toEqual(['shell', 'error: stop', 'error: stop', 'all'])
  })

  it('tells onError about each thing that the shell waits for when it is aborted before the shell is ready', async () => {
    const { events, stream, over } = pipe(
      <div>
        <Suspend />
        <Suspend />
      </div>,
    )
    await tick()
    stream.abort(new Error('stop'))
    await over
    // React tells onShellError after the first of them, riakuto after all of them.
    expect(events.toSorted()).toEqual(['error: stop', 'error: stop', 'shellError: stop'])
  })

  it('gives a reason to an abort that has none', async () => {
    const { events, stream, over } = pipe(<Suspense fallback="no"><Suspend /></Suspense>)
    await tick()
    stream.abort()
    await over
    expect(events).toEqual(['shell', 'error: The render was aborted by the server without a reason.', 'all'])
  })

  it('fails the shell when it is aborted before the shell is ready', async () => {
    const { events, stream, over } = pipe(<div><Suspend /></div>)
    await tick()
    stream.abort(new Error('stop'))
    await over
    expect(events).toEqual(['error: stop', 'shellError: stop'])
  })

  it('stops rendering when the destination is closed', async () => {
    const { events, dest, over } = pipe(<div><Suspense fallback="no"><Suspend /></Suspense></div>, 'onShellReady')
    await tick()
    dest.destroy()
    await over
    expect(events).toEqual(['shell', 'error: The destination stream closed early.', 'all'])
  })

  it('starts the ids with the identifierPrefix', async () => {
    const { html } = pipe(<Id />, 'onShellReady', { identifierPrefix: 'p' })
    expect(await html).toBe(renderToString(<Id />, { identifierPrefix: 'p' }))
  })

  it('sends the bootstrap scripts after the shell', async () => {
    const { html } = pipe(<div>x</div>, 'onShellReady', {
      bootstrapScriptContent: 'var a = "</script>"',
      bootstrapScripts: ['/a.js', { src: '/b.js', integrity: 'sha', crossOrigin: 'anonymous' }],
      bootstrapModules: ['/m.js'],
      nonce: 'N',
    })
    expect(scripts(await html)).toBe(
      '<link rel="preload" as="script" fetchPriority="low" nonce="N" href="/a.js"/>' +
        '<link rel="preload" as="script" fetchPriority="low" nonce="N" href="/b.js" integrity="sha" crossorigin=""/>' +
        '<link rel="modulepreload" fetchPriority="low" nonce="N" href="/m.js"/>' +
        '<div>x</div><script nonce="N">var a = "</\\u0073cript>"</script><script src="/a.js" nonce="N" async=""></script>' +
        '<script src="/b.js" nonce="N" integrity="sha" crossorigin="" async=""></script><script type="module" src="/m.js" nonce="N" async=""></script>',
    )
  })

  it('starts a document with a doctype, and puts the bootstrap scripts inside of its body', async () => {
    const page = (
      <html>
        <head>
          <title>t</title>
        </head>
        <body>x</body>
      </html>
    )
    expect(await pipe(page).html).toBe('<!DOCTYPE html><html><head><title>t</title></head><body>x</body></html>')
    const { html } = pipe(page, 'onShellReady', { bootstrapScripts: ['/a.js'], bootstrapModules: [{ src: '/m.js', crossOrigin: 'use-credentials' }] })
    expect(scripts(await html)).toBe(
      '<!DOCTYPE html><html><head><link rel="preload" as="script" fetchPriority="low" href="/a.js"/>' +
        '<link rel="modulepreload" fetchPriority="low" href="/m.js" crossorigin="use-credentials"/><title>t</title></head><body>x<script src="/a.js" async=""></script>' +
        '<script type="module" src="/m.js" crossorigin="use-credentials" async=""></script></body></html>',
    )
  })
})

describe('renderToReadableStream', () => {
  const read = (stream: ReadableStream) => new Response(stream).text()

  it('has no fallbacks when it is read after allReady', async () => {
    const stream = await renderToReadableStream(
      <div>
        <Suspense fallback="no">
          <Show of={later(<b>yes</b>)} />
        </Suspense>
      </div>,
    )
    await stream.allReady
    expect(await read(stream)).toBe('<div><!--$--><b>yes</b><!--/$--></div>')
  })

  it('reads a promise that a component makes in its render as the one of its last try', async () => {
    // A promise made in render is new each time. When the component is rendered again after it suspended, `use` reads
    // the promise of the same place in the last try instead, which has settled: otherwise it would never finish.
    // React Router's server renders its payload this way.
    const Fresh = ({ n }: { n: number }) => (
      <b>
        {use(later(`a${n}`))}
        {use(later('b'))}
      </b>
    )
    const stream = await renderToReadableStream(
      <div>
        <Fresh n={1} />
        <Suspense fallback="no">
          <Fresh n={2} />
        </Suspense>
      </div>,
    )
    await stream.allReady
    expect(await read(stream)).toBe('<div><b>a1<!-- -->b</b><!--$--><b>a2<!-- -->b</b><!--/$--></div>')
  })

  it('sends the bootstrap scripts after the shell', async () => {
    const stream = await renderToReadableStream(<div>x</div>, { bootstrapModules: ['/m.js'], bootstrapScriptContent: 'go()' })
    expect(scripts(await read(stream))).toBe(
      '<link rel="modulepreload" fetchPriority="low" href="/m.js"/><div>x</div><script>go()</script><script type="module" src="/m.js" async=""></script>',
    )
  })

  it('preloads a bootstrap script once, also when a component asks for it', async () => {
    const App = () => {
      preloadModule('/m.js')
      preload('/a.js', { as: 'script' })
      return <p>x</p>
    }
    const stream = await renderToReadableStream(<App />, { bootstrapScripts: ['/a.js'], bootstrapModules: ['/m.js'] })
    expect(scripts(await read(stream))).toBe(
      '<link rel="preload" as="script" fetchPriority="low" href="/a.js"/><link rel="modulepreload" fetchPriority="low" href="/m.js"/>' +
        '<p>x</p><script src="/a.js" async=""></script><script type="module" src="/m.js" async=""></script>',
    )
  })

  it('writes the import map ahead of the scripts', async () => {
    const page = (
      <html>
        <head>
          <link rel="stylesheet" href="a.css" precedence="p" />
        </head>
        <body>
          <script async src="/s.js" />x
        </body>
      </html>
    )
    const stream = await renderToReadableStream(page, { importMap: { imports: { a: '/a.js</script>' } }, bootstrapModules: ['/m.js'] })
    expect(scripts(await read(stream))).toBe(
      '<!DOCTYPE html><html><head><link rel="stylesheet" href="a.css" data-precedence="p"/>' +
        '<script type="importmap">{"imports":{"a":"/a.js</\\u0073cript>"}}</script><link rel="modulepreload" fetchPriority="low" href="/m.js"/>' +
        '<script async="" src="/s.js"></script></head><body>x<script type="module" src="/m.js" async=""></script></body></html>',
    )
  })

  it('renders for the namespace that it is given', async () => {
    const shapes = (
      <>
        <circle className="c" strokeWidth={2} />
        <Suspense fallback="f">
          <g />
        </Suspense>
      </>
    )
    const svg = await renderToReadableStream(shapes, { namespaceURI: 'http://www.w3.org/2000/svg' })
    expect(await read(svg)).toBe('<circle class="c" stroke-width="2"></circle><!--$--><g></g><!--/$-->')
  })

  it('tells onError where the error was thrown', async () => {
    const stacks: string[] = []
    // React also says where in the source each component is; riakuto only has the names.
    const onError = (_e: unknown, info: { componentStack?: string | null }) => void stacks.push(info.componentStack!.replace(/ \(.*\)$/gm, ''))
    const Page = ({ children }: { children?: ReactNode }) => <main>{children}</main>
    const stream = await renderToReadableStream(
      <Page>
        <Suspense fallback="no">
          <p>
            <Boom />
          </p>
        </Suspense>
        <Suspense fallback="wait">
          <Show of={later(<Boom />)} />
        </Suspense>
      </Page>,
      { onError },
    )
    await stream.allReady
    expect(stacks).toEqual(['\n    at Boom\n    at p\n    at Suspense\n    at main\n    at Page', '\n    at Boom\n    at Show\n    at Suspense\n    at main\n    at Page'])
    await expect(renderToReadableStream(<Page><Boom /></Page>, { onError })).rejects.toThrow('boom')
    expect(stacks[2]).toBe('\n    at Boom\n    at main\n    at Page')
  })

  it('rejects when the shell fails', async () => {
    const errors: unknown[] = []
    await expect(renderToReadableStream(<Boom />, { onError: (e) => void errors.push((e as Error).message) })).rejects.toThrow('boom')
    expect(errors).toEqual(['boom'])
  })
})
