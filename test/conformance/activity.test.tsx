// <Activity>: content that is hidden keeps its state, loses its effects, and is rendered last.
import {
  Activity,
  Component,
  StrictMode,
  Suspense,
  createContext,
  startTransition,
  use,
  useContext,
  useEffect,
  useId,
  useInsertionEffect,
  useLayoutEffect,
  useState,
  type ReactNode,
} from 'react'
import { hydrateRoot } from 'react-dom/client'
import { renderToReadableStream, renderToStaticMarkup, renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { act, click, deferred, mount, quiet } from './util'

type Mode = 'hidden' | 'visible'

/** Logs each of its effects and cleanups. */
function Effects({ name, log }: { name: string; log: string[] }) {
  useInsertionEffect(() => {
    log.push(`insertion ${name}`)
    return () => void log.push(`insertion cleanup ${name}`)
  }, [])
  useLayoutEffect(() => {
    log.push(`layout ${name}`)
    return () => void log.push(`layout cleanup ${name}`)
  }, [])
  useEffect(() => {
    log.push(`passive ${name}`)
    return () => void log.push(`passive cleanup ${name}`)
  }, [])
  return <i>{name}</i>
}

function Counter({ id = 'count' }: { id?: string }) {
  const [n, setN] = useState(0)
  return (
    <button id={id} onClick={() => setN(n + 1)}>
      {n}
    </button>
  )
}

const display = (c: Element, selector: string) => c.querySelector<HTMLElement>(selector)!.style.display

describe('Activity', () => {
  it('renders its children when it is visible, which is the default', async () => {
    const { c } = await mount(
      <div>
        <Activity>
          <i>a</i>
        </Activity>
        <Activity mode="visible">
          <b>b</b>text
        </Activity>
      </div>,
    )
    expect(c.innerHTML).toBe('<div><i>a</i><b>b</b>text</div>')
  })

  it('hides elements and text, and keeps the state', async () => {
    const App = ({ mode }: { mode: Mode }) => (
      <div>
        <Activity mode={mode}>
          <Counter />
          text
          <>
            <p style={{ display: 'flex' }}>p</p>
          </>
        </Activity>
        <u>after</u>
      </div>
    )
    const { c, render } = await mount(<App mode="visible" />)
    await click(c.querySelector('#count'))
    expect(c.textContent).toBe('1textpafter')
    await render(<App mode="hidden" />)
    expect(c.textContent).toBe('1pafter')
    expect(display(c, '#count')).toBe('none')
    expect(display(c, 'p')).toBe('none')
    expect(c.querySelector('p')!.style.getPropertyPriority('display')).toBe('important')
    expect(display(c, 'u')).toBe('')
    await render(<App mode="visible" />)
    expect(c.textContent).toBe('1textpafter')
    expect(display(c, '#count')).toBe('')
    expect(display(c, 'p')).toBe('flex')
  })

  it('cleans up every effect when it hides, and runs them again when it shows', async () => {
    const log: string[] = []
    const App = ({ mode }: { mode: Mode }) => (
      <Activity mode={mode}>
        <Effects name="a" log={log} />
        <div>
          <Effects name="b" log={log} />
        </div>
      </Activity>
    )
    const { render } = await mount(<App mode="visible" />)
    expect(log).toEqual(['insertion a', 'insertion b', 'layout a', 'layout b', 'passive a', 'passive b'])
    log.length = 0
    await render(<App mode="hidden" />)
    expect(log).toEqual(['layout cleanup a', 'layout cleanup b', 'passive cleanup a', 'passive cleanup b'])
    log.length = 0
    await render(<App mode="visible" />)
    expect(log).toEqual(['layout a', 'layout b', 'passive a', 'passive b'])
    log.length = 0
    await render(null)
    expect(log).toEqual(['insertion cleanup a', 'layout cleanup a', 'insertion cleanup b', 'layout cleanup b', 'passive cleanup a', 'passive cleanup b'])
  })

  it('detaches refs when it hides and attaches them when it shows', async () => {
    const log: string[] = []
    const object = { current: null as HTMLElement | null }
    const App = ({ mode }: { mode: Mode }) => (
      <Activity mode={mode}>
        <i ref={object} />
        <u
          ref={(node) => {
            log.push(`set ${!!node}`)
            return () => void log.push('cleanup')
          }}
        />
      </Activity>
    )
    const { c, render } = await mount(<App mode="hidden" />)
    expect(object.current).toBe(null)
    expect(log).toEqual([])
    await render(<App mode="visible" />)
    expect(object.current).toBe(c.querySelector('i'))
    expect(log).toEqual(['set true'])
    await render(<App mode="hidden" />)
    expect(object.current).toBe(null)
    expect(log).toEqual(['set true', 'cleanup'])
  })

  it('renders content that is mounted hidden, without its effects', async () => {
    const log: string[] = []
    const App = ({ mode }: { mode: Mode }) => (
      <div>
        <Activity mode={mode}>
          <Effects name="a" log={log} />
          text
        </Activity>
      </div>
    )
    const { c, render } = await mount(<App mode="hidden" />)
    expect(c.innerHTML).toBe('<div><i style="display: none !important;">a</i></div>')
    expect(log).toEqual(['insertion a'])
    log.length = 0
    await render(<App mode="visible" />)
    expect(c.innerHTML).toBe('<div><i style="">a</i>text</div>')
    expect(log).toEqual(['layout a', 'passive a'])
    log.length = 0
    await render(<App mode="hidden" />)
    await render(null)
    expect(log).toEqual(['layout cleanup a', 'passive cleanup a', 'insertion cleanup a'])
  })

  it('renders hidden content after everything else', async () => {
    const log: string[] = []
    function Visible() {
      useLayoutEffect(() => void log.push(`layout: ${document.querySelector('#late') ? 'there' : 'not there'}`), [])
      useEffect(() => void log.push(`passive: ${document.querySelector('#late') ? 'there' : 'not there'}`), [])
      log.push('render visible')
      return null
    }
    function Hidden() {
      log.push('render hidden')
      return <i id="late" />
    }
    await mount(
      <>
        <Activity mode="hidden">
          <Hidden />
        </Activity>
        <Visible />
      </>,
    )
    expect(log).toEqual(['render visible', 'layout: not there', 'passive: not there', 'render hidden'])
    expect(document.querySelector('#late')).not.toBe(null)
  })

  it('renders updates in hidden content, which stays hidden and without effects', async () => {
    const log: string[] = []
    let set!: (n: number) => void
    function Child({ label }: { label: string }) {
      const [n, setN] = useState(0)
      set = setN
      useLayoutEffect(() => {
        log.push(`layout ${n}`)
        return () => void log.push(`layout cleanup ${n}`)
      }, [n])
      useEffect(() => {
        log.push(`passive ${n}`)
        return () => void log.push(`passive cleanup ${n}`)
      }, [n])
      return (
        <>
          <p style={{ color: n ? 'red' : 'blue' }}>
            {label}
            {n}
          </p>
          {n > 0 && <b>new</b>}
          {n > 0 && 'text'}
        </>
      )
    }
    const App = ({ mode, label }: { mode: Mode; label: string }) => (
      <div>
        <Activity mode={mode}>
          <Child label={label} />
        </Activity>
      </div>
    )
    const { c, render } = await mount(<App mode="hidden" label="a" />)
    await act(async () => set(1))
    expect(c.querySelector('p')!.textContent).toBe('a1')
    expect(c.querySelector('p')!.style.color).toBe('red')
    expect(display(c, 'p')).toBe('none')
    expect(display(c, 'b')).toBe('none')
    expect(c.textContent).toBe('a1new')
    await render(<App mode="hidden" label="b" />)
    expect(c.textContent).toBe('b1new')
    expect(display(c, 'p')).toBe('none')
    expect(log).toEqual([])
    await render(<App mode="visible" label="b" />)
    expect(c.textContent).toBe('b1newtext')
    expect(display(c, 'p')).toBe('')
    expect(display(c, 'b')).toBe('')
    expect(log).toEqual(['layout 1', 'passive 1'])
    log.length = 0
    await act(async () => set(2))
    expect(log).toEqual(['layout cleanup 1', 'layout 2', 'passive cleanup 1', 'passive 2'])
    log.length = 0
    await render(<App mode="hidden" label="b" />)
    await act(async () => set(3))
    expect(log).toEqual(['layout cleanup 2', 'passive cleanup 2'])
    expect(c.textContent).toBe('b3new')
    log.length = 0
    await render(<App mode="visible" label="b" />)
    expect(log).toEqual(['layout 3', 'passive 3'])
  })

  it('shows new children together with showing', async () => {
    const App = ({ mode, text }: { mode: Mode; text: string }) => (
      <Activity mode={mode}>
        <p>{text}</p>
      </Activity>
    )
    const { c, render } = await mount(<App mode="hidden" text="a" />)
    await render(<App mode="visible" text="b" />)
    expect(c.innerHTML).toBe('<p style="">b</p>')
    await render(<App mode="hidden" text="c" />)
    expect(c.innerHTML).toBe('<p style="display: none !important;">c</p>')
  })

  it('keeps visible content hidden inside of hidden content', async () => {
    const log: string[] = []
    const App = ({ outer, inner }: { outer: Mode; inner: Mode }) => (
      <Activity mode={outer}>
        <Activity mode={inner}>
          <Effects name="in" log={log} />
        </Activity>
        <Effects name="out" log={log} />
      </Activity>
    )
    const shown = (c: Element) => [...c.querySelectorAll('i')].map((i) => `${i.textContent}:${i.style.display || 'shown'}`)
    const { c, render } = await mount(<App outer="hidden" inner="hidden" />)
    expect(shown(c)).toEqual(['in:none', 'out:none'])
    log.length = 0
    await render(<App outer="hidden" inner="visible" />)
    expect(shown(c)).toEqual(['in:none', 'out:none'])
    expect(log).toEqual([])
    await render(<App outer="visible" inner="visible" />)
    expect(shown(c)).toEqual(['in:shown', 'out:shown'])
    expect(log).toEqual(['layout in', 'layout out', 'passive in', 'passive out'])
    log.length = 0
    await render(<App outer="visible" inner="hidden" />)
    expect(shown(c)).toEqual(['in:none', 'out:shown'])
    expect(log).toEqual(['layout cleanup in', 'passive cleanup in'])
    log.length = 0
    await render(<App outer="hidden" inner="hidden" />)
    expect(log).toEqual(['layout cleanup out', 'passive cleanup out'])
    log.length = 0
    await render(<App outer="visible" inner="hidden" />)
    expect(shown(c)).toEqual(['in:none', 'out:shown'])
    expect(log).toEqual(['layout out', 'passive out'])
  })

  it('does not show the fallback of a boundary around it when hidden content suspends', async () => {
    const d = deferred<string>()
    const Read = () => <p>{use(d.promise)}</p>
    const App = ({ mode }: { mode: Mode }) => (
      <Suspense fallback={<b>loading</b>}>
        <u>shown</u>
        <Activity mode={mode}>
          <Read />
        </Activity>
      </Suspense>
    )
    const { c, render } = await mount(<App mode="hidden" />)
    expect(c.innerHTML).toBe('<u>shown</u>')
    await act(async () => d.resolve('data'))
    expect(c.innerHTML).toBe('<u>shown</u><p style="display: none !important;">data</p>')
    await render(<App mode="visible" />)
    expect(c.innerHTML).toBe('<u>shown</u><p style="">data</p>')
  })

  it('has a Suspense boundary in hidden content', async () => {
    const log: string[] = []
    const d = deferred<string>()
    const Read = () => <p>{use(d.promise)}</p>
    const App = ({ mode }: { mode: Mode }) => (
      <Activity mode={mode}>
        <Suspense fallback={<b>loading</b>}>
          <Read />
          <Effects name="a" log={log} />
        </Suspense>
      </Activity>
    )
    const { c, render } = await mount(<App mode="hidden" />)
    expect(c.innerHTML).toBe('<b style="display: none !important;">loading</b>')
    await render(<App mode="visible" />)
    expect(c.innerHTML).toBe('<b style="">loading</b>')
    await render(<App mode="hidden" />)
    await act(async () => d.resolve('data'))
    expect(c.textContent).toBe('dataa')
    expect([...c.children].map((e) => (e as HTMLElement).style.display)).toEqual(['none', 'none'])
    expect(log).toEqual(['insertion a'])
    await render(<App mode="visible" />)
    expect([...c.children].map((e) => (e as HTMLElement).style.display)).toEqual(['', ''])
    expect(log).toEqual(['insertion a', 'layout a', 'passive a'])
  })

  it('keeps an error in hidden content to itself until it is shown', async () => {
    const restore = quiet()
    class Catch extends Component<{ children: ReactNode }, { error: Error | null }> {
      state = { error: null as Error | null }
      static getDerivedStateFromError(error: Error) {
        return { error }
      }
      render() {
        return this.state.error ? <b>{this.state.error.message}</b> : this.props.children
      }
    }
    const Throw = (): ReactNode => {
      throw Error('boom')
    }
    const App = ({ mode }: { mode: Mode }) => (
      <Catch>
        <u>shown</u>
        <Activity mode={mode}>
          <Throw />
        </Activity>
      </Catch>
    )
    const { c, render } = await mount(<App mode="hidden" />)
    expect(c.innerHTML).toBe('<u>shown</u>')
    await render(<App mode="visible" />)
    restore()
    expect(c.innerHTML).toBe('<b>boom</b>')
  })

  it('keeps what it has when an update in hidden content throws', async () => {
    const restore = quiet()
    let set!: (n: number) => void
    function Child() {
      const [n, setN] = useState(0)
      set = setN
      if (n === 1) throw Error('boom')
      return <p>{n}</p>
    }
    const App = ({ mode }: { mode: Mode }) => (
      <div>
        <Activity mode={mode}>
          <Child />
        </Activity>
      </div>
    )
    const { c } = await mount(<App mode="hidden" />)
    await act(async () => set(1))
    expect(c.innerHTML).toBe('<div><p style="display: none !important;">0</p></div>')
    await act(async () => set(2))
    restore()
    expect(c.innerHTML).toBe('<div><p style="display: none !important;">2</p></div>')
  })

  it('renders a new context value in hidden content', async () => {
    const Ctx = createContext('a')
    const Read = () => <p>{useContext(Ctx)}</p>
    const hidden = (
      <Activity mode="hidden">
        <Read />
      </Activity>
    )
    const App = ({ value }: { value: string }) => <Ctx value={value}>{hidden}</Ctx>
    const { c, render } = await mount(<App value="a" />)
    await render(<App value="b" />)
    expect(c.innerHTML).toBe('<p style="display: none !important;">b</p>')
  })

  it('hides and shows in a transition', async () => {
    const log: string[] = []
    let set!: (mode: Mode) => void
    function App() {
      const [mode, setMode] = useState<Mode>('visible')
      set = setMode
      return (
        <Activity mode={mode}>
          <Effects name="a" log={log} />
        </Activity>
      )
    }
    const { c } = await mount(<App />)
    log.length = 0
    await act(async () => startTransition(() => set('hidden')))
    expect(display(c, 'i')).toBe('none')
    expect(log).toEqual(['layout cleanup a', 'passive cleanup a'])
    await act(async () => startTransition(() => set('visible')))
    expect(display(c, 'i')).toBe('')
    expect(log).toEqual(['layout cleanup a', 'passive cleanup a', 'layout a', 'passive a'])
  })

  it('keeps the state of hidden content that moves', async () => {
    const App = ({ first }: { first: string }) => (
      <div>
        {[first, first === 'a' ? 'b' : 'a'].map((k) => (
          <Activity key={k} mode={k === 'a' ? 'hidden' : 'visible'}>
            <Counter id={k} />
          </Activity>
        ))}
      </div>
    )
    const { c, render } = await mount(<App first="a" />)
    await click(c.querySelector('#b'))
    expect([...c.querySelectorAll('button')].map((b) => `${b.id}${b.textContent}${b.style.display}`)).toEqual(['a0none', 'b1'])
    await render(<App first="b" />)
    expect([...c.querySelectorAll('button')].map((b) => `${b.id}${b.textContent}${b.style.display}`)).toEqual(['b1', 'a0none'])
  })

  it('runs the effects twice in a StrictMode when it shows', async () => {
    const log: string[] = []
    const App = ({ mode }: { mode: Mode }) => (
      <StrictMode>
        <Activity mode={mode}>
          <Effects name="a" log={log} />
        </Activity>
      </StrictMode>
    )
    const { render } = await mount(<App mode="hidden" />)
    expect(log).toEqual(['insertion a'])
    log.length = 0
    await render(<App mode="visible" />)
    expect(log).toEqual(['layout a', 'passive a', 'layout cleanup a', 'passive cleanup a', 'layout a', 'passive a'])
    log.length = 0
    await render(<App mode="hidden" />)
    expect(log).toEqual(['layout cleanup a', 'passive cleanup a'])
  })

  it('is named in a component stack', async () => {
    const restore = quiet()
    let stack: string | null | undefined
    class Catch extends Component<{ children: ReactNode }, { failed: boolean }> {
      state = { failed: false }
      static getDerivedStateFromError() {
        return { failed: true }
      }
      componentDidCatch(_error: unknown, info: { componentStack?: string | null }) {
        stack = info.componentStack
      }
      render() {
        return this.state.failed ? null : this.props.children
      }
    }
    const Throw = (): ReactNode => {
      throw Error('boom')
    }
    await mount(
      <Catch>
        <Activity>
          <p>
            <Throw />
          </p>
        </Activity>
      </Catch>,
    )
    restore()
    expect(stack!.replace(/ \(.*\)/g, '')).toBe('\n    at Throw\n    at p\n    at Activity\n    at Catch')
  })
})

describe('Activity on the server', () => {
  const App = ({ mode }: { mode: Mode }) => (
    <div>
      a
      <Activity>
        b<i>c</i>
      </Activity>
      d
      <Activity mode={mode}>
        <Counter />
      </Activity>
      <Activity mode="visible">e</Activity>f
    </div>
  )

  it('is rendered between two comments, and not at all when it is hidden', () => {
    expect(renderToString(<App mode="visible" />)).toBe(
      '<div>a<!--&-->b<i>c</i><!--/&-->d<!--&--><button id="count">0</button><!--/&--><!--&-->e<!--/&-->f</div>',
    )
    expect(renderToString(<App mode="hidden" />)).toBe('<div>a<!--&-->b<i>c</i><!--/&-->d<!--&-->e<!--/&-->f</div>')
    expect(renderToStaticMarkup(<App mode="hidden" />)).toBe('<div>ab<i>c</i>de<!-- -->f</div>'.replace('<!-- -->', ''))
  })

  it('is streamed', async () => {
    const d = deferred<string>()
    const Read = () => <p>{use(d.promise)}</p>
    const stream = await renderToReadableStream(
      <div>
        <Activity>
          a
          <Suspense fallback="loading">
            <Read />
          </Suspense>
        </Activity>
        <Activity mode="hidden">
          <Read />
        </Activity>
        b
      </div>,
    )
    d.resolve('data')
    await stream.allReady
    expect(await new Response(stream).text()).toBe('<div><!--&-->a<!--$--><p>data</p><!--/$--><!--/&-->b</div>')
  })

  it('is hydrated', async () => {
    const c = document.createElement('div')
    document.body.append(c)
    c.innerHTML = renderToString(<App mode="visible" />)
    const before = [...c.querySelectorAll('*')]
    let root!: ReturnType<typeof hydrateRoot>
    await act(async () => {
      root = hydrateRoot(c, <App mode="visible" />)
    })
    expect([...c.querySelectorAll('*')]).toEqual(before)
    expect(before.every((el) => el.isConnected)).toBe(true)
    expect(c.textContent).toBe('abcd0ef')
    await click(c.querySelector('#count'))
    expect(c.textContent).toBe('abcd1ef')
    await act(async () => root.render(<App mode="hidden" />))
    expect(c.textContent).toBe('abcd1ef')
    expect(display(c, '#count')).toBe('none')
    await act(async () => root.unmount())
    c.remove()
  })

  it('renders hidden content on the client after hydrating', async () => {
    const log: string[] = []
    function Id() {
      const id = useId()
      useEffect(() => void log.push('effect'), [])
      return <p id={id} />
    }
    const Page = ({ mode }: { mode: Mode }) => (
      <main>
        <Id />
        <Activity mode={mode}>
          <Id />
        </Activity>
        <u>end</u>
      </main>
    )
    const c = document.createElement('div')
    document.body.append(c)
    c.innerHTML = renderToString(<Page mode="hidden" />)
    expect(c.querySelectorAll('p').length).toBe(1)
    const before = [...c.querySelectorAll('*')]
    let root!: ReturnType<typeof hydrateRoot>
    await act(async () => {
      root = hydrateRoot(c, <Page mode="hidden" />)
    })
    const ps = [...c.querySelectorAll('p')]
    expect(ps.length).toBe(2)
    expect(before.every((el) => el.isConnected)).toBe(true)
    expect(ps[1].style.display).toBe('none')
    expect(ps[1].nextElementSibling!.localName).toBe('u')
    expect(ps[0].id).not.toBe(ps[1].id)
    expect(log).toEqual(['effect'])
    await act(async () => root.render(<Page mode="visible" />))
    expect(log).toEqual(['effect', 'effect'])
    expect(ps[1].style.display).toBe('')
    await act(async () => root.unmount())
    c.remove()
  })
})
