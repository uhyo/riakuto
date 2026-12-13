// @vitest-environment node
// prerender, and what resume sends of what it postponed. test/hydrate.test.tsx has a client take both over.
import { describe, expect, it } from 'vitest'
import { Suspense, use, useId, type ReactNode } from 'riakuto'
import { prerender, renderToReadableStream, resume, resumeAndPrerender, type PostponedState } from 'riakuto/server'
import { tick } from './util'

const never = new Promise<never>(() => {})
const Show = ({ of }: { of: Promise<ReactNode> }) => use(of)
const later = <T,>(value: T, ms = 5) => new Promise<T>((r) => setTimeout(() => r(value), ms))

async function text(stream: ReadableStream<Uint8Array>) {
  let s = ''
  const decoder = new TextDecoder()
  for await (const chunk of stream as unknown as AsyncIterable<Uint8Array>) s += decoder.decode(chunk, { stream: true })
  return s
}
/** As it is kept between the prerender and the request that resumes it. */
const kept = (postponed: PostponedState | null) => JSON.parse(JSON.stringify(postponed)) as PostponedState

/** A prerender that is aborted once what is pending now has had a turn. */
async function aborted(element: ReactNode, options: Parameters<typeof prerender>[1] = {}, prerendered = prerender) {
  const ctrl = new AbortController()
  const errors: unknown[] = []
  const done = prerendered(element, { ...options, signal: ctrl.signal, onError: (e) => void errors.push(e) })
  await tick()
  ctrl.abort('timeout')
  const { prelude, postponed } = await done
  return { html: await text(prelude), postponed, errors }
}

describe('prerender', () => {
  it('is what renderToReadableStream sends once everything is ready', async () => {
    const app = (data: Promise<ReactNode>) => (
      <html>
        <head>
          <title>t</title>
        </head>
        <body>
          <Suspense fallback="wait">
            <Show of={data} />
          </Suspense>
        </body>
      </html>
    )
    const options = { bootstrapModules: ['/main.js'] }
    const { prelude, postponed } = await prerender(app(later(<b>data</b>)), options)
    const stream = await renderToReadableStream(app(later(<b>data</b>)), options)
    await stream.allReady
    const html = await text(prelude)
    expect(html).toBe(await text(stream))
    expect(html).toBe(
      '<!DOCTYPE html><html><head><link rel="modulepreload" fetchPriority="low" href="/main.js"/><title>t</title></head><body><!--$--><b>data</b><!--/$--><script type="module" src="/main.js" async=""></script></body></html>',
    )
    expect(postponed).toBe(null)
  })

  it('sends a boundary that is not ready when it is aborted as a stream does, and ends the document, as React does', async () => {
    const { html, postponed, errors } = await aborted(
      <html>
        <body>
          <h1>Title</h1>
          <Suspense fallback={<i>wait</i>}>
            <Show of={never} />
          </Suspense>
        </body>
      </html>,
    )
    expect(html).toBe('<!DOCTYPE html><html><head></head><body><h1>Title</h1><?start name="B:0"><i>wait</i><?end></body></html>')
    expect(postponed).toEqual({ o: { identifierPrefix: '', namespaceURI: '' }, b: [['R_2x1x', 0, 0, [['', ''], [['R_2x1x', 2, 0, 0, 'Show#null']]]]], n: 1, k: [] })
    expect(errors).toEqual(['timeout'])
  })

  it('postpones the shell when that is not ready: nothing is sent, and resume sends the page', async () => {
    let data: Promise<ReactNode> = never
    const app = () => (
      <p>
        <Show of={data} />
      </p>
    )
    const { html, postponed } = await aborted(app(), { bootstrapScripts: ['/main.js'], identifierPrefix: 'x' })
    expect(html).toBe('')
    expect(postponed!.b).toBe(null)
    data = Promise.resolve(<b>data</b>)
    expect(await text(await resume(app(), kept(postponed), { nonce: 'n' }))).toBe(
      '<link rel="preload" as="script" fetchPriority="low" nonce="n" href="/main.js"/><p><b>data</b></p><script src="/main.js" nonce="n" async=""></script>',
    )
  })
})

describe('resume', () => {
  it('sends the content of each postponed boundary as a template, after the end of the document', async () => {
    let data: Record<string, Promise<ReactNode>> = { a: never, b: never }
    const App = () => (
      <html>
        <body>
          <h1>Title</h1>
          <Suspense fallback="wait a">
            <Show of={data.a} />
          </Suspense>
          <Suspense fallback="ready">
            <b>ready</b>
          </Suspense>
          <Suspense fallback="wait b">
            <i id={useId()}>
              <Show of={data.b} />
            </i>
          </Suspense>
        </body>
      </html>
    )
    const { html, postponed } = await aborted(<App />)
    expect(html).toBe('<!DOCTYPE html><html><head></head><body><h1>Title</h1><?start name="B:0">wait a<?end><!--$--><b>ready</b><!--/$--><?start name="B:2">wait b<?end></body></html>')
    const b = later(<u>b</u>, 10)
    data = { a: Promise.resolve(<u>a</u>), b }
    const stream = await resume(<App />, kept(postponed))
    const reader = stream.getReader()
    const decoder = new TextDecoder()
    expect(decoder.decode((await reader.read()).value)).toBe('<template for="B:0"><!--$--><u>a</u><!--/$--></template>')
    // The id is that of the page that is rendered at once.
    expect(decoder.decode((await reader.read()).value)).toBe('<template for="B:2"><!--$--><i id="_R_1_"><u>b</u></i><!--/$--></template>')
    expect((await reader.read()).done).toBe(true)
    data = { a: Promise.resolve(<u>a</u>), b: Promise.resolve(<u>b</u>) }
    expect(await text((await prerender(<App />)).prelude)).toContain('<i id="_R_1_">')
  })

  it('renders again only what leads to a postponed boundary', async () => {
    const rendered: string[] = []
    const Log = ({ name, children }: { name: string; children?: ReactNode }) => (rendered.push(name), <>{children}</>)
    let data: Promise<ReactNode> = never
    const App = () => (
      <main>
        <Log name="sent">
          <p>sent</p>
        </Log>
        <Log name="path">
          <div>
            <Suspense fallback="wait">
              <Log name="content" />
              <Show of={data} />
            </Suspense>
          </div>
        </Log>
        <Suspense fallback="no">
          <Log name="other boundary" />
        </Suspense>
      </main>
    )
    const { postponed } = await aborted(<App />)
    rendered.length = 0
    data = Promise.resolve('x')
    expect(await text(await resume(<App />, kept(postponed)))).toBe('<template for="B:0"><!--$-->x<!--/$--></template>')
    // As in React, what the prerender rendered of the content is not rendered again.
    expect([...new Set(rendered)]).toEqual(['path'])
  })

  it('waits for what suspends on the way to a postponed boundary', async () => {
    let title: Promise<ReactNode> = later('Title')
    let data: Promise<ReactNode> = never
    const App = () => (
      <main>
        <h1>
          <Show of={title} />
        </h1>
        <Suspense fallback="wait">
          <Show of={data} />
        </Suspense>
      </main>
    )
    const ctrl = new AbortController()
    const done = prerender(<App />, { signal: ctrl.signal, onError() {} })
    await title
    await tick()
    ctrl.abort()
    expect(await text((await done).prelude)).toBe('<main><h1>Title</h1><?start name="B:0">wait<?end></main>')
    title = later('Title')
    data = Promise.resolve(<b>data</b>)
    expect(await text(await resume(<App />, kept((await done).postponed)))).toBe('<template for="B:0"><!--$--><b>data</b><!--/$--></template>')
  })

  it('sends a boundary that was postponed inside of one that was sent, and one that it postpones in a template', async () => {
    let data: Record<string, Promise<ReactNode>> = { outer: Promise.resolve('o'), inner: never, deep: never }
    const App = () => (
      <div>
        <Suspense fallback="outer…">
          <Show of={data.outer} />
          <Suspense fallback="inner…">
            <Show of={data.inner} />
            <Suspense fallback="deep…">
              <Show of={data.deep} />
            </Suspense>
          </Suspense>
        </Suspense>
      </div>
    )
    const { html, postponed } = await aborted(<App />)
    expect(html).toBe('<div><!--$-->o<?start name="B:1">inner…<?end><!--/$--></div>')
    const deep = later('d')
    data = { outer: Promise.resolve('o'), inner: Promise.resolve('i'), deep }
    const stream = await resume(<App />, kept(postponed))
    const reader = stream.getReader()
    const decoder = new TextDecoder()
    expect(decoder.decode((await reader.read()).value)).toBe('<template for="B:1"><!--$-->i<?start name="B:2">deep…<?end><!--/$--></template>')
    expect(decoder.decode((await reader.read()).value)).toBe('<template for="B:2"><!--$-->d<!--/$--></template>')
  })

  it('sends what the content has for the head in front of it, unless the prelude had it', async () => {
    let data: Promise<ReactNode> = never
    const App = () => (
      <div>
        <link rel="stylesheet" href="/a.css" precedence="default" />
        <Suspense fallback="wait">
          <link rel="stylesheet" href="/a.css" precedence="default" />
          <link rel="stylesheet" href="/b.css" precedence="default" />
          <Show of={data} />
        </Suspense>
      </div>
    )
    const { html, postponed } = await aborted(<App />)
    // As in React, what the content that is not ready has for the head is sent with the shell.
    expect(html).toBe(
      '<link rel="stylesheet" href="/a.css" data-precedence="default"/><link rel="stylesheet" href="/b.css" data-precedence="default"/><div><?start name="B:0">wait<?end></div>',
    )
    data = Promise.resolve(
      <>
        <link rel="stylesheet" href="/c.css" precedence="default" />c
      </>,
    )
    expect(await text(await resume(<App />, kept(postponed)))).toBe(
      '<link rel="stylesheet" href="/c.css" data-precedence="default"/><template for="B:0"><!--$-->c<!--/$--></template>',
    )
  })

  it('tells the client to render a postponed boundary whose content fails, and one in it that fails', async () => {
    let data: Record<string, Promise<ReactNode>> = { a: never, b: never }
    const App = () => (
      <div>
        <Suspense fallback="a…">
          <Show of={data.a} />
        </Suspense>
        <Suspense fallback="b…">
          <b>b</b>
          <Suspense fallback="c…">
            <Show of={data.b} />
          </Suspense>
          <Show of={data.b} />
        </Suspense>
      </div>
    )
    const { postponed } = await aborted(<App />)
    data = { a: Promise.reject(Error('no a')), b: Promise.reject(Error('no b')) }
    const errors: string[] = []
    const rest = await text(await resume(<App />, kept(postponed), { onError: (e) => void errors.push((e as Error).message) }))
    const client = (id: number) => `<template for="B:${id}"><!--$!--><template></template><!--/$--></template>`
    expect(rest).toBe(client(0) + client(2) + client(1))
    expect(errors).toEqual(['no a', 'no b', 'no b'])
  })

  it('uses the identifierPrefix of the prerender', async () => {
    let data: Promise<ReactNode> = never
    const App = () => (
      <Suspense fallback="wait">
        <i id={useId()} />
        <Show of={data} />
      </Suspense>
    )
    const { html, postponed } = await aborted(<App />, { identifierPrefix: 'p' })
    expect(html).toBe('<?start name="pB:0">wait<?end>')
    data = Promise.resolve('x')
    expect(await text(await resume(<App />, kept(postponed)))).toBe('<template for="pB:0"><!--$--><i id="_pR_1_"></i>x<!--/$--></template>')
  })

  it('tells the client to render what is left when it is aborted, and reports the reason', async () => {
    const App = () => (
      <html>
        <body>
          <Suspense fallback="wait">
            <Show of={never} />
          </Suspense>
        </body>
      </html>
    )
    const { postponed } = await aborted(<App />)
    const ctrl = new AbortController()
    const errors: unknown[] = []
    const stream = await resume(<App />, kept(postponed), { signal: ctrl.signal, onError: (e) => void errors.push(e) })
    setTimeout(() => ctrl.abort('enough'))
    expect(await text(stream)).toBe('<template for="B:0"><!--$!--><template></template><!--/$--></template>')
    expect(errors).toEqual(['enough'])
  })
})

describe('what the prerender had of a postponed boundary', () => {
  const W = ({ children }: { children: ReactNode }) => <>{children}</>
  /** What the browser has once each template has replaced the fallback of its boundary. */
  function patched(html: string) {
    for (let m; (m = /<template for="([^"]+)">(.*?)<\/template>/s.exec(html)); )
      html = html.replace(m[0], '').replace(new RegExp(`<\\?start name="${m[1]}">.*?<\\?end>`, 's'), m[2])
    return html
  }
  type Data = Record<string, Promise<ReactNode>>
  it.each<[string, (d: Data) => ReactNode]>([
    ['between texts', (d) => <p>a<Show of={d.x} />b</p>],
    ['next to another place', (d) => <p><Show of={d.x} /><Show of={d.y} />c</p>],
    ['inside of a component', (d) => <p>{'t'}<W><Show of={d.x} /></W>{'u'}</p>],
    ['at the end of what is ready', (d) => <p>s<W><b>k</b><Show of={d.x} /></W>e</p>],
    ['inside of an SVG element', (d) => <svg><g><Show of={d.x} /></g></svg>],
    ['next to a boundary that waits too', (d) => <p>a<Show of={d.x} /><Suspense fallback="f">i<Show of={d.y} /></Suspense>z</p>],
  ])('is the page that is rendered at once, with a place %s', async (_, content) => {
    const App = ({ d }: { d: Data }) => <div><Suspense fallback="wait">{content(d)}</Suspense></div>
    const ready = { x: Promise.resolve('X'), y: Promise.resolve('Y') }
    const whole = await text((await prerender(<App d={ready} />)).prelude)
    const { html, postponed } = await aborted(<App d={{ x: never, y: never }} />)
    expect(postponed!.b![0][3]).not.toBe(null)
    const rest = await text(await resume(<App d={ready} />, kept(postponed)))
    expect(patched(html + rest)).toBe(whole)
  })

  it('keeps it through a resumeAndPrerender that is aborted too', async () => {
    const rendered: string[] = []
    const Log = ({ name, children }: { name: string; children?: ReactNode }) => (rendered.push(name), <>{children}</>)
    let data: Data = { a: never, b: never }
    const App = () => (
      <div>
        <Suspense fallback="wait">
          <Log name="ready">r</Log>
          <Log name="a">
            <Show of={data.a} />
          </Log>
          <Log name="b">
            <Show of={data.b} />
          </Log>
        </Suspense>
      </div>
    )
    const first = await aborted(<App />)
    data = { a: Promise.resolve('A'), b: never }
    rendered.length = 0
    const second = await aborted(<App />, {}, (children, options) => resumeAndPrerender(children, kept(first.postponed), options))
    expect(second.html).toBe('')
    expect([...new Set(rendered)]).toEqual(['a', 'b'])
    data = { a: never, b: Promise.resolve('B') }
    rendered.length = 0
    expect(await text(await resume(<App />, kept(second.postponed)))).toBe('<template for="B:0"><!--$-->r<!-- -->A<!-- -->B<!--/$--></template>')
    expect([...new Set(rendered)]).toEqual(['b'])
  })

  it('leaves the boundary to the client when resume does not get to a place in it', async () => {
    let data: Data = { a: never }
    let other = false
    const App = () => (
      <div>
        <Suspense fallback="wait">
          <p>{other ? <i>other</i> : <b><Show of={data.a} /></b>}</p>
        </Suspense>
      </div>
    )
    const { postponed } = await aborted(<App />)
    other = true
    const errors: string[] = []
    // The element at the place is not what was there: as in React, it is not got to, and the client renders the boundary.
    const rest = await text(await resume(<App />, kept(postponed), { onError: (e) => void errors.push((e as Error).message) }))
    expect(rest).toBe('<template for="B:0"><!--$!--><template></template><!--/$--></template>')
    expect(errors).toEqual(["Couldn't find all resumable slots by key/index during replaying. The tree doesn't match so the client renders this boundary."])
  })
})

describe('resumeAndPrerender', () => {
  // React 19.3 throws here: "It should not be possible to postpone at the root."
  it('postpones again what is still not ready, for a resume after it', async () => {
    let data: Record<string, Promise<ReactNode>> = { a: never, b: never }
    const App = () => (
      <html>
        <body>
          <Suspense fallback="a…">
            <Show of={data.a} />
          </Suspense>
          <Suspense fallback="b…">
            <Show of={data.b} />
          </Suspense>
        </body>
      </html>
    )
    const first = await aborted(<App />)
    expect(first.html).toBe('<!DOCTYPE html><html><head></head><body><?start name="B:0">a…<?end><?start name="B:1">b…<?end></body></html>')
    data = { a: Promise.resolve('a'), b: never }
    const second = await aborted(<App />, {}, (children, options) => resumeAndPrerender(children, kept(first.postponed), options))
    expect(second.html).toBe('<template for="B:0"><!--$-->a<!--/$--></template>')
    expect(second.postponed!.b!.map((x) => x.slice(0, 3))).toEqual([["R_3x1x", 0, 1]])
    data = { a: Promise.resolve('a'), b: Promise.resolve('b') }
    expect(await text(await resume(<App />, kept(second.postponed)))).toBe('<template for="B:1"><!--$-->b<!--/$--></template>')
  })

  it('postpones what the content that it sends has postponed', async () => {
    let data: Record<string, Promise<ReactNode>> = { a: never, b: never }
    const App = () => (
      <div>
        <Suspense fallback="a…">
          <Show of={data.a} />
          <Suspense fallback="b…">
            <Show of={data.b} />
          </Suspense>
        </Suspense>
      </div>
    )
    const first = await aborted(<App />)
    data = { a: Promise.resolve('a'), b: never }
    const second = await aborted(<App />, {}, (children, options) => resumeAndPrerender(children, kept(first.postponed), options))
    expect(second.html).toBe('<template for="B:0"><!--$-->a<?start name="B:1">b…<?end><!--/$--></template>')
    data = { a: Promise.resolve('a'), b: Promise.resolve('b') }
    expect(await text(await resume(<App />, kept(second.postponed)))).toBe('<template for="B:1"><!--$-->b<!--/$--></template>')
  })

  it('leaves what was postponed as it was when the shell of the resume is not ready', async () => {
    let title: Promise<ReactNode> = Promise.resolve('t')
    const App = () => (
      <div>
        <Show of={title} />
        <Suspense fallback="wait">
          <Show of={never} />
        </Suspense>
      </div>
    )
    const first = await aborted(<App />)
    title = never
    const second = await aborted(<App />, {}, (children, options) => resumeAndPrerender(children, kept(first.postponed), options))
    expect(second.html).toBe('')
    expect(second.postponed).toEqual(first.postponed)
  })
})
