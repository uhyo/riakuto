// A root in the document, or in its <html> or <body>: the <html>, <head> and <body> that are
// rendered are the document's own ("singletons"), which are never created, moved or removed.
import { Suspense, useState, type ReactNode } from 'react'
import { createRoot, hydrateRoot, type Root } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act, quiet } from './util'

const roots: Root[] = []
const own = <R extends Root>(r: R) => (roots.push(r), r)

beforeEach(() => {
  const html = document.documentElement
  for (const a of [...html.attributes]) html.removeAttribute(a.name)
  html.innerHTML = '<head></head><body></body>'
})
afterEach(async () => {
  for (const r of roots.splice(0)) await act(async () => r.unmount())
})

/** The document as markup, its attributes sorted. */
const markup = () => {
  const copy = document.documentElement.cloneNode(true) as HTMLElement
  for (const e of [copy, ...copy.querySelectorAll('*')]) {
    const l = [...e.attributes].sort((a, b) => (a.name < b.name ? -1 : 1))
    for (const a of l) e.removeAttribute(a.name)
    for (const a of l) e.setAttribute(a.name, a.value)
  }
  return copy.outerHTML
}

const Doc = ({ lang = 'en', title = 'a', children }: { lang?: string; title?: string; children?: ReactNode }) => (
  <html lang={lang}>
    <head>
      <meta name="x" />
      <title>{title}</title>
    </head>
    <body className="b">{children}</body>
  </html>
)

describe('createRoot(document)', () => {
  it('renders into the html, head and body that the document has, and gives up their attributes when unmounted', async () => {
    const { documentElement, head, body } = document
    documentElement.setAttribute('data-old', '1')
    body.setAttribute('style', 'color: red')
    const root = createRoot(document)
    await act(async () => root.render(<Doc>hello</Doc>))
    expect([document.documentElement, document.head, document.body]).toEqual([documentElement, head, body])
    expect(markup()).toBe('<html lang="en"><head><meta name="x"><title>a</title></head><body class="b">hello</body></html>')

    await act(async () => root.render(<Doc lang="ja" title="b"><p>1</p></Doc>))
    expect(markup()).toBe('<html lang="ja"><head><meta name="x"><title>b</title></head><body class="b"><p>1</p></body></html>')

    await act(async () => root.unmount())
    expect([document.documentElement, document.head, document.body]).toEqual([documentElement, head, body])
    expect(markup()).toBe('<html><head></head><body></body></html>')
  })

  it('leaves scripts, styles and stylesheets that are there, and clears the rest', async () => {
    document.head.innerHTML = '<link rel="stylesheet" href="a.css"><meta name="old"><style>p{}</style>'
    document.body.innerHTML = '<div>old</div><script>1</script>'
    const root = own(createRoot(document))
    await act(async () => root.render(<Doc><p>new</p></Doc>))
    expect(markup()).toBe(
      '<html lang="en"><head><link href="a.css" rel="stylesheet"><style>p{}</style><meta name="x"><title>a</title></head><body class="b"><script>1</script><p>new</p></body></html>',
    )
  })

  it('puts what is new where it goes, in the head and in the body', async () => {
    const root = own(createRoot(document))
    const App = ({ more }: { more?: boolean }) => (
      <html>
        <head>
          <title>t</title>
          {more && <meta name="more" />}
        </head>
        {more && <span>before</span>}
        <body>
          {more && <p>first</p>}
          <div>content</div>
        </body>
        {more && <span>after</span>}
      </html>
    )
    await act(async () => root.render(<App />))
    await act(async () => root.render(<App more />))
    expect(markup()).toBe(
      '<html><head><title>t</title><meta name="more"></head><body><span>before</span><p>first</p><div>content</div><span>after</span></body></html>',
    )
    await act(async () => root.render(<App />))
    expect(markup()).toBe('<html><head><title>t</title></head><body><div>content</div></body></html>')
  })

  it('handles events on the body', async () => {
    const root = own(createRoot(document))
    let clicks = 0
    const App = () => {
      const [n, setN] = useState(0)
      return (
        <html>
          <head />
          <body onClick={() => (clicks++, setN(n + 1))}>
            <button>{n}</button>
          </body>
        </html>
      )
    }
    await act(async () => root.render(<App />))
    await act(async () => void document.querySelector('button')!.click())
    expect(clicks).toBe(1)
    expect(document.body.innerHTML).toBe('<button>1</button>')
  })

  it('shows the html of a fallback while what is suspended is hidden', async () => {
    const root = own(createRoot(document))
    let resolve!: () => void
    const promise = new Promise<void>((r) => (resolve = r))
    let done = false
    const Wait = () => {
      if (!done) throw promise
      return <p>ready</p>
    }
    const App = ({ wait }: { wait?: boolean }) => (
      <Suspense
        fallback={
          <html data-fallback="">
            <head />
            <body>loading</body>
          </html>
        }
      >
        <html data-primary="">
          <head>
            <title>t</title>
          </head>
          <body>
            <div>content</div>
            {wait && <Wait />}
          </body>
        </html>
      </Suspense>
    )
    await act(async () => root.render(<App />))
    expect(document.documentElement.getAttribute('data-primary')).toBe('')
    await act(async () => root.render(<App wait />))
    expect(document.documentElement.hasAttribute('data-primary')).toBe(false)
    expect(document.documentElement.getAttribute('data-fallback')).toBe('')
    expect(document.querySelector('div')!.style.display).toBe('none')
    expect(document.body.textContent).toContain('loading')
    done = true
    await act(async () => resolve())
    expect(document.documentElement.getAttribute('data-primary')).toBe('')
    expect(document.documentElement.hasAttribute('data-fallback')).toBe(false)
    expect(document.querySelector('div')!.style.display).toBe('')
    expect(document.body.textContent).toBe('contentready')
  })
})

describe('createRoot in the <html> or the <body>', () => {
  it('puts a head in the head, and the rest in the body', async () => {
    for (const container of [document.documentElement, document.body]) {
      const root = createRoot(container)
      await act(async () =>
        root.render(
          <>
            <head>
              <meta name="m" />
            </head>
            <div>in body</div>
          </>,
        ),
      )
      expect(markup()).toBe('<html><head><meta name="m"></head><body><div>in body</div></body></html>')
      await act(async () => root.unmount())
      expect(markup()).toBe('<html><head></head><body></body></html>')
    }
  })
})

describe('hydrateRoot(document)', () => {
  it('takes what the server rendered, and the nodes that others put in the document stay', async () => {
    const App = () => {
      const [n, setN] = useState(0)
      return (
        <Doc>
          <button onClick={() => setN(n + 1)}>{n}</button>
        </Doc>
      )
    }
    document.documentElement.innerHTML = renderToString(<App />).replace(/^<html[^>]*>|<\/html>$/g, '')
    document.documentElement.setAttribute('lang', 'en')
    const extension = document.createElement('div')
    extension.id = 'extension'
    document.body.append(extension)
    const button = document.querySelector('button')!
    const errors: unknown[] = []
    const root = own(hydrateRoot(document, <App />, { onRecoverableError: (e) => errors.push(e) }))
    await act(async () => {})
    await act(async () => void button.click())
    expect(document.querySelector('button')).toBe(button)
    expect(button.textContent).toBe('1')
    expect(document.getElementById('extension')).toBe(extension)
    expect(errors).toEqual([])
    void root
  })

  it('gives a link or a script of a component in the head its own node, not that of a resource (#141)', async () => {
    const App = () => (
      <>
        <link rel="stylesheet" href="s" precedence="default" />
        <script async src="r" />
        <html>
          <head>
            <link rel="stylesheet" href="s" />
            <script src="sync" />
          </head>
          <body>hi</body>
        </html>
      </>
    )
    document.documentElement.innerHTML = renderToString(<App />).replace(/^<html[^>]*>|<\/html>$/g, '')
    const mine = [...document.head.querySelectorAll('link:not([data-precedence]), script:not([async])')]
    expect(mine.length).toBe(2)
    const errors: unknown[] = []
    const restore = quiet()
    let root!: Root
    try {
      root = hydrateRoot(document, <App />, { onRecoverableError: (e) => errors.push(e) })
      await act(async () => {})
      expect(errors).toEqual([])
      await act(async () => root.unmount())
    } finally {
      restore()
    }
    // The resources stay, and what the component rendered goes.
    expect(mine.map((n) => n.isConnected)).toEqual([false, false])
    expect(document.head.querySelectorAll('link[data-precedence], script[async]').length).toBe(2)
  })

  it('renders the whole document on the client when the markup does not match, in the same html, head and body', async () => {
    document.documentElement.innerHTML = renderToString(<Doc><p>server</p></Doc>).replace(/^<html[^>]*>|<\/html>$/g, '')
    const { documentElement, head, body } = document
    const p = document.querySelector('p')!
    const errors: unknown[] = []
    const restore = quiet()
    try {
      own(hydrateRoot(document, <Doc><div>client</div></Doc>, { onRecoverableError: (e) => errors.push(e) }))
      await act(async () => {})
    } finally {
      restore()
    }
    expect(errors.length).toBe(1)
    expect([document.documentElement, document.head, document.body]).toEqual([documentElement, head, body])
    expect(p.isConnected).toBe(false)
    expect(markup()).toBe('<html lang="en"><head><meta name="x"><title>a</title></head><body class="b"><div>client</div></body></html>')
  })
})
