// What is rendered anywhere and ends up in the <head>: title, meta and link elements, stylesheets
// with a precedence, async scripts, and what `preload` and the like ask for.
import { Activity, Suspense, use, useState, type ReactNode } from 'react'
import { createPortal, preconnect, prefetchDNS, preinit, preinitModule, preload, preloadModule } from 'react-dom'
import { hydrateRoot, type Root } from 'react-dom/client'
import { renderToReadableStream, renderToStaticMarkup, renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act, deferred, mount, quiet } from './util'

beforeEach(() => {
  document.head.innerHTML = ''
})

/**
 * The head, without the `<link rel="preload" as="style">` that React adds for each stylesheet
 * (riakuto puts the stylesheet itself there right away).
 */
const head = () => {
  const copy = document.head.cloneNode(true) as HTMLElement
  for (const l of copy.querySelectorAll('link[rel=preload][as=style]')) l.remove()
  return copy.innerHTML
}
/** The elements of the head as `tag` and sorted attributes, for where the two write attributes in a different order. */
const elements = () =>
  [...document.head.children].filter((e) => !e.matches('link[rel=preload][as=style]')).map(
    (e) =>
      e.localName +
      [...e.attributes]
        .map((a) => ` ${a.name}="${a.value}"`)
        .sort()
        .join(''),
  )

async function read(stream: ReadableStream<Uint8Array>) {
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  let s = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return s
    s += decoder.decode(value)
  }
}

describe('title, meta and link', () => {
  it('go into the head, from anywhere', async () => {
    document.head.innerHTML = '<title>old</title><meta charset="utf-8">'
    const { c } = await mount(
      <div>
        <title>hello</title>
        <meta name="a" content="b" />
        <link rel="icon" href="/i.png" />
        <p>x</p>
      </div>,
    )
    // The title of a document is its first one.
    expect(head()).toBe('<title>hello</title><title>old</title><meta charset="utf-8"><meta name="a" content="b"><link rel="icon" href="/i.png">')
    expect(document.title).toBe('hello')
    expect(c.innerHTML).toBe('<div><p>x</p></div>')
  })

  it('stay where they are in an svg, and with an itemProp', async () => {
    const { c } = await mount(
      <div>
        <svg>
          <title>drawing</title>
        </svg>
        <meta itemProp="x" content="y" />
        <title itemProp="t">t</title>
      </div>,
    )
    expect(head()).toBe('')
    expect(c.innerHTML).toBe('<div><svg><title>drawing</title></svg><meta itemprop="x" content="y"><title itemprop="t">t</title></div>')
  })

  it('are updated, and removed when they are unmounted', async () => {
    document.head.innerHTML = '<title>old</title>'
    function App({ n }: { n: number }) {
      return (
        <div>
          <title>{'page ' + n}</title>
          <meta name="n" content={'' + n} />
          {n < 3 && <link rel="canonical" href={'/' + n} />}
          <p>{n}</p>
        </div>
      )
    }
    const { c, render } = await mount(<App n={1} />)
    expect(head()).toBe('<title>page 1</title><title>old</title><meta name="n" content="1"><link rel="canonical" href="/1">')
    await render(<App n={2} />)
    expect(head()).toBe('<title>page 2</title><title>old</title><meta name="n" content="2"><link rel="canonical" href="/2">')
    await render(<App n={3} />)
    expect(head()).toBe('<title>page 3</title><title>old</title><meta name="n" content="3">')
    expect(c.innerHTML).toBe('<div><p>3</p></div>')
    await render(null)
    expect(head()).toBe('<title>old</title>')
  })

  it('are removed with an element around them', async () => {
    const { c, render } = await mount(
      <main>
        <section>
          <div>
            <title>inner</title>
            <meta name="a" content="b" />
          </div>
        </section>
      </main>,
    )
    expect(head()).toBe('<title>inner</title><meta name="a" content="b">')
    await render(<main />)
    expect(head()).toBe('')
    expect(c.innerHTML).toBe('<main></main>')
  })

  it('are not in the way of what is around them', async () => {
    function App({ items }: { items: string[] }) {
      return (
        <ul>
          <title>list</title>
          {items.map((i) => (
            <li key={i}>{i}</li>
          ))}
          <meta name="count" content={'' + items.length} />
        </ul>
      )
    }
    const { c, render } = await mount(<App items={['a', 'b']} />)
    await render(<App items={['c', 'b', 'a', 'd']} />)
    expect(c.innerHTML).toBe('<ul><li>c</li><li>b</li><li>a</li><li>d</li></ul>')
    await render(<App items={[]} />)
    expect(c.innerHTML).toBe('<ul></ul>')
    await render(<App items={['x']} />)
    expect(c.innerHTML).toBe('<ul><li>x</li></ul>')
    expect(head()).toBe('<title>list</title><meta name="count" content="1">')
  })

  it('come and go with a component', async () => {
    let set!: (v: boolean) => void
    const Page = () => (
      <>
        <title>page</title>
        <p>page</p>
      </>
    )
    function App() {
      const [on, setOn] = useState(false)
      set = setOn
      return (
        <div>
          <title>app</title>
          {on && <Page />}
        </div>
      )
    }
    const { c } = await mount(<App />)
    expect(document.title).toBe('app')
    await act(async () => set(true))
    expect(document.title).toBe('page')
    expect(c.innerHTML).toBe('<div><p>page</p></div>')
    await act(async () => set(false))
    expect(document.title).toBe('app')
    expect(head()).toBe('<title>app</title>')
  })

  it('are not in the head while their content is hidden', async () => {
    const Tab = ({ mode }: { mode: 'visible' | 'hidden' }) => (
      <div>
        <title>visible</title>
        <Activity mode={mode}>
          <section>
            <title>tab</title>
            <meta name="tab" content="1" />
          </section>
        </Activity>
      </div>
    )
    const { render } = await mount(<Tab mode="hidden" />)
    expect(document.title).toBe('visible')
    expect(document.head.querySelector('meta')).toBe(null)
    await render(<Tab mode="visible" />)
    expect(document.title).toBe('tab')
    expect(document.head.querySelector('meta')).not.toBe(null)
    await render(<Tab mode="hidden" />)
    expect(document.title).toBe('visible')
    expect(document.head.querySelectorAll('title, meta').length).toBe(1)
    await render(null)
    expect(document.head.children.length).toBe(0)
  })

  it('are not in the head while a boundary shows its fallback, which has its own', async () => {
    const d = deferred<string>()
    const Show = (): ReactNode => use(d.promise)
    const App = ({ wait }: { wait?: boolean }) => (
      <Suspense fallback={<title>loading</title>}>
        <div>
          <title>content</title>
          {wait && <Show />}
        </div>
      </Suspense>
    )
    const { render } = await mount(<App />)
    expect(document.title).toBe('content')
    await render(<App wait />)
    expect(document.title).toBe('loading')
    expect(document.head.querySelectorAll('title').length).toBe(1)
    await act(async () => d.resolve('x'))
    expect(document.title).toBe('content')
    expect(document.head.querySelectorAll('title').length).toBe(1)
  })

  it('go into the head from a portal', async () => {
    const el = document.createElement('div')
    const { render } = await mount(
      <div>
        {createPortal(
          <>
            <title>portal</title>
            <b>p</b>
          </>,
          el,
        )}
      </div>,
    )
    expect(head()).toBe('<title>portal</title>')
    expect(el.innerHTML).toBe('<b>p</b>')
    await render(null)
    expect(head()).toBe('')
    expect(el.innerHTML).toBe('')
  })

  it('get a ref, which is the element in the head', async () => {
    let node: HTMLMetaElement | null = null
    const { render } = await mount(<meta name="r" content="1" ref={(n) => void (node = n)} />)
    expect(node).toBe(document.head.querySelector('meta'))
    await render(null)
    expect(node).toBe(null)
  })
})

describe('stylesheets', () => {
  it('go into the head by precedence, one for each href', async () => {
    document.head.innerHTML = '<title>old</title>'
    const { c, render } = await mount(
      <div>
        <link rel="stylesheet" href="a.css" precedence="default" />
        <link rel="stylesheet" href="b.css" precedence="high" />
        <link rel="stylesheet" href="c.css" precedence="default" />
        <link rel="stylesheet" href="a.css" precedence="default" />
        <style href="s1" precedence="default">{'.a{}'}</style>
        <p>z</p>
      </div>,
    )
    expect(elements()).toEqual([
      'link data-precedence="default" href="a.css" rel="stylesheet"',
      'link data-precedence="default" href="c.css" rel="stylesheet"',
      'style data-href="s1" data-precedence="default"',
      'link data-precedence="high" href="b.css" rel="stylesheet"',
      'title',
    ])
    expect(document.head.querySelector('style')!.textContent).toBe('.a{}')
    expect(c.innerHTML).toBe('<div><p>z</p></div>')
    // A new href is another stylesheet, and what was there stays, also when nothing renders it any more.
    await render(
      <div>
        <link rel="stylesheet" href="a2.css" precedence="default" />
      </div>,
    )
    await render(null)
    expect(elements()).toEqual([
      'link data-precedence="default" href="a.css" rel="stylesheet"',
      'link data-precedence="default" href="c.css" rel="stylesheet"',
      'style data-href="s1" data-precedence="default"',
      'link data-precedence="default" href="a2.css" rel="stylesheet"',
      'link data-precedence="high" href="b.css" rel="stylesheet"',
      'title',
    ])
  })

  it('stay where they are without a precedence', async () => {
    const { c } = await mount(
      <div>
        <link rel="stylesheet" href="plain.css" />
        <style>{'.b{}'}</style>
        <style href="x">{'.c{}'}</style>
      </div>,
    )
    expect(head()).toBe('')
    expect(c.innerHTML).toBe('<div><link rel="stylesheet" href="plain.css"><style>.b{}</style><style href="x">.c{}</style></div>')
  })

  it('are used as they are when the document has them', async () => {
    // Each href is one that no other test has used: a stylesheet is put into a document once.
    document.head.innerHTML = '<link rel="stylesheet" href="u1.css" data-precedence="x"><link rel="stylesheet" href="u2.css" data-precedence="y">'
    await mount(
      <>
        <link rel="stylesheet" href="u2.css" precedence="y" />
        <link rel="stylesheet" href="u3.css" precedence="x" />
      </>,
    )
    expect(head()).toBe(
      '<link rel="stylesheet" href="u1.css" data-precedence="x"><link rel="stylesheet" href="u3.css" data-precedence="x"><link rel="stylesheet" href="u2.css" data-precedence="y">',
    )
  })

  it('are found in the one element that the server writes the styles of a precedence as', async () => {
    document.head.innerHTML = '<style data-precedence="x" data-href="m1 m2">.a{}.b{}</style>'
    await mount(
      <>
        <style href="m2" precedence="x">{'.b{}'}</style>
        <style href="m3" precedence="x">{'.c{}'}</style>
      </>,
    )
    expect([...document.head.children].map((n) => [n.localName, n.getAttribute('data-href'), n.textContent])).toEqual([
      ['style', 'm1 m2', '.a{}.b{}'],
      ['style', 'm3', '.c{}'],
    ])
  })

  it('do not keep content from being shown in a test', async () => {
    let set!: (n: number) => void
    function App() {
      const [n, setN] = useState(0)
      set = setN
      return (
        <div>
          <Suspense fallback="wait">
            {n}
            {n > 0 && <link rel="stylesheet" href={'t' + n + '.css'} precedence="default" />}
          </Suspense>
        </div>
      )
    }
    const { c } = await mount(<App />)
    await act(async () => set(1))
    expect(c.innerHTML).toBe('<div>1</div>')
    expect(head()).toBe('<link rel="stylesheet" href="t1.css" data-precedence="default">')
  })
})

describe('scripts', () => {
  it('go into the head once when they are async', async () => {
    const restore = quiet() // React warns that a script it renders in place is not run
    try {
      const { c, render } = await mount(
        <div>
          <script async src="x.js" />
          <script async src="x.js" />
          <script src="y.js" />
        </div>,
      )
      expect(head()).toBe('<script async="" src="x.js"></script>')
      expect(c.innerHTML).toBe('<div><script src="y.js"></script></div>')
      await render(null)
      expect(head()).toBe('<script async="" src="x.js"></script>')
    } finally {
      restore()
    }
  })
})

describe('preload and the like', () => {
  function App() {
    prefetchDNS('https://d.example')
    // The attributes are written in an order of their own, whatever that of the options, and what
    // is needed first is written first, whatever is asked for first.
    preload('/img.png', { imageSizes: '100vw', imageSrcSet: 'a 1x', fetchPriority: 'high', as: 'image' })
    preload('/f.woff2', { type: 'font/woff2', crossOrigin: 'anonymous', as: 'font' })
    preconnect('https://c.example', { crossOrigin: 'anonymous' })
    preloadModule('/m.js', { integrity: 'im', crossOrigin: 'anonymous', as: 'script' })
    preinit('/s.css', { as: 'style' })
    preinit('/s2.css', { fetchPriority: 'low', integrity: 'is', crossOrigin: 'anonymous', precedence: 'high', as: 'style' })
    preinit('/x.js', { nonce: 'n', fetchPriority: 'low', integrity: 'ix', crossOrigin: 'use-credentials', as: 'script' })
    preinitModule('/mm.js', { nonce: 'n', integrity: 'imm' })
    preload('/f.woff2', { as: 'font', crossOrigin: 'anonymous', type: 'font/woff2' })
    preload('/data.json', { fetchPriority: 'high', type: 'application/json', nonce: 'n', integrity: 'id', as: 'fetch' })
    return <p>hi</p>
  }
  const written =
    '<link href="https://d.example" rel="dns-prefetch"/><link rel="preconnect" href="https://c.example" crossorigin=""/>' +
    '<link rel="preload" href="/f.woff2" as="font" crossorigin="" type="font/woff2"/>' +
    '<link rel="preload" as="image" fetchPriority="high" imageSrcSet="a 1x" imageSizes="100vw"/>' +
    '<link rel="stylesheet" href="/s.css" data-precedence="default"/>' +
    '<link rel="stylesheet" href="/s2.css" data-precedence="high" crossorigin="" integrity="is" fetchPriority="low"/>' +
    '<script src="/x.js" async="" crossorigin="use-credentials" integrity="ix" fetchPriority="low" nonce="n"></script>' +
    '<script src="/mm.js" type="module" async="" integrity="imm" nonce="n"></script>' +
    '<link rel="modulepreload" href="/m.js" crossorigin="" integrity="im"/>' +
    '<link rel="preload" href="/data.json" as="fetch" integrity="id" nonce="n" type="application/json" fetchPriority="high"/>'

  it('put a link, a stylesheet or a script into the head, once', async () => {
    const { render } = await mount(<App />)
    await render(<App />)
    expect(elements().sort()).toEqual([
      'link as="fetch" fetchpriority="high" href="/data.json" integrity="id" nonce="n" rel="preload" type="application/json"',
      'link as="font" crossorigin="" href="/f.woff2" rel="preload" type="font/woff2"',
      'link as="image" fetchpriority="high" imagesizes="100vw" imagesrcset="a 1x" rel="preload"',
      'link crossorigin="" data-precedence="high" fetchpriority="low" href="/s2.css" integrity="is" rel="stylesheet"',
      'link crossorigin="" href="/m.js" integrity="im" rel="modulepreload"',
      'link crossorigin="" href="https://c.example" rel="preconnect"',
      'link data-precedence="default" href="/s.css" rel="stylesheet"',
      'link href="https://d.example" rel="dns-prefetch"',
      'script async="" crossorigin="use-credentials" fetchpriority="low" integrity="ix" nonce="n" src="/x.js"',
      'script async="" integrity="imm" nonce="n" src="/mm.js" type="module"',
    ])
  })

  it('are written in front of what the server renders', () => {
    expect(renderToString(<App />)).toBe(written + '<p>hi</p>')
  })

  it('are written into the head of a document', async () => {
    const page = (
      <html>
        <head>
          <meta charSet="utf-8" />
        </head>
        <body>
          <App />
        </body>
      </html>
    )
    const html = '<html><head><meta charSet="utf-8"/>' + written + '</head><body><p>hi</p></body></html>'
    expect(renderToString(page)).toBe(html)
    expect(await read(await renderToReadableStream(page))).toBe('<!DOCTYPE html>' + html)
  })
})

describe('on the server', () => {
  const page = (
    <div>
      <title>hi</title>
      <meta name="a" content="b" />
      <link rel="icon" href="i" />
      <link rel="stylesheet" href="a.css" precedence="p1" />
      <link rel="stylesheet" href="b.css" precedence="p2" />
      <link rel="stylesheet" href="c.css" precedence="p1" />
      <link rel="stylesheet" href="a.css" precedence="p1" />
      <link rel="stylesheet" href="n.css" />
      <script async src="s.js" />
      <svg>
        <title>s</title>
      </svg>
      <p>x</p>
    </div>
  )
  const html =
    '<link rel="stylesheet" href="a.css" data-precedence="p1"/><link rel="stylesheet" href="c.css" data-precedence="p1"/>' +
    '<link rel="stylesheet" href="b.css" data-precedence="p2"/><script async="" src="s.js"></script>' +
    '<title>hi</title><meta name="a" content="b"/><link rel="icon" href="i"/>' +
    '<div><link rel="stylesheet" href="n.css"/><svg><title>s</title></svg><p>x</p></div>'

  it('everything for the head is written first: stylesheets by precedence, scripts, then the rest', async () => {
    expect(renderToString(page)).toBe(html)
    expect(renderToStaticMarkup(page)).toBe(html)
    expect(await read(await renderToReadableStream(page))).toBe(html)
  })

  it('writes a style with its precedence and href', () => {
    expect(
      renderToString(
        <p>
          <style href="h" precedence="p1">{'.x{}'}</style>
        </p>,
      ),
    ).toBe('<style data-precedence="p1" data-href="h">.x{}</style><p></p>')
  })

  it('writes the styles of one precedence as one, after its stylesheets', () => {
    expect(
      renderToString(
        <p>
          <style href="a" precedence="p1">{'.a{}'}</style>
          <style href="b" precedence="p2">{'.b{}</style>'}</style>
          <link rel="stylesheet" href="l.css" precedence="p1" />
          <style href="c" precedence="p1">{'.c{}'}</style>
        </p>,
      ),
    ).toBe(
      '<link rel="stylesheet" href="l.css" data-precedence="p1"/><style data-precedence="p1" data-href="a c">.a{}.c{}</style>' +
        '<style data-precedence="p2" data-href="b">.b{}</\\73 tyle></style><p></p>',
    )
  })

  it('writes it into the head when there is one', async () => {
    const doc = (
      <html>
        <head>
          <title>a</title>
          <base href="/" />
        </head>
        <body>
          <title>b</title>
          <meta name="x" />
          <link rel="stylesheet" href="a.css" precedence="p1" />
          <p>x</p>
        </body>
      </html>
    )
    const html = '<html><head><link rel="stylesheet" href="a.css" data-precedence="p1"/><title>a</title><title>b</title><meta name="x"/><base href="/"/></head><body><p>x</p></body></html>'
    expect(renderToString(doc)).toBe(html)
    expect(await read(await renderToReadableStream(doc))).toBe('<!DOCTYPE html>' + html)
  })

  it('puts the encoding and the viewport first', () => {
    expect(
      renderToString(
        <html>
          <head>
            <title>t</title>
            <link rel="stylesheet" href="a.css" precedence="p" />
            <meta charSet="utf-8" />
            <meta name="viewport" content="width=device-width" />
          </head>
          <body />
        </html>,
      ),
    ).toBe(
      '<html><head><meta charSet="utf-8"/><meta name="viewport" content="width=device-width"/><link rel="stylesheet" href="a.css" data-precedence="p"/><title>t</title></head><body></body></html>',
    )
  })

  it('leaves out the title of a fallback, but not that of content that is not ready', () => {
    const never = new Promise<never>(() => {})
    const Wait = (): ReactNode => {
      throw never
    }
    expect(
      renderToString(
        <div>
          <Suspense fallback={<title>fallback</title>}>
            <title>content</title>
            <p>c</p>
          </Suspense>
        </div>,
      ),
    ).toBe('<title>content</title><div><!--$--><p>c</p><!--/$--></div>')
    expect(
      renderToString(
        <div>
          <Suspense fallback={<><title>fallback</title><p>f</p></>}>
            <title>content</title>
            <Wait />
          </Suspense>
        </div>,
      ).replace(/<template[^>]*>/, '<template>'),
    ).toBe('<title>content</title><div><!--$!--><template></template><p>f</p><!--/$--></div>')
  })
})

describe('hydration', () => {
  const mounted: { root: Root; c: HTMLElement }[] = []
  afterEach(async () => {
    for (const { root, c } of mounted.splice(0)) {
      await act(async () => root.unmount())
      c.remove()
    }
  })
  const page = (t: string) => (
    <div>
      <title>{t}</title>
      <link rel="stylesheet" href="hy.css" precedence="p1" />
      <p>x</p>
    </div>
  )

  it('takes over the title in the head, and the content after what was written for the head', async () => {
    document.head.innerHTML = '<title>static</title>'
    const c = document.createElement('div')
    document.body.append(c)
    c.innerHTML = renderToString(page('one'))
    const p = c.querySelector('p')
    let root!: Root
    await act(async () => {
      root = hydrateRoot(c, page('one'))
    })
    mounted.push({ root, c })
    expect(document.head.querySelectorAll('title').length).toBe(1)
    expect(document.title).toBe('one')
    expect(c.querySelector('p')).toBe(p)
    // The stylesheet that the server wrote is the one: no other is added.
    expect(document.querySelectorAll('link[rel=stylesheet]').length).toBe(1)
    await act(async () => root.render(page('two')))
    expect(document.title).toBe('two')
    expect(c.querySelector('p')).toBe(p)
  })

  it('takes over a document', async () => {
    const App = ({ t }: { t: string }) => (
      <html>
        <head>
          <meta charSet="utf-8" />
          <title>{t}</title>
        </head>
        <body>
          <link rel="stylesheet" href="doc.css" precedence="p1" />
          <meta name="a" content="b" />
          <p>x</p>
        </body>
      </html>
    )
    const html = renderToString(<App t="one" />)
    const frame = document.createElement('iframe')
    document.body.append(frame)
    const doc = frame.contentDocument!
    doc.open()
    doc.write('<!DOCTYPE html>' + html)
    doc.close()
    const nodes = [...doc.head.children]
    const p = doc.querySelector('p')
    let root!: Root
    await act(async () => {
      root = hydrateRoot(doc, <App t="one" />)
    })
    expect([...doc.head.children]).toEqual(nodes)
    expect(doc.querySelector('p')).toBe(p)
    await act(async () => root.render(<App t="two" />))
    expect(doc.title).toBe('two')
    expect([...doc.head.children]).toEqual(nodes)
    await act(async () => root.unmount())
    frame.remove()
  })
})
