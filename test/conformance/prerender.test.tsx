// @vitest-environment node
// `react-dom/static` (prerender and the others), and `resume` of `react-dom/server`, which sends what a
// prerender that was aborted has postponed. What resume sends for a boundary differs by design: React
// moves the content into place with a script, riakuto sends a `<template for>` (see test/prerender.test.tsx).
// So for that, these tests look only at what is in it.
import { Writable } from 'node:stream'
import { Suspense, use, useId, type ReactNode } from 'react'
import * as server from 'react-dom/server'
import { renderToString, resume, resumeToPipeableStream } from 'react-dom/server'
import * as statics from 'react-dom/static'
import { prerender, prerenderToNodeStream, resumeAndPrerender, resumeAndPrerenderToNodeStream, type PostponedState } from 'react-dom/static'
import { describe, expect, it } from 'vitest'

const never = new Promise<never>(() => {})
const Show = ({ of }: { of: Promise<ReactNode> }) => use(of)
const Boom = (): ReactNode => {
  throw new Error('boom')
}
const Id = () => <i id={useId()} />
const later = <T,>(value: T, ms = 5) => new Promise<T>((r) => setTimeout(() => r(value), ms))
const tick = (ms = 0) => new Promise<void>((r) => setTimeout(r, ms))
/** In development, React describes on the template why the content is missing. */
const plain = (html: string) => html.replace(/<template[^>]*>/g, '<template>')
/** React gives the first of the bootstrap scripts an id. */
const scripts = (html: string) => html.replace(' id="_R_"', '')

async function text(stream: AsyncIterable<Uint8Array | string>) {
  let s = ''
  const decoder = new TextDecoder()
  for await (const chunk of stream) s += typeof chunk === 'string' ? chunk : decoder.decode(chunk, { stream: true })
  return s
}
/** As it is kept between the prerender and the request that resumes it. */
const kept = (postponed: PostponedState | null) => JSON.parse(JSON.stringify(postponed)) as PostponedState

/** A prerender that is aborted once `ms` have passed: everything that is not ready by then is postponed. */
async function aborted(element: ReactNode, ms = 20, options: Parameters<typeof prerender>[1] = {}) {
  const ctrl = new AbortController()
  const errors: unknown[] = []
  const done = prerender(element, { ...options, signal: ctrl.signal, onError: (e) => void errors.push(e) })
  setTimeout(() => ctrl.abort('timeout'), ms)
  const { prelude, postponed } = await done
  return { html: await text(prelude), postponed, errors }
}

it('has the exports of react-dom/static, and resume in react-dom/server', () => {
  expect(statics.version).toMatch(/^19\./)
  for (const name of ['prerender', 'prerenderToNodeStream', 'resumeAndPrerender', 'resumeAndPrerenderToNodeStream'] as const)
    expect(typeof statics[name], name).toBe('function')
  for (const name of ['resume', 'resumeToPipeableStream'] as const) expect(typeof server[name], name).toBe('function')
})

describe('prerender', () => {
  it('waits for everything, and postpones nothing', async () => {
    const { prelude, postponed } = await prerender(
      <div>
        <Suspense fallback="no">
          <p>
            <Show of={later(<b>yes</b>)} />
          </p>
        </Suspense>
      </div>,
    )
    expect(await text(prelude)).toBe('<div><!--$--><p><b>yes</b></p><!--/$--></div>')
    expect(postponed).toBe(null)
  })

  it('waits for what suspends outside of a boundary', async () => {
    const { prelude } = await prerender(
      <p>
        <Show of={later(<b>late</b>)} />
      </p>,
    )
    expect(await text(prelude)).toBe('<p><b>late</b></p>')
  })

  it('writes a document with its doctype and its bootstrap scripts', async () => {
    const { prelude } = await prerender(
      <html>
        <head />
        <body>
          <Suspense fallback="no">
            <Show of={later(<b>yes</b>)} />
          </Suspense>
        </body>
      </html>,
      { bootstrapScripts: ['/main.js'] },
    )
    expect(scripts(await text(prelude))).toBe(
      '<!DOCTYPE html><html><head><link rel="preload" as="script" fetchPriority="low" href="/main.js"/></head><body><!--$--><b>yes</b><!--/$--><script src="/main.js" async=""></script></body></html>',
    )
  })

  it('starts the ids with the identifierPrefix', async () => {
    const { prelude } = await prerender(<Id />, { identifierPrefix: 'p' })
    expect(await text(prelude)).toBe(renderToString(<Id />, { identifierPrefix: 'p' }))
  })

  it('leaves the fallback of a boundary whose content fails, for the client, and reports the error', async () => {
    const errors: string[] = []
    const { prelude, postponed } = await prerender(
      <div>
        <Suspense fallback="no">
          <Boom />
        </Suspense>
      </div>,
      { onError: (e) => void errors.push((e as Error).message) },
    )
    expect(plain(await text(prelude))).toBe('<div><!--$!--><template></template>no<!--/$--></div>')
    expect(postponed).toBe(null)
    expect(errors).toEqual(['boom'])
  })

  it('rejects when the shell fails', async () => {
    await expect(prerender(<div><Boom /></div>, { onError() {} })).rejects.toThrow('boom')
  })

  it('postpones the boundaries that are not ready when it is aborted', async () => {
    const { html, postponed, errors } = await aborted(
      <main>
        <h1>Title</h1>
        <Suspense fallback={<i>wait</i>}>
          <p>
            <Show of={never} />
          </p>
        </Suspense>
        <Suspense fallback="no">
          <b>ready</b>
        </Suspense>
      </main>,
    )
    expect(html).toContain('<h1>Title</h1>')
    expect(html).toContain('<i>wait</i>')
    expect(html).toContain('<!--$--><b>ready</b><!--/$-->')
    expect(postponed).not.toBe(null)
    expect(errors).toContain('timeout')
  })

  it('tells onError about each thing that waits when it is aborted, with where it is', async () => {
    const stacks: string[] = []
    const ctrl = new AbortController()
    const done = prerender(
      <main>
        <Suspense fallback="a">
          <Show of={never} />
          <Show of={never} />
        </Suspense>
        <Suspense fallback="b">
          <Show of={never} />
        </Suspense>
      </main>,
      { signal: ctrl.signal, onError: (e, info) => void stacks.push(e + (info?.componentStack ?? '')) },
    )
    setTimeout(() => ctrl.abort('timeout'), 20)
    await done
    expect(stacks).toHaveLength(3)
    for (const stack of stacks) expect(stack).toMatch(/^timeout\s+at Show\b[^]*\s+at Suspense\b[^]*\s+at main\b/)
  })

  it('ends the document in the prelude when it is aborted', async () => {
    let posts: Promise<ReactNode> = never
    const Page = () => (
      <html>
        <body>
          <h1>Title</h1>
          <Suspense fallback="wait">
            <p>
              <Show of={posts} />
            </p>
          </Suspense>
        </body>
      </html>
    )
    const { html, postponed } = await aborted(<Page />)
    expect(html).toMatch(/^<!DOCTYPE html><html>.*<\/body><\/html>$/s)
    posts = Promise.resolve('posts')
    const rest = await text(await resume(<Page />, kept(postponed)))
    expect(rest).toContain('posts')
  })

  it('postpones nothing when everything is ready before it is aborted', async () => {
    const { html, postponed } = await aborted(<p>all</p>, 5)
    expect(html).toBe('<p>all</p>')
    expect(postponed).toBe(null)
  })

  it('postpones the shell when that is not ready, and sends nothing', async () => {
    const { html, postponed } = await aborted(
      <p>
        <Show of={never} />
      </p>,
    )
    expect(html).toBe('')
    expect(postponed).not.toBe(null)
  })

  it('gives the prelude as a stream of Node with prerenderToNodeStream', async () => {
    const { prelude, postponed } = await prerenderToNodeStream(
      <p>
        <Show of={later(<b>node</b>)} />
      </p>,
    )
    expect(typeof (prelude as any).pipe).toBe('function')
    expect(await text(prelude as AsyncIterable<Uint8Array>)).toBe('<p><b>node</b></p>')
    expect(postponed).toBe(null)
  })
})

describe('resume', () => {
  /** A page whose data is looked up in `data`, which a test changes between the prerender and the resume. */
  function page(data: Record<string, Promise<ReactNode>>) {
    function Page() {
      return (
        <main>
          <h1>Title</h1>
          <Suspense fallback={<i>wait</i>}>
            <section>
              <Id />
              <Show of={data.posts} />
            </section>
          </Suspense>
          <Suspense fallback="no">
            <b>ready</b>
          </Suspense>
        </main>
      )
    }
    return <Page />
  }

  it('sends what was postponed, and nothing that the prelude has', async () => {
    const data: Record<string, Promise<ReactNode>> = { posts: never }
    const { html, postponed } = await aborted(page(data))
    data.posts = Promise.resolve(<ul>posts</ul>)
    const rest = await text(await resume(page(data), kept(postponed)))
    expect(html).not.toContain('posts')
    expect(rest).toContain('<ul>posts</ul>')
    expect(rest).not.toContain('Title')
    expect(rest).not.toContain('ready')
    // The ids are those that the page has when it is rendered at once. (React sends what was ready of
    // the content with the prelude, riakuto sends it all in the end.)
    const whole = await text((await prerender(page({ posts: Promise.resolve(null) }))).prelude)
    const id = /<i id="([^"]*)"/.exec(whole)![1]
    expect(html + rest).toContain(`<i id="${id}">`)
  })

  it('keeps what the prerender rendered of a postponed boundary, and renders only the rest', async () => {
    const rendered: string[] = []
    let version = 1
    let posts: Promise<ReactNode> = never
    const Stamp = () => (rendered.push('stamp'), <i>v{version}</i>)
    const Path = ({ children }: { children: ReactNode }) => (rendered.push('path'), <div>{children}</div>)
    const Page = () => (
      <main>
        <Path>
          <Suspense fallback="wait">
            <Stamp />
            <b>
              <Show of={posts} />
            </b>
          </Suspense>
        </Path>
      </main>
    )
    const { html, postponed } = await aborted(<Page />)
    expect(rendered).toEqual(['path', 'stamp'])
    rendered.length = 0
    version = 2
    posts = Promise.resolve('posts')
    const rest = await text(await resume(<Page />, kept(postponed)))
    expect(rendered).toEqual(['path'])
    expect(html + rest).toContain('v<!-- -->1')
    expect(html + rest).not.toContain('v<!-- -->2')
    expect(rest).toContain('posts')
  })

  it('waits for what it renders again on the way, when that suspends', async () => {
    let title: Promise<ReactNode> = Promise.resolve('Title')
    let posts: Promise<ReactNode> = never
    const Page = () => (
      <main>
        <h1>
          <Show of={title} />
        </h1>
        <Suspense fallback="wait">
          <p>
            <Show of={posts} />
          </p>
        </Suspense>
      </main>
    )
    // Ready before the abort whatever the timing: a timer of a few milliseconds could come after it on a busy machine.
    title = Promise.resolve('Title')
    const { html, postponed } = await aborted(<Page />)
    expect(html).toContain('Title')
    title = later('Title')
    posts = later(<b>posts</b>, 10)
    expect(await text(await resume(<Page />, kept(postponed)))).toContain('<b>posts</b>')
  })

  it('sends a boundary that was postponed inside of one that was sent', async () => {
    let inner: Promise<ReactNode> = never
    const Page = () => (
      <div>
        <Suspense fallback="outer">
          <Show of={Promise.resolve('a')} />
          <b>
            <Suspense fallback="inner">
              <Show of={inner} />
            </Suspense>
          </b>
        </Suspense>
      </div>
    )
    const { html, postponed } = await aborted(<Page />)
    expect(html).toContain('<b>')
    expect(html).toContain('inner')
    inner = Promise.resolve(<u>inside</u>)
    const rest = await text(await resume(<Page />, kept(postponed)))
    expect(rest).toContain('<u>inside</u>')
    expect(rest).not.toContain('<b>')
  })

  it('renders the whole page when the shell was postponed', async () => {
    let posts: Promise<ReactNode> = never
    const Page = () => (
      <main>
        <p>
          <Show of={posts} />
        </p>
      </main>
    )
    const { postponed } = await aborted(<Page />, 20, { bootstrapScripts: ['/main.js'] })
    posts = Promise.resolve(<b>posts</b>)
    expect(scripts(await text(await resume(<Page />, kept(postponed))))).toBe(
      '<link rel="preload" as="script" fetchPriority="low" href="/main.js"/><main><p><b>posts</b></p></main><script src="/main.js" async=""></script>',
    )
  })

  it('reports an error in a boundary that it sends, and still ends', async () => {
    const data: Record<string, Promise<ReactNode>> = { posts: never }
    const { postponed } = await aborted(page(data))
    data.posts = Promise.reject(new Error('no posts'))
    const errors: string[] = []
    const rest = await text(await resume(page(data), kept(postponed), { onError: (e) => void errors.push((e as Error).message) }))
    expect(rest).not.toContain('<ul>')
    expect(errors).toEqual(['no posts'])
  })

  it('ends what is not ready when it is aborted', async () => {
    const data: Record<string, Promise<ReactNode>> = { posts: never }
    const { postponed } = await aborted(page(data))
    const ctrl = new AbortController()
    const errors: unknown[] = []
    const stream = await resume(page(data), kept(postponed), { signal: ctrl.signal, onError: (e) => void errors.push(e) })
    setTimeout(() => ctrl.abort('enough'), 10)
    expect(await text(stream)).not.toContain('posts')
    expect(errors).toEqual(['enough'])
  })

  it('tells onError once for each boundary that it leaves to the client when it is aborted', async () => {
    const Page = () => (
      <main>
        <Suspense fallback="a">
          <Show of={never} />
          <Show of={never} />
        </Suspense>
        <Suspense fallback="b">
          <Show of={never} />
        </Suspense>
      </main>
    )
    const { postponed } = await aborted(<Page />)
    const ctrl = new AbortController()
    const errors: unknown[] = []
    const stream = await resume(<Page />, kept(postponed), { signal: ctrl.signal, onError: (e) => void errors.push(e) })
    setTimeout(() => ctrl.abort('enough'), 10)
    await text(stream)
    expect(errors).toEqual(['enough', 'enough'])
  })

  it('pipes to a destination of Node with resumeToPipeableStream', async () => {
    const data: Record<string, Promise<ReactNode>> = { posts: never }
    const { postponed } = await aborted(page(data))
    data.posts = later(<ul>piped</ul>)
    const chunks: string[] = []
    const dest = new Writable({
      write(chunk, _encoding, done) {
        chunks.push(chunk.toString())
        done()
      },
    })
    const finished = new Promise((r) => dest.on('finish', r))
    const events: string[] = []
    const stream = await resumeToPipeableStream(page(data), kept(postponed), {
      onShellReady: () => void events.push('shell'),
      onAllReady: () => void events.push('all'),
    })
    stream.pipe(dest)
    await finished
    expect(chunks.join('')).toContain('<ul>piped</ul>')
    expect(events).toEqual(['shell', 'all'])
  })
})

describe('resumeAndPrerender', () => {
  // When it is aborted too, React 19.3 throws "It should not be possible to postpone at the root": see
  // test/prerender.test.tsx for what riakuto does then.
  it('prerenders what was postponed, and postpones nothing when everything is ready', async () => {
    let posts: Promise<ReactNode> = never
    const Page = () => (
      <main>
        <h1>Title</h1>
        <Suspense fallback="wait">
          <Show of={posts} />
        </Suspense>
      </main>
    )
    const first = await aborted(<Page />)
    posts = later(<ul>posts</ul>)
    const { prelude, postponed } = await resumeAndPrerender(<Page />, kept(first.postponed))
    const html = await text(prelude)
    expect(html).toContain('<ul>posts</ul>')
    expect(html).not.toContain('Title')
    expect(postponed).toBe(null)
  })

  it('gives the prelude as a stream of Node with resumeAndPrerenderToNodeStream', async () => {
    let posts: Promise<ReactNode> = never
    const Page = () => (
      <main>
        <Suspense fallback="wait">
          <Show of={posts} />
        </Suspense>
      </main>
    )
    const first = await aborted(<Page />)
    posts = later(<ul>posts</ul>)
    const { prelude, postponed } = await resumeAndPrerenderToNodeStream(<Page />, kept(first.postponed))
    expect(typeof (prelude as any).pipe).toBe('function')
    expect(await text(prelude as AsyncIterable<Uint8Array>)).toContain('<ul>posts</ul>')
    expect(postponed).toBe(null)
  })
})
