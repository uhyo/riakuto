// hydrateRoot: the client takes over the markup that the server rendered, instead of building it again.
import {
  Component,
  Suspense,
  createContext,
  lazy,
  use,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { hydrateRoot, type Root } from 'react-dom/client'
import { renderToReadableStream, renderToString } from 'react-dom/server'
import { format } from './format'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, click, deferred, quiet, type as typeInto } from './util'

const mounted: { root: Root; c: HTMLElement }[] = []
afterEach(async () => {
  for (const { root, c } of mounted.splice(0)) {
    await act(async () => root.unmount())
    c.remove()
  }
})

/** A container that holds `html`, as if a browser had parsed the response of the server. */
function serve(html: string) {
  const c = document.createElement('div')
  document.body.append(c)
  c.innerHTML = html
  return c
}

/** Hydrates `c`, and remembers the root for the cleanup. */
async function hydrateIn(c: HTMLElement, client: ReactNode, options?: Parameters<typeof hydrateRoot>[2]) {
  let root!: Root
  await act(async () => {
    root = hydrateRoot(c, client, options)
  })
  mounted.push({ root, c })
  return { c, root, render: (el: ReactNode) => act(async () => root.render(el)) }
}

/** Renders `server` to markup, puts that in a container, and hydrates it with `client`. */
const hydrate = (client: ReactNode, server: ReactNode = client) => hydrateIn(serve(renderToString(server)), client)

/** Every element of `c`, to check later that it is still the one in the document. */
const elements = (c: Element) => [...c.querySelectorAll('*')]
const kept = (c: Element, before: Element[]) => before.every((el, i) => el.isConnected && el === elements(c)[i])

describe('hydrateRoot', () => {
  it('keeps the nodes of the server and makes them work', async () => {
    const log: string[] = []
    function Counter() {
      const [n, setN] = useState(0)
      const ref = useRef<HTMLButtonElement>(null)
      useLayoutEffect(() => void log.push('layout ' + ref.current!.tagName))
      useEffect(() => void log.push('effect'), [])
      return (
        <button ref={ref} className="b" onClick={() => setN(n + 1)}>
          clicked {n} times
        </button>
      )
    }
    const App = () => (
      <main id="m">
        <h1>Title</h1>
        <Counter />
        <p>
          a<b>b</b>c
        </p>
      </main>
    )
    const c = serve(renderToString(<App />))
    const before = elements(c)
    const button = c.querySelector('button')!
    expect(button.textContent).toBe('clicked 0 times')
    await hydrateIn(c, <App />)
    expect(kept(c, before)).toBe(true)
    expect(log).toEqual(['layout BUTTON', 'effect'])
    await click(button)
    expect(button.textContent).toBe('clicked 1 times')
    expect(c.querySelector('button')).toBe(button)
    expect(c.querySelector('p')!.textContent).toBe('abc')
  })

  it('finds its way through components, fragments, arrays and adjacent texts', async () => {
    const Pass = ({ children }: { children?: ReactNode }) => children
    const Ctx = createContext('none')
    const Read = () => <i>{useContext(Ctx)}</i>
    const App = ({ n }: { n: number }) => (
      <div>
        a{n}
        <Pass>
          b<span>{n}</span>
          {[<em key="x">x</em>, 'y', null, <Pass key="z">z{n}</Pass>]}
        </Pass>
        <>
          {false}
          <Ctx value="ctx">
            <Read />
          </Ctx>
        </>
        tail
      </div>
    )
    const c = serve(renderToString(<App n={1} />))
    const before = elements(c)
    const { render } = await hydrateIn(c, <App n={1} />)
    expect(kept(c, before)).toBe(true)
    expect(c.textContent).toBe('a1b1xyz1ctxtail')
    await render(<App n={2} />)
    expect(kept(c, before)).toBe(true)
    expect(c.textContent).toBe('a2b2xyz2ctxtail')
  })

  it('renders updates and unmounts', async () => {
    const { c, root, render } = await hydrate(<p>one</p>)
    const p = c.querySelector('p')
    await render(<p>two</p>)
    expect(c.querySelector('p')).toBe(p)
    expect(c.innerHTML).toBe('<p>two</p>')
    await render(<div>three</div>)
    expect(c.innerHTML).toBe('<div>three</div>')
    await act(async () => root.unmount())
    expect(c.innerHTML).toBe('')
  })

  it('hydrates class components', async () => {
    class Toggle extends Component<{ label: string }, { on: boolean }> {
      state = { on: false }
      render() {
        return <button onClick={() => this.setState({ on: !this.state.on })}>{this.props.label + (this.state.on ? ' on' : ' off')}</button>
      }
    }
    const { c } = await hydrate(<Toggle label="light" />)
    const button = c.querySelector('button')!
    await click(button)
    expect(button.isConnected).toBe(true)
    expect(button.textContent).toBe('light on')
  })

  it('leaves what a form control holds, and makes a form with an action work', async () => {
    const sent: string[] = []
    function Form() {
      const [text, setText] = useState('server')
      return (
        <form action={(data) => void sent.push(String(data.get('free')))}>
          <input name="held" value={text} onChange={(e) => setText(e.target.value)} />
          <input name="free" defaultValue="initial" />
          <output>{text}</output>
          <button>send</button>
        </form>
      )
    }
    const c = serve(renderToString(<Form />))
    const [held, free] = c.querySelectorAll('input')
    // Typed before the client code was there.
    free.value = 'typed early'
    await hydrateIn(c, <Form />)
    expect(free.value).toBe('typed early')
    await typeInto(held, 'client')
    expect(held.value).toBe('client')
    expect(c.querySelector('output')!.textContent).toBe('client')
    await act(async () => c.querySelector('button')!.click())
    expect(sent).toEqual(['typed early'])
  })

  it('gives what is in a form the ids that the server gave it', async () => {
    const seen: string[] = []
    function Field({ client }: { client?: boolean }) {
      const id = useId()
      if (client) seen.push(id)
      return <input id={id} />
    }
    const App = ({ client }: { client?: boolean }) => (
      <main>
        <form action={() => {}}>
          <Field client={client} />
          <p>
            <Field client={client} />
          </p>
        </form>
        <Field client={client} />
      </main>
    )
    const c = serve(renderToString(<App />))
    const ids = [...c.querySelectorAll('input')].map((i) => i.id)
    expect(new Set(ids).size).toBe(3)
    await hydrateIn(c, <App client />)
    expect([...new Set(seen)]).toEqual(ids)
  })
})

describe('markup that is not what the client renders', () => {
  it('ends up as what the client renders', async () => {
    const restore = quiet()
    try {
      const App = ({ client }: { client: boolean }) => (
        <section>
          <h2>{client ? 'client' : 'server'}</h2>
          {client ? <p>only here</p> : <ul><li>only there</li></ul>}
          <footer onClick={() => {}}>end</footer>
          {client && <small>extra</small>}
        </section>
      )
      const { c } = await hydrate(<App client />, <App client={false} />)
      expect(c.innerHTML).toBe('<section><h2>client</h2><p>only here</p><footer>end</footer><small>extra</small></section>')
    } finally {
      restore()
    }
  })

  describe('in its attributes', () => {
    let errors: string[] = []
    beforeEach(() => {
      errors = []
      vi.spyOn(console, 'error').mockImplementation((...args: any[]) => void errors.push(format(...args)))
    })
    afterEach(() => void vi.restoreAllMocks())

    it('keeps the attributes of the server, and warns about those that differ', async () => {
      const { c, render } = await hydrate(
        <p className="b" title="q" onClick={() => {}}>
          t
        </p>,
        <p className="a" id="x">
          t
        </p>,
      )
      expect(c.innerHTML).toBe('<p class="a" id="x">t</p>')
      expect(errors.length).toBe(1)
      expect(errors[0]).toMatch(/^A tree hydrated but some attributes of the server rendered HTML didn't match the client properties\. This won't be patched up\./)
      expect(errors[0]).toContain('https://react.dev/link/hydration-mismatch')
      for (const line of ['+ className="b"', '- className="a"', '+ title="q"', '- id="x"'])
        expect(errors[0].replace(/class=/g, 'className=').replace(/ +/g, ' ')).toContain(line)
      // From then on, the element is updated as always.
      await render(<p className="c">t</p>)
      expect(c.innerHTML).toBe('<p class="c" id="x">t</p>')
    })

    it('does not warn about attributes that are the same', async () => {
      const page = (
        <form noValidate onSubmit={() => {}}>
          <label htmlFor="i" className="l" style={{ marginTop: 4, color: 'red' }}>
            name
          </label>
          <input id="i" defaultValue="v" maxLength={5} readOnly tabIndex={0} aria-hidden={false} spellCheck={false} />
          <input type="checkbox" defaultChecked disabled />
          <textarea defaultValue="t" rows={3} />
          <svg viewBox="0 0 1 1" className="s">
            <circle strokeWidth={2} />
          </svg>
          <img src="/i.png" width={10} draggable alt="" />
        </form>
      )
      await hydrate(page)
      expect(errors).toEqual([])
    })

    it('keeps the text and the attributes of an element with suppressHydrationWarning, without a warning', async () => {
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
  })

  it('ends up as what the client renders when the container is empty', async () => {
    const restore = quiet()
    try {
      const { c } = await hydrateIn(serve(''), <p onClick={() => {}}>all new</p>)
      expect(c.innerHTML).toBe('<p>all new</p>')
    } finally {
      restore()
    }
  })
})

describe('useId', () => {
  const Field = ({ label }: { label: string }) => {
    const id = useId()
    const hint = useId()
    return (
      <>
        <label htmlFor={id}>{label}</label>
        <input id={id} aria-describedby={hint} data-seen={id + ' ' + hint} />
        <span id={hint}>hint</span>
      </>
    )
  }
  /** Checks that every id in the markup is the one that the hydrated component has. */
  const consistent = (c: Element) => {
    const inputs = [...c.querySelectorAll('input')]
    for (const input of inputs) {
      expect(input.id).not.toBe('')
      expect(input.dataset.seen).toBe(input.id + ' ' + input.getAttribute('aria-describedby'))
      expect(c.querySelector(`[for="${input.id}"]`)).not.toBe(null)
    }
    const ids = [...c.querySelectorAll('[id]')].map((el) => el.id)
    expect(new Set(ids).size).toBe(ids.length)
    return ids
  }

  it('gives the client the ids that the server wrote', async () => {
    const seen: string[] = []
    const Seen = () => {
      const id = useId()
      useEffect(() => void seen.push(id), [id])
      return <i id={id} />
    }
    const App = () => (
      <div>
        <Field label="one" />
        <section>
          {[<Field key="a" label="two" />, <Field key="b" label="three" />]}
          <Seen />
        </section>
        <Suspense fallback="…">
          <Field label="four" />
        </Suspense>
        <form>
          <Field label="five" />
        </form>
      </div>
    )
    const html = renderToString(<App />)
    const c = serve(html)
    const before = consistent(c)
    expect(before.length).toBe(11)
    await hydrateIn(c, <App />)
    // What the component got is what is in the markup.
    expect(seen).toEqual([c.querySelector('i')!.id])
    expect(consistent(c)).toEqual(before)
    expect(renderToString(<App />)).toBe(html)
  })

  it('keeps them apart from the ids of what is rendered later', async () => {
    const App = ({ n }: { n: number }) => (
      <div>
        {Array.from({ length: n }, (_, i) => (
          <Field key={n - i} label={'f' + i} />
        ))}
      </div>
    )
    const { c, render } = await hydrate(<App n={2} />)
    await render(<App n={4} />)
    expect(consistent(c).length).toBe(8)
  })

  it('starts them with identifierPrefix', async () => {
    const html = [renderToString(<Field label="a" />, { identifierPrefix: 'one-' }), renderToString(<Field label="a" />, { identifierPrefix: 'two-' })]
    const a = serve(html[0])
    const b = serve(html[1])
    expect(a.querySelector('input')!.id).toContain('one-')
    expect(a.querySelector('input')!.id).not.toBe(b.querySelector('input')!.id)
    const before = [a.innerHTML, b.innerHTML]
    await hydrateIn(a, <Field label="a" />, { identifierPrefix: 'one-' })
    await hydrateIn(b, <Field label="a" />, { identifierPrefix: 'two-' })
    consistent(a)
    consistent(b)
    expect([a.innerHTML, b.innerHTML]).toEqual(before)
  })
})

describe('useSyncExternalStore', () => {
  it('renders the server snapshot on the server, and first when hydrating', async () => {
    let value = 'client'
    const listeners = new Set<() => void>()
    const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l))
    const renders: string[] = []
    function Show() {
      const v = useSyncExternalStore(subscribe, () => value, () => 'server')
      renders.push(v)
      return <p>{v}</p>
    }
    const html = renderToString(<Show />)
    expect(html).toBe('<p>server</p>')
    renders.length = 0
    const c = serve(html)
    const p = c.querySelector('p')
    await hydrateIn(c, <Show />)
    expect(renders[0]).toBe('server')
    expect(renders.at(-1)).toBe('client')
    expect(c.querySelector('p')).toBe(p)
    expect(p!.textContent).toBe('client')
    await act(async () => {
      value = 'changed'
      listeners.forEach((l) => l())
    })
    expect(p!.textContent).toBe('changed')
  })
})

describe('useSyncExternalStore without a server snapshot', () => {
  const Show = () => <p>{useSyncExternalStore(() => () => {}, () => 'client')}</p>

  it('fails the render of the server', () => {
    expect(() => renderToString(<Show />)).toThrow('Missing getServerSnapshot')
  })

  it('is left to the client by a boundary', async () => {
    const App = () => (
      <Suspense fallback={<i>wait</i>}>
        <Show />
      </Suspense>
    )
    const restore = quiet()
    const html = renderToString(<App />)
    expect(html.replace(/<template[^>]*>/, '<template>')).toBe('<!--$!--><template></template><i>wait</i><!--/$-->')
    const c = serve(html)
    await hydrateIn(c, <App />)
    restore()
    expect(c.textContent).toBe('client')
  })
})

describe('Suspense', () => {
  it('hydrates the content of a boundary', async () => {
    const App = () => {
      const [n, setN] = useState(0)
      return (
        <div>
          <Suspense fallback={<i>wait</i>}>
            <button onClick={() => setN(n + 1)}>{n}</button>
          </Suspense>
          <p>after</p>
        </div>
      )
    }
    const c = serve(renderToString(<App />))
    const before = elements(c)
    await hydrateIn(c, <App />)
    expect(kept(c, before)).toBe(true)
    await click(c.querySelector('button'))
    expect(c.querySelector('button')!.textContent).toBe('1')
    expect(kept(c, before)).toBe(true)
  })

  it('renders the content that the server gave up on', async () => {
    const never = new Promise<never>(() => {})
    const Content = ({ server }: { server?: boolean }): ReactNode => (server ? use(never) : <b onClick={() => {}}>content</b>)
    const App = ({ server }: { server?: boolean }) => (
      <div>
        <p>before</p>
        <Suspense fallback={<i>wait</i>}>
          <Content server={server} />
        </Suspense>
        <p>after</p>
      </div>
    )
    const restore = quiet()
    try {
      const c = serve(renderToString(<App server />))
      expect(c.querySelector('i')!.textContent).toBe('wait')
      const ps = [...c.querySelectorAll('p')]
      await hydrateIn(c, <App />)
      expect(c.textContent).toBe('beforecontentafter')
      expect(c.querySelector('i')).toBe(null)
      expect([...c.querySelectorAll('p')]).toEqual(ps)
      expect(c.querySelector('p + b + p')).not.toBe(null)
    } finally {
      restore()
    }
  })

  it('keeps the markup of the server while the content suspends on the client', async () => {
    const gate = deferred<{ default: (props: { n: number }) => ReactNode }>()
    const clicks: number[] = []
    const Heavy = ({ n }: { n: number }) => <button onClick={() => clicks.push(n)}>heavy {n}</button>
    const Lazy = lazy(() => gate.promise)
    const Around = () => {
      const [n, setN] = useState(0)
      return <p onClick={() => setN(n + 1)}>{n}</p>
    }
    const App = ({ server, n }: { server?: boolean; n: number }) => (
      <div>
        <Around />
        <Suspense fallback={<i>wait</i>}>{server ? <Heavy n={n} /> : <Lazy n={n} />}</Suspense>
        <footer>end</footer>
      </div>
    )
    const c = serve(renderToString(<App server n={1} />))
    const button = c.querySelector('button')!
    const { render } = await hydrateIn(c, <App n={1} />)
    // The code of the content is not there yet: no fallback, the markup stays.
    expect(c.querySelector('i')).toBe(null)
    expect(c.querySelector('button')).toBe(button)
    button.click()
    expect(clicks).toEqual([])
    // What is around it works in the meantime.
    await click(c.querySelector('p'))
    expect(c.querySelector('button')).toBe(button)
    expect(c.textContent).toBe('1heavy 1end')
    await act(async () => gate.resolve({ default: Heavy }))
    expect(c.querySelector('button')).toBe(button)
    await click(button)
    expect(clicks).toEqual([1])
    await render(<App n={2} />)
    expect(c.querySelector('button')).toBe(button)
    expect(c.textContent).toBe('1heavy 2end')
  })

  it('removes a boundary that goes away before it was hydrated', async () => {
    const never = new Promise<never>(() => {})
    const Content = ({ server }: { server?: boolean }): ReactNode => (server ? <b>content</b> : use(never))
    const App = ({ server, show }: { server?: boolean; show: boolean }) => (
      <div>
        <p>before</p>
        {show && (
          <Suspense fallback={<i>wait</i>}>
            <Content server={server} />
          </Suspense>
        )}
        <p>after</p>
      </div>
    )
    const c = serve(renderToString(<App server show />))
    const { render } = await hydrateIn(c, <App show />)
    expect(c.textContent).toBe('beforecontentafter')
    await render(<App show={false} />)
    expect(c.textContent).toBe('beforeafter')
    expect(c.querySelector('b')).toBe(null)
  })

  it('hydrates what a stream sent when everything was ready', async () => {
    const data = Promise.resolve('data')
    const Content = () => <b>{use(data)}</b>
    const App = () => {
      const [n, setN] = useState(0)
      return (
        <div onClick={() => setN(n + 1)}>
          <Suspense fallback="wait">
            <Content />
          </Suspense>
          {n}
        </div>
      )
    }
    const stream = await renderToReadableStream(<App />)
    await stream.allReady
    const c = serve(await new Response(stream).text())
    const b = c.querySelector('b')
    expect(b!.textContent).toBe('data')
    await hydrateIn(c, <App />)
    await click(c.querySelector('div'))
    expect(c.querySelector('b')).toBe(b)
    expect(c.textContent).toBe('data1')
  })
})
