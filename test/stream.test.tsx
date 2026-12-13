// @vitest-environment node
// renderToReadableStream: what is sent, and when. test/fixtures/stream-page.tsx shows what a browser makes of it.
import { describe, expect, it } from 'vitest'
import { Suspense, createContext, lazy, use, useState, type ReactElement, type ReactNode } from 'riakuto'
import { renderToReadableStream, renderToStaticMarkup, renderToString } from 'riakuto/server'
import { deferred, tick } from './util'

/** Reads a stream chunk by chunk: `next()` is the next chunk, or null at the end. */
function reader(stream: ReadableStream<Uint8Array>) {
  const r = stream.getReader()
  const decoder = new TextDecoder()
  return async () => {
    const { done, value } = await r.read()
    return done ? null : decoder.decode(value)
  }
}
async function all(stream: ReadableStream<Uint8Array>) {
  const next = reader(stream)
  const chunks: string[] = []
  for (let c; (c = await next()) !== null; ) chunks.push(c)
  return chunks
}

const Show = ({ of }: { of: Promise<ReactNode> }) => use(of)

describe('renderToReadableStream', () => {
  it('sends what does not suspend as renderToString does', async () => {
    const app = (
      <div className="a">
        hi <Suspense fallback="no">{'there'}</Suspense>
      </div>
    )
    const stream = await renderToReadableStream(app)
    expect(await all(stream)).toEqual([renderToString(app)])
    expect(renderToString(app)).toBe('<div class="a">hi <!--$-->there<!--/$--></div>')
  })

  it('sends the fallback between processing instructions, then the content as a template', async () => {
    const d = deferred<ReactNode>()
    const stream = await renderToReadableStream(
      <main>
        <h1>Title</h1>
        <Suspense fallback={<i>wait</i>}>
          <p>
            <Show of={d.promise} />
          </p>
        </Suspense>
      </main>,
    )
    const next = reader(stream)
    expect(await next()).toBe('<main><h1>Title</h1><?start name="B:0"><i>wait</i><?end></main>')
    d.resolve(<b>data</b>)
    expect(await next()).toBe('<template for="B:0"><!--$--><p><b>data</b></p><!--/$--></template>')
    expect(await next()).toBe(null)
  })

  it('waits for what suspends outside of a boundary', async () => {
    const d = deferred<ReactNode>()
    let resolved = false
    const promise = renderToReadableStream(
      <p>
        a<Show of={d.promise} />c
      </p>,
    )
    promise.then(() => (resolved = true))
    await tick()
    expect(resolved).toBe(false)
    d.resolve('b')
    expect(await all(await promise)).toEqual(['<p>a<!-- -->b<!-- -->c</p>'])
  })

  it('has no fallbacks when it is read after allReady', async () => {
    const d = deferred<ReactNode>()
    const stream = await renderToReadableStream(
      <Suspense fallback="wait">
        <Show of={d.promise} />
      </Suspense>,
    )
    let ready = false
    stream.allReady.then(() => (ready = true))
    await tick()
    expect(ready).toBe(false)
    d.resolve('data')
    await stream.allReady
    expect(await all(stream)).toEqual(['<!--$-->data<!--/$-->'])
  })

  it('starts everything in a boundary at once, and sends the boundary when all of it is ready', async () => {
    const a = deferred<ReactNode>()
    const b = deferred<ReactNode>()
    let started = 0
    const Count = ({ of }: { of: Promise<ReactNode> }) => {
      started++
      return use(of)
    }
    const stream = await renderToReadableStream(
      <Suspense fallback="wait">
        <Count of={a.promise} />
        <Count of={b.promise} />
      </Suspense>,
    )
    expect(started).toBe(2)
    const next = reader(stream)
    expect(await next()).toBe('<?start name="B:0">wait<?end>')
    b.resolve('B')
    await tick()
    a.resolve('A')
    expect(await next()).toBe('<template for="B:0"><!--$-->A<!-- -->B<!--/$--></template>')
    expect(await next()).toBe(null)
  })

  it('sends a boundary inside of another one after it, or with it when it is ready by then', async () => {
    const outer = deferred<ReactNode>()
    const inner = deferred<ReactNode>()
    const app = (
      <Suspense fallback="outer…">
        <Show of={outer.promise} />
        <Suspense fallback="inner…">
          <Show of={inner.promise} />
        </Suspense>
      </Suspense>
    )
    let next = reader(await renderToReadableStream(app))
    expect(await next()).toBe('<?start name="B:0">outer…<?end>')
    outer.resolve(<b>outer</b>)
    expect(await next()).toBe('<template for="B:0"><!--$--><b>outer</b><?start name="B:1">inner…<?end><!--/$--></template>')
    inner.resolve('inner')
    expect(await next()).toBe('<template for="B:1"><!--$-->inner<!--/$--></template>')
    expect(await next()).toBe(null)

    // Now the inner one is ready first.
    const outer2 = deferred<ReactNode>()
    next = reader(
      await renderToReadableStream(
        <Suspense fallback="outer…">
          <Show of={outer2.promise} />
          <Suspense fallback="inner…">
            <Show of={inner.promise} />
          </Suspense>
        </Suspense>,
      ),
    )
    expect(await next()).toBe('<?start name="B:0">outer…<?end>')
    outer2.resolve('outer')
    expect(await next()).toBe('<template for="B:0"><!--$-->outer<!--$-->inner<!--/$--><!--/$--></template>')
    expect(await next()).toBe(null)
  })

  it('starts a document with a doctype, and keeps its closing tags until the end', async () => {
    const d = deferred<ReactNode>()
    const stream = await renderToReadableStream(
      <html>
        <head>
          <title>T</title>
        </head>
        <body>
          <Suspense fallback="wait">
            <Show of={d.promise} />
          </Suspense>
        </body>
      </html>,
    )
    const next = reader(stream)
    expect(await next()).toBe('<!DOCTYPE html><html><head><title>T</title></head><body><?start name="B:0">wait<?end>')
    d.resolve('data')
    expect(await next()).toBe('<template for="B:0"><!--$-->data<!--/$--></template></body></html>')
    expect(await next()).toBe(null)
  })

  it('keeps context, and renders a component again from the start', async () => {
    const Ctx = createContext('none')
    const d = deferred<string>()
    let renders = 0
    function Inner() {
      renders++
      const [state] = useState(() => 'state' + renders)
      return <i>{use(Ctx)} {use(d.promise)} {state}</i>
    }
    const stream = await renderToReadableStream(
      <Ctx value="ctx">
        <Suspense fallback="wait">
          <Inner />
        </Suspense>
      </Ctx>,
    )
    d.resolve('data')
    await stream.allReady
    expect(await all(stream)).toEqual(['<!--$--><i>ctx<!-- --> <!-- -->data<!-- --> <!-- -->state2</i><!--/$-->'])
  })

  it('waits for a lazy component and for a promise as a child', async () => {
    const d = deferred<{ default: () => ReactNode }>()
    const Lazy = lazy(() => d.promise)
    const child = deferred<ReactElement>()
    const stream = await renderToReadableStream(
      <Suspense fallback="wait">
        <Lazy />
        {child.promise}
      </Suspense>,
    )
    const next = reader(stream)
    expect(await next()).toBe('<?start name="B:0">wait<?end>')
    d.resolve({ default: () => <b>lazy</b> })
    child.resolve(<i>child</i>)
    expect(await next()).toBe('<template for="B:0"><!--$--><b>lazy</b><i>child</i><!--/$--></template>')
  })

  it('leaves the fallback of a boundary whose content fails, and reports the error', async () => {
    const d = deferred<ReactNode>()
    const other = deferred<ReactNode>()
    const errors: unknown[] = []
    const Boom = (): never => {
      throw new Error('now')
    }
    const stream = await renderToReadableStream(
      <>
        <Suspense fallback="a">
          <Boom />
        </Suspense>
        <Suspense fallback="b">
          <Show of={d.promise} />
        </Suspense>
        <Suspense fallback="c">
          <Show of={other.promise} />
        </Suspense>
      </>,
      { onError: (e) => errors.push((e as Error).message) },
    )
    const next = reader(stream)
    expect(await next()).toBe('<!--$!--><template></template>a<!--/$--><?start name="B:1">b<?end><?start name="B:2">c<?end>')
    d.reject(new Error('later'))
    // As in React, the client is told at once to render a boundary whose fallback it has.
    expect(await next()).toBe('<template for="B:1"><!--$!--><template></template><!--/$--></template>')
    other.resolve('C')
    expect(await next()).toBe('<template for="B:2"><!--$-->C<!--/$--></template>')
    expect(await next()).toBe(null)
    expect(errors).toEqual(['now', 'later'])
  })

  it('rejects when the shell fails, at once or later', async () => {
    const errors: unknown[] = []
    const Boom = (): never => {
      throw new Error('shell')
    }
    await expect(renderToReadableStream(<Boom />, { onError: (e) => errors.push(e) })).rejects.toThrow('shell')
    const d = deferred<ReactNode>()
    const promise = renderToReadableStream(<Show of={d.promise} />)
    d.reject(new Error('late'))
    await expect(promise).rejects.toThrow('late')
    expect(errors).toHaveLength(1)
  })

  it('waits for a fallback that suspends, as part of what is around it', async () => {
    const fb = deferred<ReactNode>()
    const d = deferred<ReactNode>()
    let resolved = false
    const promise = renderToReadableStream(
      <Suspense fallback={<Show of={fb.promise} />}>
        <Show of={d.promise} />
      </Suspense>,
    )
    promise.then(() => (resolved = true))
    await tick()
    expect(resolved).toBe(false)
    fb.resolve('wait')
    const next = reader(await promise)
    expect(await next()).toBe('<?start name="B:0">wait<?end>')
  })

  it('does not stream a boundary where a patch cannot go: SVG, MathML and text-only elements', async () => {
    const d = deferred<ReactNode>()
    const t = deferred<ReactNode>()
    const promise = renderToReadableStream(
      <html>
        <head>
          <title>
            <Suspense fallback="no">
              <Show of={t.promise} />
            </Suspense>
          </title>
        </head>
        <body>
          <svg>
            <Suspense fallback={<circle />}>
              <Show of={d.promise} />
            </Suspense>
            <foreignObject>
              <Suspense fallback="html">
                <Show of={new Promise<ReactNode>(() => {})} />
              </Suspense>
            </foreignObject>
          </svg>
        </body>
      </html>,
    )
    d.resolve(<rect />)
    t.resolve('Title')
    const next = reader(await promise)
    expect(await next()).toBe(
      '<!DOCTYPE html><html><head><title>Title</title></head><body><svg><!--$--><rect></rect><!--/$--><foreignObject><?start name="B:0">html<?end></foreignObject></svg>',
    )
  })

  it('ends with the fallbacks when it is aborted, and rejects when the shell is not ready', async () => {
    const errors: unknown[] = []
    const never = new Promise<ReactNode>(() => {})
    const abort = new AbortController()
    const stream = await renderToReadableStream(
      <body>
        <Suspense fallback="wait">
          <Show of={never} />
        </Suspense>
      </body>,
      { signal: abort.signal, onError: (e) => errors.push(e) },
    )
    const next = reader(stream)
    expect(await next()).toBe('<body><?start name="B:0">wait<?end>')
    abort.abort('enough')
    expect(await next()).toBe('<template for="B:0"><!--$!--><template></template><!--/$--></template></body>')
    expect(await next()).toBe(null)
    await stream.allReady
    expect(errors).toEqual(['enough'])

    // A boundary whose fallback the client has not got is one that the client renders.
    const unread = new AbortController()
    const late = await renderToReadableStream(
      <div>
        <Suspense fallback="wait">
          <Show of={never} />
        </Suspense>
      </div>,
      { signal: unread.signal },
    )
    unread.abort('enough')
    expect(await all(late)).toEqual(['<div><!--$!--><template></template>wait<!--/$--></div>'])

    const early = new AbortController()
    const promise = renderToReadableStream(<Show of={never} />, { signal: early.signal })
    early.abort(new Error('too slow'))
    await expect(promise).rejects.toThrow('too slow')
  })

  it('sends the bootstrap scripts after the shell, before the content of a boundary', async () => {
    const d = deferred<ReactNode>()
    const stream = await renderToReadableStream(
      <body>
        <Suspense fallback="wait">
          <Show of={d.promise} />
        </Suspense>
      </body>,
      { bootstrapScriptContent: 'a<b', bootstrapScripts: ['/a.js'], bootstrapModules: [{ src: '/m.js', integrity: 'sha' }], nonce: 'n' },
    )
    const next = reader(stream)
    expect(await next()).toBe(
      '<link rel="preload" as="script" fetchPriority="low" nonce="n" href="/a.js"/><link rel="modulepreload" fetchPriority="low" nonce="n" href="/m.js" integrity="sha"/>' +
        '<body><?start name="B:0">wait<?end><script nonce="n">a<b</script><script src="/a.js" nonce="n" async=""></script>' +
        '<script type="module" src="/m.js" nonce="n" integrity="sha" async=""></script>',
    )
    d.resolve('data')
    expect(await next()).toBe('<template for="B:0"><!--$-->data<!--/$--></template></body>')
  })

  it('names the boundaries with the identifierPrefix', async () => {
    const d = deferred<ReactNode>()
    const stream = await renderToReadableStream(
      <Suspense fallback="wait">
        <Show of={d.promise} />
      </Suspense>,
      { identifierPrefix: 'app-' },
    )
    const next = reader(stream)
    expect(await next()).toBe('<?start name="app-B:0">wait<?end>')
    d.resolve('x')
    expect(await next()).toBe('<template for="app-B:0"><!--$-->x<!--/$--></template>')
    expect(() => renderToReadableStream(null, { identifierPrefix: '">' })).toThrow('Invalid identifierPrefix')
  })

  it('keeps the newline that starts a <pre> when the content suspended', async () => {
    const d = deferred<ReactNode>()
    const promise = renderToReadableStream(
      <pre>
        {'\nfirst'}
        <Show of={d.promise} />
      </pre>,
    )
    d.resolve('x')
    expect(await all(await promise)).toEqual(['<pre>\n\nfirst<!-- -->x</pre>'])
  })

  it('leaves renderToString as it is inside of a stream', async () => {
    const never = new Promise<ReactNode>(() => {})
    function App() {
      return <p title={renderToString(<Suspense fallback="fb"><Show of={never} /></Suspense>)} />
    }
    expect(await all(await renderToReadableStream(<App />))).toEqual(['<p title="&lt;!--$!--&gt;&lt;template&gt;&lt;/template&gt;fb&lt;!--/$--&gt;"></p>'])
  })

  it('leaves renderToStaticMarkup as it is inside of a stream, and the stream as it is after it', async () => {
    const d = deferred<ReactNode>()
    const Mail = () => <i>{renderToStaticMarkup(<p>a{'b'}<Suspense>c</Suspense></p>)}</i>
    const stream = await renderToReadableStream(
      <div>
        <Mail />
        a{'b'}
        <Suspense fallback="wait">
          <Show of={d.promise} />
        </Suspense>
      </div>,
    )
    d.resolve('data')
    await stream.allReady
    expect(await all(stream)).toEqual(['<div><i>&lt;p&gt;abc&lt;/p&gt;</i>a<!-- -->b<!--$-->data<!--/$--></div>'])
  })
})
