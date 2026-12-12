// What goes into the <head>, beyond what test/conformance/head.test.tsx shows React and riakuto to
// agree on: a transition that waits for a stylesheet, what a stream sends late, and hydration.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Suspense, act, createRoot, hydrateRoot, preinit, preload, startTransition, use, useState, type ReactNode, type Root } from 'riakuto'
import { renderToReadableStream, renderToString } from 'riakuto/server'
import { deferred, mount, tick } from './util'

const roots: Root[] = []
beforeEach(() => {
  document.head.innerHTML = ''
})
afterEach(() => {
  for (const root of roots.splice(0)) root.unmount()
  document.body.textContent = ''
})

const sheet = (href: string) => document.querySelector<HTMLLinkElement>(`link[rel=stylesheet][href="${href}"]`)!
const loaded = (href: string, type = 'load') => sheet(href).dispatchEvent(new Event(type))

describe('a stylesheet that is loading', () => {
  let set!: (n: number) => void
  function App({ media }: { media?: string }) {
    const [n, setN] = useState(0)
    set = setN
    return (
      <div>
        {n}
        {n > 0 && <link rel="stylesheet" href={`wait${n}.css`} precedence="default" media={media} />}
      </div>
    )
  }
  /** Renders, as a browser would without `act`. */
  async function start(el: ReactNode) {
    const c = document.createElement('div')
    document.body.append(c)
    const root = createRoot(c)
    roots.push(root)
    root.render(el)
    await tick()
    return c
  }

  it('is waited for by a transition, which shows nothing new until then', async () => {
    const c = await start(<App />)
    startTransition(() => set(1))
    await tick()
    // The stylesheet is in the document, so that it loads.
    expect(sheet('wait1.css')).not.toBe(null)
    expect(c.innerHTML).toBe('<div>0</div>')
    loaded('wait1.css')
    await tick()
    expect(c.innerHTML).toBe('<div>1</div>')
  })

  it('is not waited for any longer when it fails to load', async () => {
    const c = await start(<App />)
    startTransition(() => set(2))
    await tick()
    expect(c.innerHTML).toBe('<div>0</div>')
    loaded('wait2.css', 'error')
    await tick()
    expect(c.innerHTML).toBe('<div>2</div>')
  })

  it('is waited for by an urgent update as well', async () => {
    const c = await start(<App />)
    set(3)
    await tick()
    expect(sheet('wait3.css')).not.toBe(null)
    expect(c.innerHTML).toBe('<div>0</div>')
    loaded('wait3.css')
    await tick()
    expect(c.innerHTML).toBe('<div>3</div>')
  })

  it('shows the fallback of a boundary in an urgent update, and keeps what a transition replaces', async () => {
    let go!: (n: number) => void
    function Page() {
      const [n, setN] = useState(0)
      go = setN
      return (
        <main>
          <Suspense fallback="loading">
            <link rel="stylesheet" href={`page${n}.css`} precedence="default" />
            <p>{n}</p>
          </Suspense>
        </main>
      )
    }
    const c = await start(<Page />)
    expect(c.innerHTML).toBe('<main>loading</main>')
    loaded('page0.css')
    await tick()
    expect(c.innerHTML).toBe('<main><p>0</p></main>')
    startTransition(() => go(1))
    await tick()
    expect(c.innerHTML).toBe('<main><p>0</p></main>')
    loaded('page1.css')
    await tick()
    expect(c.innerHTML).toBe('<main><p>1</p></main>')
  })

  it('is not waited for in act', async () => {
    const c = document.createElement('div')
    const root = createRoot(c)
    roots.push(root)
    await act(() => root.render(<App />))
    await act(() => set(8))
    expect(c.innerHTML).toBe('<div>8</div>')
    await act(async () => startTransition(() => set(9)))
    expect(c.innerHTML).toBe('<div>9</div>')
  })

  it('is not waited for when its media do not match', async () => {
    const w = window as any
    w.matchMedia = (q: string) => ({ matches: q !== 'print' })
    try {
      const c = await start(<App media="print" />)
      startTransition(() => set(4))
      await tick()
      expect(c.innerHTML).toBe('<div>4</div>')
    } finally {
      delete w.matchMedia
    }
  })

  it('is not waited for when the document had it already', async () => {
    document.head.innerHTML = '<link rel="stylesheet" href="wait5.css" data-precedence="default">'
    const c = await start(<App />)
    startTransition(() => set(5))
    await tick()
    expect(c.innerHTML).toBe('<div>5</div>')
    expect(document.querySelectorAll('link').length).toBe(1)
  })

  it('is waited for along with the others, and with no fallback in the meantime', async () => {
    let show!: (v: boolean) => void
    function Page() {
      const [on, setOn] = useState(false)
      show = setOn
      return (
        <main>
          {on && (
            <Suspense fallback="loading">
              <link rel="stylesheet" href="wait6.css" precedence="default" />
              <link rel="stylesheet" href="wait7.css" precedence="default" />
              <p>styled</p>
            </Suspense>
          )}
        </main>
      )
    }
    const c = await start(<Page />)
    startTransition(() => show(true))
    await tick()
    // Both are loading.
    expect(c.innerHTML).toBe('<main></main>')
    loaded('wait7.css')
    await tick()
    expect(c.innerHTML).toBe('<main></main>')
    loaded('wait6.css')
    await tick()
    expect(c.innerHTML).toBe('<main><p>styled</p></main>')
  })
})

describe('in a shadow tree', () => {
  it('a stylesheet stays in the tree, and a title goes to the document', async () => {
    const host = document.createElement('div')
    document.body.append(host)
    const shadow = host.attachShadow({ mode: 'open' })
    const c = document.createElement('div')
    shadow.append(c)
    const root = createRoot(c)
    roots.push(root)
    await act(() =>
      root.render(
        <p>
          <link rel="stylesheet" href="shadow.css" precedence="default" />
          <style href="shadow-style" precedence="default">{'p{}'}</style>
          <title>from the shadow</title>
        </p>,
      ),
    )
    expect(shadow.innerHTML).toBe(
      '<link rel="stylesheet" href="shadow.css" data-precedence="default"><style data-precedence="default" data-href="shadow-style">p{}</style><div><p></p></div>',
    )
    expect(document.head.innerHTML).toBe('<title>from the shadow</title>')
  })
})

describe('preload and preinit', () => {
  it('are exported by riakuto, and can be called outside of a render', () => {
    preload('/font.woff2', { as: 'font', type: 'font/woff2' })
    preload('/font.woff2', { as: 'font', type: 'font/woff2' })
    preinit('/pre.css', { as: 'style', precedence: 'low' })
    expect(document.head.innerHTML).toBe(
      '<link rel="stylesheet" href="/pre.css" data-precedence="low"><link rel="preload" href="/font.woff2" as="font" type="font/woff2" crossorigin="">',
    )
  })

  it('give a component its stylesheet, which it then does not add', async () => {
    preinit('/both.css', { as: 'style' })
    await mount(<link rel="stylesheet" href="/both.css" precedence="default" />)
    expect(document.querySelectorAll('link').length).toBe(1)
  })
})

async function read(stream: ReadableStream<Uint8Array>) {
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  const next = async () => {
    const { done, value } = await reader.read()
    return done ? null : decoder.decode(value)
  }
  return next
}

describe('a stream', () => {
  const Show = ({ of }: { of: Promise<ReactNode> }) => use(of)

  it('sends what late content has for the head in front of that content', async () => {
    const d = deferred<ReactNode>()
    const next = await read(
      await renderToReadableStream(
        <html>
          <head>
            <title>shell</title>
          </head>
          <body>
            <link rel="stylesheet" href="shell.css" precedence="a" />
            <Suspense fallback="wait">
              <link rel="stylesheet" href="shell.css" precedence="a" />
              <link rel="stylesheet" href="late.css" precedence="a" />
              <meta name="late" content="1" />
              <Show of={d.promise} />
            </Suspense>
          </body>
        </html>,
      ),
    )
    expect(await next()).toBe(
      '<!DOCTYPE html><html><head><link rel="stylesheet" href="shell.css" data-precedence="a"/><link rel="stylesheet" href="late.css" data-precedence="a"/>' +
        '<title>shell</title><meta name="late" content="1"/></head><body><?start name="B:0">wait<?end>',
    )
    d.resolve(
      <>
        <link rel="stylesheet" href="later.css" precedence="a" />
        <title>later</title>
        <p>content</p>
      </>,
    )
    expect(await next()).toBe(
      '<link rel="stylesheet" href="later.css" data-precedence="a"/><title>later</title><template for="B:0"><!--$--><p>content</p><!--/$--></template></body></html>',
    )
    expect(await next()).toBe(null)
  })

  it('has everything in the head when it is read once all is ready', async () => {
    const d = deferred<ReactNode>()
    const stream = await renderToReadableStream(
      <html>
        <head />
        <body>
          <Suspense fallback={<title>fallback</title>}>
            <Show of={d.promise} />
          </Suspense>
        </body>
      </html>,
    )
    d.resolve(<title>ready</title>)
    await stream.allReady
    const next = await read(stream)
    expect(await next()).toBe('<!DOCTYPE html><html><head><title>ready</title></head><body><!--$--><!--/$--></body></html>')
  })

  it('waits for the text of a title', async () => {
    const d = deferred<ReactNode>()
    const promise = renderToReadableStream(
      <div>
        <title>
          <Show of={d.promise} />
        </title>
        <p>x</p>
      </div>,
    )
    d.resolve('Title')
    const next = await read(await promise)
    expect(await next()).toBe('<title>Title</title><div><p>x</p></div>')
  })
})

describe('hydration', () => {
  function serve(html: string) {
    const c = document.createElement('div')
    document.body.append(c)
    c.innerHTML = html
    return c
  }
  async function hydrateIn(c: Element | Document, el: ReactNode) {
    let root!: Root
    await act(() => {
      root = hydrateRoot(c, el)
    })
    roots.push(root)
    return root
  }

  it('takes over what the server wrote in front of the content, where it is', async () => {
    const App = ({ n }: { n: number }) => (
      <main>
        <meta name="n" content={'' + n} />
        <link rel="stylesheet" href="hydrate.css" precedence="a" />
        <link rel="canonical" href="/here" />
        <p>{n}</p>
      </main>
    )
    const c = serve(renderToString(<App n={1} />))
    expect(c.innerHTML).toBe(
      '<link rel="stylesheet" href="hydrate.css" data-precedence="a"><meta name="n" content="1"><link rel="canonical" href="/here"><main><p>1</p></main>',
    )
    const [link, meta, canonical, main] = [...c.children]
    const root = await hydrateIn(c, <App n={1} />)
    expect([...c.children]).toEqual([link, meta, canonical, main])
    expect(document.head.innerHTML).toBe('')
    await act(() => root.render(<App n={2} />))
    expect((meta as HTMLMetaElement).content).toBe('2')
    expect(c.querySelector('p')!.textContent).toBe('2')
    expect([...c.children]).toEqual([link, meta, canonical, main])
    // The stylesheet stays, as it would in the head.
    await act(() => root.render(null))
    expect([...c.children]).toEqual([link])
  })

  it('leaves what the server wrote for the head and the client does not render, as React does', async () => {
    const c = serve(
      renderToString(
        <main>
          <meta name="server" content="only" />
          <title>server</title>
          <p>x</p>
        </main>,
      ),
    )
    const p = c.querySelector('p')
    await hydrateIn(
      c,
      <main>
        <title>client</title>
        <p>x</p>
      </main>,
    )
    expect(c.querySelector('p')).toBe(p)
    expect(document.title).toBe('client')
    expect(document.querySelectorAll('title').length).toBe(1)
    expect(c.querySelector('meta[name="server"]')).not.toBe(null)
  })

  it('takes over the title of a document with its text, and corrects that', async () => {
    const App = ({ t }: { t: string }) => (
      <html>
        <head>
          <title>{t}</title>
        </head>
        <body>
          <p>x</p>
        </body>
      </html>
    )
    const doc = new DOMParser().parseFromString('<!doctype html>' + renderToString(<App t="server" />), 'text/html')
    const title = doc.querySelector('title')!
    const text = title.firstChild
    const made: string[] = []
    const { createElementNS, createTextNode } = Document.prototype
    Document.prototype.createElementNS = function (this: Document, ...args: [any, any]) {
      // Not what a development build makes in a document of its own, to compare attributes with.
      if (this === doc) made.push(args[1])
      return createElementNS.apply(this, args)
    } as any
    Document.prototype.createTextNode = function (this: Document, data: string) {
      made.push(data)
      return createTextNode.call(this, data)
    }
    try {
      await hydrateIn(doc, <App t="client" />)
    } finally {
      Object.assign(Document.prototype, { createElementNS, createTextNode })
    }
    expect(made).toEqual([])
    expect(doc.querySelector('title')).toBe(title)
    expect(title.firstChild).toBe(text)
    expect(doc.title).toBe('client')
  })

  it('finds what a stream sent late', async () => {
    const d = deferred<ReactNode>()
    const Show = ({ of }: { of: Promise<ReactNode> }) => use(of)
    const late = (
      <>
        <title>late</title>
        <link rel="stylesheet" href="stream-late.css" precedence="a" />
        <p>content</p>
      </>
    )
    const App = ({ of }: { of: Promise<ReactNode> }) => (
      <main>
        <Suspense fallback="wait">
          <Show of={of} />
        </Suspense>
      </main>
    )
    const next = await read(await renderToReadableStream(<App of={d.promise} />))
    const shell = await next()
    d.resolve(late)
    const patch = (await next())!
    expect(patch).toBe('<link rel="stylesheet" href="stream-late.css" data-precedence="a"/><title>late</title><template for="B:0"><!--$--><p>content</p><!--/$--></template>')
    // What a browser makes of it: the template replaces the fallback.
    const c = serve(shell + patch.replace(/<template.*/, ''))
    c.querySelector('main')!.innerHTML = '<!--$--><p>content</p><!--/$-->'
    const [link, title] = [...c.querySelectorAll('link, title')]
    const p = c.querySelector('p')
    const resolved = Object.assign(Promise.resolve(late), { status: 'fulfilled', value: late })
    const root = await hydrateIn(c, <App of={resolved} />)
    expect(c.querySelector('p')).toBe(p)
    expect([...document.querySelectorAll('link, title')]).toEqual([link, title])
    await act(() => root.render(null))
    expect([...document.querySelectorAll('link, title')]).toEqual([link])
  })
})
