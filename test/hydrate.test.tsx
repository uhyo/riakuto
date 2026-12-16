// hydrateRoot, beyond what test/conformance/hydrate.test.tsx shows React and riakuto to agree on:
// markup that differs, boundaries of a stream that are still waiting, and a whole document.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ErrorBoundary,
  Suspense,
  act,
  createElement,
  createPortal,
  hydrateRoot,
  lazy,
  memo,
  use,
  useEffect,
  useId,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type Root,
} from 'riakuto'
import { prerender, renderToReadableStream, renderToString, resume } from 'riakuto/server'
import { click, deferred, mount } from './util'

const roots: Root[] = []
afterEach(() => {
  for (const root of roots.splice(0)) root.unmount()
  document.body.textContent = ''
  loading(false)
})

function serve(html: string) {
  const c = document.createElement('div')
  document.body.append(c)
  c.innerHTML = html
  return c
}
async function hydrateIn(c: Element | Document, client: ReactNode, options?: Parameters<typeof hydrateRoot>[2]) {
  let root!: Root
  await act(() => {
    root = hydrateRoot(c, client, options)
  })
  roots.push(root)
  return { root, render: (el: ReactNode) => act(() => root.render(el)) }
}
const hydrate = async (client: ReactNode, server: ReactNode = client) => {
  const c = serve(renderToString(server))
  return { c, ...(await hydrateIn(c, client)) }
}

/** Makes the document say that it is (not) being parsed. */
function loading(on: boolean) {
  Object.defineProperty(document, 'readyState', { configurable: true, get: () => (on ? 'loading' : 'complete') })
}
/** The end of the response: the parser is done. */
const loaded = () =>
  act(() => {
    loading(false)
    document.dispatchEvent(new Event('DOMContentLoaded'))
  })

/** Reads the first chunk of a stream: the shell, with the fallbacks of what is not ready. */
async function shell(element: ReactNode) {
  const stream = await renderToReadableStream(element)
  const reader = stream.getReader()
  const { value } = await reader.read()
  return {
    html: new TextDecoder().decode(value),
    /** The next chunk, once `settle` has made something ready. */
    async next(settle: () => void) {
      settle()
      return new TextDecoder().decode((await reader.read()).value)
    },
  }
}

// jsdom parses `<?start name="B:0">` as a comment, which is what a browser without Declarative
// Partial Updates does. These helpers make the DOM that a browser with them has.
/** Turns the comments into the processing instructions that the parser of such a browser makes. */
function instructions(root: Node) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_COMMENT)
  const found: Comment[] = []
  while (walker.nextNode()) if (/^\?(start|end)/.test((walker.currentNode as Comment).data)) found.push(walker.currentNode as Comment)
  for (const c of found) {
    const [, target, data = ''] = /^\?(\w+) ?(.*)$/.exec(c.data)!
    c.replaceWith(document.createProcessingInstruction(target, data))
  }
}
const marker = (root: Node, name: string) => {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_PROCESSING_INSTRUCTION)
  while (walker.nextNode()) if ((walker.currentNode as ProcessingInstruction).data === `name="${name}"`) return walker.currentNode as ProcessingInstruction
  throw Error('no marker ' + name)
}
const endOf = (start: Node) => {
  let depth = 0
  for (let n = start.nextSibling; n; n = n.nextSibling)
    if (n.nodeType === 7) {
      if ((n as ProcessingInstruction).target === 'start') depth++
      else if (!depth--) return n
    }
  throw Error('no end')
}
/**
 * What the parser does with `<template for={name}>`, in the steps that Chromium takes: the fallback
 * goes when the template starts, the content is put between the markers as it is parsed, and the
 * markers go when the template ends. `steps` stops after that many of them.
 */
function patch(root: Node, name: string, html: string, steps = 3) {
  const start = marker(root, name)
  const end = endOf(start)
  while (start.nextSibling !== end) start.nextSibling!.remove()
  if (steps < 2) return
  const t = document.createElement('template')
  t.innerHTML = html
  instructions(t.content)
  end.before(t.content)
  if (steps < 3) return
  start.remove()
  end.remove()
}
/** The templates of a response, as `[name, html]`. */
const templates = (html: string) => [...html.matchAll(/<template for="([^"]+)">(.*?)<\/template>(?=<template for|$)/gs)].map((m) => [m[1], m[2]])

const comments = (root: Node) => {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_COMMENT | NodeFilter.SHOW_PROCESSING_INSTRUCTION)
  let n = 0
  while (walker.nextNode()) n++
  return n
}

describe('markup that differs', () => {
  it('renders it all again on the client, as React does', async () => {
    const c = serve('\n  <ul class="server" title="kept"><li>one</li> <li>2</li><li>gone</li></ul><p>stale</p>\n')
    const [one, two] = c.querySelectorAll('li')
    const ul = c.querySelector('ul')
    const clicks: string[] = []
    await hydrateIn(
      c,
      <>
        <ul className="client" onClick={() => clicks.push('ul')}>
          <li>one</li>
          <li>two</li>
          <li>
            <b>new</b>
          </li>
        </ul>
        <footer>added</footer>
      </>,
    )
    // A text that differs stops the hydration: nothing of what the server sent is kept.
    expect(c.innerHTML).toBe('<ul class="client"><li>one</li><li>two</li><li><b>new</b></li></ul><footer>added</footer>')
    expect(c.querySelector('ul')).not.toBe(ul)
    expect([...c.querySelectorAll('li')].slice(0, 2)).not.toContain(one)
    expect([...c.querySelectorAll('li')].slice(0, 2)).not.toContain(two)
    await click(c.querySelector('b'))
    expect(clicks).toEqual(['ul'])
  })

  it('leaves the scripts, styles and stylesheets of a body that it renders again', async () => {
    const body = document.createElement('body')
    body.innerHTML = '<script>1</script><p>server</p><style>p{}</style><link rel="stylesheet" href="a.css"><i>other</i>'
    const errors: unknown[] = []
    const { root } = await hydrateIn(body, <p>client</p>, { onRecoverableError: (e) => errors.push(e) })
    expect(errors.length).toBe(1)
    expect(body.innerHTML).toBe('<script>1</script><style>p{}</style><link rel="stylesheet" href="a.css"><p>client</p>')
    roots.splice(roots.indexOf(root), 1)
    root.unmount()
  })

  it('puts a new node where it belongs among the ones that stay', async () => {
    const App = ({ client }: { client?: boolean }) => (
      <div>
        {client && <i>first</i>}
        <p>a</p>
        {client && 'text'}
        <p>b</p>
        {client && <i>last</i>}
      </div>
    )
    const c = serve(renderToString(<App />))
    const ps = [...c.querySelectorAll('p')]
    await hydrateIn(c, <App client />)
    expect(c.innerHTML).toBe('<div><i>first</i><p>a</p>text<p>b</p><i>last</i></div>')
    expect([...c.querySelectorAll('p')]).toEqual(ps)
  })

  it('removes the comments of the server', async () => {
    const App = () => (
      <p>
        a{'b'}
        <Suspense fallback="…">{'c'}</Suspense>
      </p>
    )
    const { c } = await hydrate(<App />)
    expect(c.innerHTML).toBe('<p>abc</p>')
    expect(c.querySelector('p')!.childNodes.length).toBe(3)
  })

  it('leaves an inner HTML and the text of a textarea alone', async () => {
    const App = () => (
      <div>
        <article dangerouslySetInnerHTML={{ __html: '<b>raw</b> <!--c--> text' }} />
        <textarea defaultValue="held" onChange={() => {}} />
      </div>
    )
    const { c } = await hydrate(<App />)
    expect(c.querySelector('article')!.innerHTML).toBe('<b>raw</b> <!--c--> text')
    expect(c.querySelector('textarea')!.value).toBe('held')
    expect(c.querySelector('textarea')!.defaultValue).toBe('held')
  })

  it('does not move the focus to an element with autoFocus', async () => {
    const App = () => (
      <div>
        <input id="a" />
        <input id="b" autoFocus />
      </div>
    )
    const c = serve(renderToString(<App />))
    c.querySelector<HTMLElement>('#a')!.focus()
    await hydrateIn(c, <App />)
    expect(document.activeElement).toBe(c.querySelector('#a'))
  })

  it('gives a custom element the values that markup cannot carry', async () => {
    class Holder extends HTMLElement {
      items: unknown
      changed = 0
      static observedAttributes = ['label']
      attributeChangedCallback() {
        this.changed++
      }
    }
    customElements.define('x-holder', Holder)
    const items = [1, 2]
    const heard: string[] = []
    const el = createElement('x-holder' as any, { label: 'l', items, onPicked: () => heard.push('picked') } as any)
    const c = serve(renderToString(el))
    const node = c.firstChild as Holder
    const changed = node.changed
    await hydrateIn(c, el)
    expect(c.firstChild).toBe(node)
    expect(node.items).toBe(items)
    // Attributes are not written again.
    expect(node.changed).toBe(changed)
    node.dispatchEvent(new Event('Picked'))
    expect(heard).toEqual(['picked'])
  })

  it('renders a portal', async () => {
    const target = document.createElement('aside')
    document.body.append(target)
    const App = ({ client }: { client?: boolean }) => (
      <div>
        <p>in place</p>
        {client && createPortal(<b onClick={() => {}}>elsewhere</b>, target)}
        <p>after</p>
      </div>
    )
    const c = serve(renderToString(<App />))
    const ps = [...c.querySelectorAll('p')]
    await hydrateIn(c, <App client />)
    expect([...c.querySelectorAll('p')]).toEqual(ps)
    expect(c.innerHTML).toBe('<div><p>in place</p><p>after</p></div>')
    expect(target.innerHTML).toBe('<b>elsewhere</b>')
  })

  it('shows the fallback of an error boundary when the client fails', async () => {
    const errors: unknown[] = []
    const Content = ({ fail }: { fail?: boolean }) => {
      if (fail) throw new Error('client only')
      return <b>fine</b>
    }
    const App = ({ fail }: { fail?: boolean }) => (
      <div>
        <p>before</p>
        <ErrorBoundary fallback={<i>failed</i>} onError={(e) => errors.push(e)}>
          <span>
            <Content fail={fail} />
          </span>
        </ErrorBoundary>
        <p>after</p>
      </div>
    )
    const c = serve(renderToString(<App />))
    const ps = [...c.querySelectorAll('p')]
    await hydrateIn(c, <App fail />)
    expect(c.innerHTML).toBe('<div><p>before</p><i>failed</i><p>after</p></div>')
    expect([...c.querySelectorAll('p')]).toEqual(ps)
    expect(errors.length).toBe(1)
  })

  it('renders with the snapshot of the client when there is none for the server', async () => {
    const Show = () => <p>{useSyncExternalStore(() => () => {}, () => 'only one')}</p>
    const c = serve('<p>only one</p>')
    const p = c.firstChild
    await hydrateIn(c, <Show />)
    expect(c.innerHTML).toBe('<p>only one</p>')
    expect(c.firstChild).toBe(p)
  })
})

describe('a boundary that suspends when it is hydrated', () => {
  const setup = () => {
    const gate = deferred<string>()
    const Content = ({ server, n }: { server?: boolean; n: number }): ReactNode => (
      <b onClick={() => {}}>
        {server ? 'data' : use(gate.promise)} {n}
      </b>
    )
    const Item = ({ server, n }: { server?: boolean; n: number }) => (
      <Suspense fallback={<i>wait</i>}>
        <Content server={server} n={n} />
      </Suspense>
    )
    return { gate, Item }
  }

  it('stays as the server sent it while what is around it is rendered again', async () => {
    const { gate, Item } = setup()
    const Same = memo(Item)
    const App = ({ server, n, extra }: { server?: boolean; n: number; extra?: boolean }) => (
      <div>
        {extra && <u>extra</u>}
        <Same server={server} n={1} />
        <p>{n}</p>
      </div>
    )
    const c = serve(renderToString(<App server n={1} />))
    const b = c.querySelector('b')
    const { render } = await hydrateIn(c, <App n={1} />)
    await render(<App n={2} extra />)
    // Nothing new reaches it, and what is new goes in front of it.
    expect(c.querySelector('b')).toBe(b)
    expect(c.textContent).toBe('extradata 12')
    expect(c.querySelector('u')!.nextSibling!.nodeType).toBe(8)
    await act(() => gate.resolve('data'))
    expect(c.querySelector('b')).toBe(b)
    expect(c.textContent).toBe('extradata 12')
    expect(comments(c)).toBe(0)
  })

  it('shows its fallback when new props reach it while it still suspends, as React does (#135)', async () => {
    const { gate, Item } = setup()
    const App = ({ server, n }: { server?: boolean; n: number }) => (
      <div>
        <Item server={server} n={n} />
      </div>
    )
    const tell = vi.fn()
    const c = serve(renderToString(<App server n={1} />))
    const { render } = await hydrateIn(c, <App n={1} />, { onRecoverableError: tell })
    await render(<App n={2} />)
    expect(c.innerHTML).toBe('<div><i>wait</i></div>')
    await act(() => gate.resolve('data'))
    expect(c.innerHTML).toBe('<div><b>data 2</b></div>')
    expect(tell).not.toHaveBeenCalled()
  })

  it('is hydrated with its old props first when it can be, and then gets the new ones, as React does (#135)', async () => {
    const { gate, Item } = setup()
    const App = ({ server, n }: { server?: boolean; n: number }) => (
      <div>
        <Item server={server} n={n} />
      </div>
    )
    const tell = vi.fn()
    const c = serve(renderToString(<App server n={1} />))
    const b = c.querySelector('b')
    const { root } = await hydrateIn(c, <App n={1} />, { onRecoverableError: tell })
    await act(async () => {
      root.render(<App n={2} />)
      gate.resolve('data')
    })
    expect(c.querySelector('b')).toBe(b)
    expect(c.innerHTML).toBe('<div><b>data 2</b></div>')
    expect(tell).not.toHaveBeenCalled()
  })

  it('moves with its key, and goes when it is removed', async () => {
    const { gate, Item } = setup()
    const Same = memo(Item)
    const App = ({ server, order }: { server?: boolean; order: number[] }) => (
      <div>
        {order.map((n) => (
          <Same key={n} server={server} n={n} />
        ))}
      </div>
    )
    const c = serve(renderToString(<App server order={[1, 2, 3]} />))
    const bs = [...c.querySelectorAll('b')]
    const { render } = await hydrateIn(c, <App order={[1, 2, 3]} />)
    await render(<App order={[3, 1]} />)
    expect([...c.querySelectorAll('b')]).toEqual([bs[2], bs[0]])
    expect(c.textContent).toBe('data 3data 1')
    await act(() => gate.resolve('data'))
    expect([...c.querySelectorAll('b')]).toEqual([bs[2], bs[0]])
    expect(c.innerHTML).toBe('<div><b>data 3</b><b>data 1</b></div>')
  })

  it('is rendered by the client instead when it gets hidden', async () => {
    const { gate, Item } = setup()
    const outer = deferred<string>()
    const Outer = ({ wait }: { wait?: boolean }) => <p>{wait ? use(outer.promise) : 'shown'}</p>
    let setWait!: (w: boolean) => void
    const App = ({ server }: { server?: boolean }) => {
      const [wait, set] = useState(false)
      setWait = set
      return (
        <div>
          <Suspense fallback={<u>outer</u>}>
            <Outer wait={wait} />
            <Item server={server} n={1} />
          </Suspense>
        </div>
      )
    }
    const c = serve(renderToString(<App server />))
    await hydrateIn(c, <App />)
    expect(c.textContent).toBe('showndata 1')
    // The boundary around it shows its fallback: the markup that was never hydrated cannot stay visible.
    await act(() => setWait(true))
    expect(c.querySelector('b')).toBe(null)
    expect(c.querySelector('u')!.textContent).toBe('outer')
    await act(() => {
      outer.resolve('back')
      gate.resolve('data')
    })
    expect(c.querySelector('u')).toBe(null)
    expect(c.textContent).toBe('backdata 1')
  })

  it('hydrates when its code has loaded, inside of one that had to wait too', async () => {
    const a = deferred<{ default: () => ReactNode }>()
    const b = deferred<{ default: () => ReactNode }>()
    const clicks: string[] = []
    const Inner = () => <button onClick={() => clicks.push('inner')}>inner</button>
    const Outer = ({ Child }: { Child: any }) => (
      <section onClick={() => clicks.push('outer')}>
        <Suspense fallback="inner…">
          <Child />
        </Suspense>
      </section>
    )
    const LazyInner = lazy(() => b.promise)
    const LazyOuter = lazy(() => a.promise)
    const tree = (Content: any) => (
      <Suspense fallback="outer…">
        <Content />
      </Suspense>
    )
    const c = serve(renderToString(tree(() => <Outer Child={Inner} />)))
    const button = c.querySelector('button')!
    await hydrateIn(c, tree(LazyOuter))
    await act(() => a.resolve({ default: () => <Outer Child={LazyInner} /> }))
    await click(button)
    expect(clicks).toEqual(['outer'])
    await act(() => b.resolve({ default: Inner }))
    await click(button)
    expect(clicks).toEqual(['outer', 'inner', 'outer'])
    expect(c.querySelector('button')).toBe(button)
    expect(c.innerHTML).toBe('<section><button>inner</button></section>')
  })
})

describe('a stream', () => {
  const setup = () => {
    const gates = () => {
      const a = deferred<string>()
      const b = deferred<string>()
      return { a: a.promise, b: b.promise, open: { a: a.resolve, b: b.resolve } }
    }
    const server = gates()
    const client = gates()
    const clicks: string[] = []
    const Wait = ({ on, name }: { on: Promise<string>; name: string }) => <b onClick={() => clicks.push(name)}>{use(on)}</b>
    // The heading has a state of its own, which does not render the boundaries again: new props would
    // have the client render them instead (#135).
    const Title = () => {
      const [n, setN] = useState(0)
      return <h1 onClick={() => setN(n + 1)}>shell {n}</h1>
    }
    const App = ({ gates }: { gates: { a: Promise<string>; b: Promise<string> } }) => {
      return (
        <main>
          <Title />
          <Suspense fallback={<i>wait a</i>}>
            <Wait on={gates.a} name="a" />
            <div>
              <Suspense fallback={<i>wait b</i>}>
                <Wait on={gates.b} name="b" />
              </Suspense>
            </div>
          </Suspense>
          <footer>end</footer>
        </main>
      )
    }
    return { server, client, clicks, App }
  }

  it('renders what never arrived, in a document that is complete', async () => {
    const { server, client, clicks, App } = setup()
    const { html } = await shell(<App gates={server} />)
    // No Declarative Partial Updates here: the fallback is still there, and so is a template.
    const c = serve(html + '<template for="B:0"><!--$--><b>late</b><!--/$--></template>')
    const h1 = c.querySelector('h1')!
    expect(c.querySelector('i')!.textContent).toBe('wait a')
    await hydrateIn(c, <App gates={client} />)
    expect(c.querySelector('h1')).toBe(h1)
    expect(c.querySelector('template')).toBe(null)
    // The client waits for its own data, behind its own fallback.
    expect(c.innerHTML).toBe('<main><h1>shell 0</h1><i>wait a</i><footer>end</footer></main>')
    await act(() => {
      client.open.a('A')
      client.open.b('B')
    })
    expect(c.innerHTML).toBe('<main><h1>shell 0</h1><b>A</b><div><b>B</b></div><footer>end</footer></main>')
    await click(c.querySelector('main div b'))
    expect(clicks).toEqual(['b'])
  })

  it('waits for the content while the document is loading, and hydrates it when it is there', async () => {
    const { server, client, clicks, App } = setup()
    const { html, next } = await shell(<App gates={server} />)
    const c = serve(html)
    instructions(c)
    loading(true)
    const h1 = c.querySelector('h1')!
    const fallback = c.querySelector('i')!
    client.open.a('A')
    client.open.b('B')
    await hydrateIn(c, <App gates={client} />)
    // The shell works, and the fallback of the server is still the one on screen.
    await click(h1)
    expect(h1.textContent).toBe('shell 1')
    expect(c.querySelector('i')).toBe(fallback)

    const sent = templates(await next(() => server.open.a('A')))
    expect(sent.map((t) => t[0])).toEqual(['B:0'])
    await act(() => patch(c, ...(sent[0] as [string, string])))
    const a = c.querySelector('main > b')!
    const inner = c.querySelector('main div i')!
    expect(inner.textContent).toBe('wait b')
    await click(a)
    expect(clicks).toEqual(['a'])
    // The one inside is still waiting, in what has just arrived.
    expect(c.querySelector('main div i')).toBe(inner)

    await act(() => patch(c, 'B:1', '<!--$--><b>B</b><!--/$-->'))
    const b = c.querySelector('main div b')!
    await click(b)
    expect(clicks).toEqual(['a', 'b'])
    expect(c.querySelector('main > b')).toBe(a)
    expect(c.innerHTML).toBe('<main><h1>shell 1</h1><b>A</b><div><b>B</b></div><footer>end</footer></main>')
    await loaded()
    expect(c.querySelector('main div b')).toBe(b)
  })

  it('does not touch a boundary while the parser is putting its content in place', async () => {
    const { server, client, clicks, App } = setup()
    const { html } = await shell(<App gates={server} />)
    const c = serve(html)
    instructions(c)
    loading(true)
    client.open.a('A')
    client.open.b('B')
    const content = '<!--$--><b>A</b><div><!--$--><b>B</b><!--/$--></div><!--/$-->'
    // The template has started, and its content is half there: `<b>A</b>` but no `/$` yet.
    patch(c, 'B:0', '<!--$--><b>A</b>', 2)
    const a = c.querySelector('main > b')!
    await hydrateIn(c, <App gates={client} />)
    expect(c.querySelector('main > b')).toBe(a)
    await click(a)
    expect(clicks).toEqual([])
    // The rest of it, and the end of the template.
    await act(() => {
      const start = marker(c, 'B:0')
      const end = endOf(start)
      const t = document.createElement('template')
      t.innerHTML = content.slice('<!--$--><b>A</b>'.length)
      end.before(t.content)
      start.remove()
      end.remove()
    })
    expect(c.querySelector('main > b')).toBe(a)
    await click(a)
    await click(c.querySelector('main div b'))
    expect(clicks).toEqual(['a', 'b'])
    expect(c.innerHTML).toBe('<main><h1>shell 0</h1><b>A</b><div><b>B</b></div><footer>end</footer></main>')
  })

  it('renders what has not arrived when the document has loaded', async () => {
    const { server, client, App } = setup()
    const { html } = await shell(<App gates={server} />)
    const c = serve(html)
    instructions(c)
    loading(true)
    const fallback = c.querySelector('i')!
    await hydrateIn(c, <App gates={client} />)
    expect(c.querySelector('i')).toBe(fallback)
    // The response ends without the content (the server aborted, say).
    await loaded()
    expect(c.querySelector('i')).not.toBe(fallback)
    expect(c.innerHTML).toBe('<main><h1>shell 0</h1><i>wait a</i><footer>end</footer></main>')
    await act(() => {
      client.open.a('A')
      client.open.b('B')
    })
    expect(c.innerHTML).toBe('<main><h1>shell 0</h1><b>A</b><div><b>B</b></div><footer>end</footer></main>')
  })

  it('takes over the prelude of a prerender, and what resume sends after it', async () => {
    const { server, client, clicks, App } = setup()
    const ctrl = new AbortController()
    const done = prerender(<App gates={server} />, { signal: ctrl.signal, onError() {} })
    server.open.a('A')
    await new Promise((r) => setTimeout(r))
    ctrl.abort()
    const { prelude, postponed } = await done
    const decoder = new TextDecoder()
    let html = ''
    for await (const chunk of prelude as unknown as AsyncIterable<Uint8Array>) html += decoder.decode(chunk)
    expect(html).toBe('<main><h1>shell <!-- -->0</h1><!--$--><b>A</b><div><?start name="B:1"><i>wait b</i><?end></div><!--/$--><footer>end</footer></main>')
    const c = serve(html)
    instructions(c)
    loading(true)
    const h1 = c.querySelector('h1')!
    const a = c.querySelector('main > b')!
    client.open.a('A')
    client.open.b('B')
    await hydrateIn(c, <App gates={client} />)
    await click(h1)
    expect(h1.textContent).toBe('shell 1')

    // Later, in another request: the same page, with all of its data.
    server.open.b('B')
    const stream = await resume(<App gates={server} />, JSON.parse(JSON.stringify(postponed)))
    let rest = ''
    for await (const chunk of stream as unknown as AsyncIterable<Uint8Array>) rest += decoder.decode(chunk)
    const sent = templates(rest)
    expect(sent).toEqual([['B:1', '<!--$--><b>B</b><!--/$-->']])
    await act(() => patch(c, ...(sent[0] as [string, string])))
    await click(c.querySelector('main div b'))
    await click(a)
    expect(clicks).toEqual(['b', 'a'])
    expect(c.querySelector('main > b')).toBe(a)
    expect(c.innerHTML).toBe('<main><h1>shell 1</h1><b>A</b><div><b>B</b></div><footer>end</footer></main>')
  })

  it('takes over a boundary that resume finishes from what the prerender had of it', async () => {
    const { server, client, clicks, App } = setup()
    const ctrl = new AbortController()
    const done = prerender(<App gates={server} />, { signal: ctrl.signal, onError() {} })
    await new Promise((r) => setTimeout(r))
    ctrl.abort()
    const { prelude, postponed } = await done
    const decoder = new TextDecoder()
    let html = ''
    for await (const chunk of prelude as unknown as AsyncIterable<Uint8Array>) html += decoder.decode(chunk)
    expect(html).toBe('<main><h1>shell <!-- -->0</h1><?start name="B:0"><i>wait a</i><?end><footer>end</footer></main>')
    const c = serve(html)
    instructions(c)
    loading(true)
    const h1 = c.querySelector('h1')!
    client.open.a('A')
    client.open.b('B')
    await hydrateIn(c, <App gates={client} />)
    await click(h1)
    expect(h1.textContent).toBe('shell 1')

    // What the prerender rendered of the boundary comes back with resume, around the parts that
    // were not ready, so they are all that resume renders.
    server.open.a('A')
    server.open.b('B')
    const stream = await resume(<App gates={server} />, JSON.parse(JSON.stringify(postponed)))
    let rest = ''
    for await (const chunk of stream as unknown as AsyncIterable<Uint8Array>) rest += decoder.decode(chunk)
    const sent = templates(rest)
    expect(sent).toEqual([
      ['B:0', '<!--$--><b>A</b><div><?start name="B:1"><i>wait b</i><?end></div><!--/$-->'],
      ['B:1', '<!--$--><b>B</b><!--/$-->'],
    ])
    for (const t of sent) await act(() => patch(c, ...(t as [string, string])))
    await click(c.querySelector('main div b'))
    await click(c.querySelector('main > b'))
    expect(clicks).toEqual(['b', 'a'])
    expect(c.innerHTML).toBe('<main><h1>shell 1</h1><b>A</b><div><b>B</b></div><footer>end</footer></main>')
  })

  it('keeps the order when something is rendered in front of a boundary that waits', async () => {
    const { server, client } = setup()
    // Memoized, so that the boundaries get nothing new: new props would have the client render them instead (#135).
    const Part = memo(({ on, fallback }: { on: Promise<string>; fallback: string }) => (
      <Suspense fallback={<i>{fallback}</i>}>
        <Wait on={on} />
      </Suspense>
    ))
    const Shell = ({ gates, extra }: { gates: { a: Promise<string>; b: Promise<string> }; extra?: boolean }) => (
      <section>
        <Part on={gates.a} fallback="page…" />
        {extra && <nav>new</nav>}
        <Part on={gates.b} fallback="more…" />
      </section>
    )
    const Wait = ({ on }: { on: Promise<string> }) => <b>{use(on)}</b>
    const { html } = await shell(<Shell gates={server} />)
    const c = serve(html)
    instructions(c)
    loading(true)
    client.open.a('A')
    client.open.b('B')
    const { render } = await hydrateIn(c, <Shell gates={client} />)
    await render(<Shell gates={client} extra />)
    expect(c.textContent).toBe('page…newmore…')
    await act(() => patch(c, 'B:1', '<!--$--><b>B</b><!--/$-->'))
    await act(() => patch(c, 'B:0', '<!--$--><b>A</b><!--/$-->'))
    expect(c.innerHTML).toBe('<section><b>A</b><nav>new</nav><b>B</b></section>')
    await render(<Shell gates={client} />)
    expect(c.innerHTML).toBe('<section><b>A</b><b>B</b></section>')
  })
})

describe('useId', () => {
  const Id = ({ name }: { name: string }) => {
    const id = useId()
    const [seen, setSeen] = useState('')
    useEffect(() => setSeen(id), [id])
    return <span id={id} data-name={name} data-seen={seen} />
  }
  const ids = (c: ParentNode) => Object.fromEntries([...c.querySelectorAll<HTMLElement>('span[id]')].map((el) => [el.dataset.name, el.id]))
  const seen = (c: ParentNode) => Object.fromEntries([...c.querySelectorAll<HTMLElement>('span[id]')].map((el) => [el.dataset.name, el.dataset.seen]))

  it('is the same in a stream that renders out of order, and when the client hydrates in another', async () => {
    const slow = deferred<string>()
    const fast = deferred<string>()
    type Gates = { slow: Promise<string>; fast: Promise<string> }
    const Wait = ({ on, children }: { on: Promise<string>; children?: ReactNode }) => (
      <>
        {use(on)}
        {children}
      </>
    )
    const App = ({ gates }: { gates: Gates }) => (
      <div>
        <Id name="first" />
        <Suspense fallback={<Id name="fallback" />}>
          <Wait on={gates.slow}>
            <Id name="slow" />
            {[<Id key="k" name="in array" />]}
          </Wait>
          <Id name="beside" />
        </Suspense>
        <Suspense fallback="…">
          <Wait on={gates.fast}>
            <form>
              <Id name="fast" />
            </form>
          </Wait>
        </Suspense>
        <Id name="last" />
      </div>
    )
    const stream = await renderToReadableStream(<App gates={{ slow: slow.promise, fast: fast.promise }} />)
    fast.resolve('f')
    await new Promise((r) => setTimeout(r))
    slow.resolve('s')
    await stream.allReady
    const c = serve(await new Response(stream).text())
    const before = ids(c)
    expect(Object.keys(before)).toEqual(['first', 'slow', 'in array', 'beside', 'fast', 'last'])
    expect(new Set(Object.values(before)).size).toBe(6)
    // On the client, the second boundary is hydrated first.
    const late = deferred<string>()
    await hydrateIn(c, <App gates={{ slow: late.promise, fast: resolved('f') }} />)
    expect(seen(c).slow).toBe('')
    await act(() => late.resolve('s'))
    expect(ids(c)).toEqual(before)
    expect(seen(c)).toEqual(before)
    // And renderToString agrees.
    const again = serve(renderToString(<App gates={{ slow: resolved('s'), fast: resolved('f') }} />))
    expect(ids(again)).toEqual(before)
  })

  it('numbers what the client renders on its own', async () => {
    const never = new Promise<string>(() => {})
    const Late = ({ server }: { server?: boolean }) => (server ? use(never) : <Id name="late" />)
    const App = ({ server, more }: { server?: boolean; more?: boolean }) => (
      <div>
        <Id name="hydrated" />
        <Suspense fallback="…">
          <Late server={server} />
        </Suspense>
        {more && <Id name="more" />}
      </div>
    )
    const c = serve(renderToString(<App server />))
    const { render } = await hydrateIn(c, <App />)
    await render(<App more />)
    const all = ids(c)
    expect(all.hydrated).toMatch(/^_R_/)
    expect(all.late).toMatch(/^_r_/)
    expect(all.more).toMatch(/^_r_/)
    expect(all.late).not.toBe(all.more)
    expect(seen(c)).toEqual(all)
  })
})

/** A promise that `use` reads at once. */
const resolved = <T,>(value: T) => Object.assign(Promise.resolve(value), { status: 'fulfilled', value })

describe('a whole document', () => {
  it('is hydrated around what others have put in it', async () => {
    const Page = ({ n }: { n: number }) => (
      <html lang="en">
        <head>
          <title>Page</title>
          <meta name="n" content={'' + n} />
        </head>
        <body>
          <main onClick={() => clicks++}>content {n}</main>
        </body>
      </html>
    )
    let clicks = 0
    const html = '<!doctype html>' + renderToString(<Page n={1} />)
    const doc = new DOMParser().parseFromString(
      html.replace('<head>', '<head><script src="/injected.js"></script>').replace('</head>', '<style>.ext{}</style></head>').replace('</body>', '<div id="extension"></div></body>'),
      'text/html',
    )
    const main = doc.querySelector('main')!
    const { render } = await hydrateIn(doc, <Page n={1} />)
    expect(doc.doctype).not.toBe(null)
    expect(doc.querySelector('main')).toBe(main)
    expect(doc.querySelectorAll('title').length).toBe(1)
    expect(doc.querySelector('script[src="/injected.js"]')).not.toBe(null)
    expect(doc.querySelector('style')).not.toBe(null)
    expect(doc.querySelector('#extension')).not.toBe(null)
    main.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(clicks).toBe(1)
    await render(<Page n={2} />)
    expect(doc.querySelector('main')).toBe(main)
    expect(main.textContent).toBe('content 2')
    expect(doc.querySelector('meta')!.content).toBe('2')
    expect(doc.querySelector('#extension')).not.toBe(null)
  })
})

describe('in a development build', () => {
  let errors: string[] = []
  beforeEach(() => {
    errors = []
    vi.spyOn(console, 'error').mockImplementation((message: string) => void errors.push(message))
  })
  afterEach(() => void vi.restoreAllMocks())
  /** The lines of a warning that say what differs. */
  const diff = (message: string) => message.split('hydration-mismatch\n\n')[1].trimEnd().split('\n')

  it('warns about a text that it corrects, and does not throw', async () => {
    const { c } = await hydrate(<p>client 1</p>, <p>server 1</p>)
    expect(c.innerHTML).toBe('<p>client 1</p>')
    expect(errors.length).toBe(1)
    expect(errors[0]).toMatch(/^Hydration failed because the server rendered text didn't match the client\./)
    expect(diff(errors[0])).toEqual(['+ "client 1"', '- "server 1"'])
  })

  it('warns about the first element that differs, and renders it all again', async () => {
    const { c } = await hydrate(
      <div>
        <span>a</span>
      </div>,
      <div>
        <b>a</b>text
      </div>,
    )
    expect(c.innerHTML).toBe('<div><span>a</span></div>')
    // As in React, the first difference stops the hydration, and the client renders it all again.
    expect(errors.map((e) => [e.split('.')[0], ...diff(e)])).toEqual([["Hydration failed because the server rendered HTML didn't match the client", '+ <span>']])
  })

  it('warns about attributes that differ, which stay as they are', async () => {
    const { c } = await hydrate(
      <p className="b" title="q" style={{ color: 'blue' }} hidden data-n={1} onClick={() => {}}>
        t
      </p>,
      <p className="a" id="x" style={{ color: 'red' }} hidden data-n="1">
        t
      </p>,
    )
    expect(c.innerHTML).toBe('<p class="a" id="x" style="color:red" hidden="" data-n="1">t</p>')
    expect(errors.length).toBe(1)
    expect(errors[0]).toMatch(/^A tree hydrated but some attributes of the server rendered HTML didn't match the client properties\. This won't be patched up\./)
    expect(diff(errors[0])).toEqual([
      '  <p',
      '+   class="b"',
      '-   class="a"',
      '+   title="q"',
      '-   id="x"',
      '+   style="color: blue;"',
      '-   style="color: red;"',
      '  >',
    ])
  })

  it('does not warn about what is the same, however it is written', async () => {
    const page = (
      <form noValidate acceptCharset="utf-8" onSubmit={() => {}}>
        <label htmlFor="i" className="l" style={{ marginTop: 4, color: 'red' }}>
          name
        </label>
        <input id="i" defaultValue="v" maxLength={5} autoFocus readOnly tabIndex={0} aria-hidden={false} spellCheck={false} />
        <input type="checkbox" defaultChecked disabled />
        <select defaultValue="b" multiple={false}>
          <option value="a">a</option>
          <option value="b">b</option>
        </select>
        <textarea defaultValue="t" rows={3} />
        <svg viewBox="0 0 1 1" className="s">
          <circle strokeWidth={2} xlinkHref="#x" />
        </svg>
        <img src="/i.png" srcSet="/i.png 1x" width={10} draggable alt="" />
        <table>
          <tbody>
            <tr>
              <td colSpan={2} />
            </tr>
          </tbody>
        </table>
        <button type="submit" formNoValidate dangerouslySetInnerHTML={{ __html: '<b>x</b>' }} />
      </form>
    )
    const { c } = await hydrate(page)
    expect(c.querySelector('button')!.innerHTML).toBe('<b>x</b>')
    expect(errors).toEqual([])
  })

  it('does not warn about the action that the server writes for one that is a function', async () => {
    const page = (
      <form action={async () => {}} className="f">
        <button formAction={async () => {}} />
      </form>
    )
    const { c } = await hydrate(page)
    expect(c.querySelector('form')!.getAttribute('action')).toMatch(/^javascript:throw/)
    expect(errors).toEqual([])
  })

  it('leaves the text and the attributes of an element with suppressHydrationWarning, without a warning', async () => {
    const { c, render } = await hydrate(
      <p className="b" suppressHydrationWarning>
        client
      </p>,
      <p className="a" suppressHydrationWarning>
        server
      </p>,
    )
    expect(c.innerHTML).toBe('<p class="a">server</p>')
    expect(errors).toEqual([])
    await render(
      <p className="c" suppressHydrationWarning>
        next
      </p>,
    )
    expect(c.innerHTML).toBe('<p class="c">next</p>')
  })

  it('does not write suppressHydrationWarning as an attribute', async () => {
    const { c } = await mount(<p suppressHydrationWarning suppressContentEditableWarning />)
    expect(c.innerHTML).toBe('<p></p>')
  })
})
