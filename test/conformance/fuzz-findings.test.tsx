// Differences from React that the differential fuzzer of test/fuzz found (#33 to #48, #58 to #65, and more).
import { Activity, Component, type ReactNode, StrictMode, Suspense, use, useDeferredValue, useEffect, useLayoutEffect } from 'react'
import { createPortal } from 'react-dom'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { act, mount, quiet } from './util'

describe('host props', () => {
  it('renders children after dangerouslySetInnerHTML (#33)', async () => {
    const { c, render } = await mount(<div dangerouslySetInnerHTML={{ __html: '<i>x</i>' }} />)
    await render(<div><b>y</b></div>)
    expect(c.innerHTML).toBe('<div><b>y</b></div>')
    await render(<div dangerouslySetInnerHTML={{ __html: '<i>x</i>' }} />)
    await render(<div>text</div>)
    expect(c.innerHTML).toBe('<div>text</div>')
  })

  it('writes tabindex and draggable on svg as React does (#35)', async () => {
    const { c, render } = await mount(<svg tabIndex={0} {...({ draggable: false } as object)} />)
    expect(c.innerHTML).toBe('<svg tabindex="0" draggable="false"></svg>')
    await render(<svg tabIndex={-1} {...({ draggable: true } as object)} />)
    expect(c.innerHTML).toBe('<svg tabindex="-1" draggable="true"></svg>')
    await render(<svg />)
    expect(c.innerHTML).toBe('<svg></svg>')
  })

  it('removes the value attribute of a button, option and li (#39)', async () => {
    const { c, render } = await mount(
      <>
        <button value="v" />
        <select>
          <option value="a">A</option>
        </select>
        <ol>
          <li value={3}>x</li>
        </ol>
      </>,
    )
    await render(
      <>
        <button />
        <select>
          <option>A</option>
        </select>
        <ol>
          <li>x</li>
        </ol>
      </>,
    )
    expect(c.innerHTML).toBe('<button></button><select><option>A</option></select><ol><li>x</li></ol>')
    expect((c.querySelector('select') as HTMLSelectElement).value).toBe('A')
  })

  it('leaves out an unknown attribute whose value is a boolean (#41)', async () => {
    const restore = quiet()
    const { c, render } = await mount(<span {...({ 'custom-attr': true } as any)} />)
    expect(c.innerHTML).toBe('<span></span>')
    await render(<span {...({ 'custom-attr': 'x' } as any)} />)
    expect(c.innerHTML).toBe('<span custom-attr="x"></span>')
    await render(<span {...({ 'custom-attr': false } as any)} />)
    expect(c.innerHTML).toBe('<span></span>')
    restore()
  })
})

describe('form controls', () => {
  it('shows defaultValue when value is null (#36)', async () => {
    const restore = quiet()
    const { c } = await mount(
      <>
        <input value={null as any} defaultValue="d" />
        <textarea value={null as any} defaultValue="d" />
        <select value={null as any} defaultValue="b">
          <option value="a">A</option>
          <option value="b">B</option>
        </select>
      </>,
    )
    restore()
    expect([...c.children].map((e: any) => e.value)).toEqual(['d', 'd', 'b'])
  })

  it('leaves untouched controls alone when their defaults change (#38)', async () => {
    const { c, render } = await mount(
      <>
        <input type="checkbox" />
        <select>
          <option value="a">A</option>
          <option value="b">B</option>
        </select>
      </>,
    )
    await render(
      <>
        <input type="checkbox" defaultChecked />
        <select defaultValue="b">
          <option value="a">A</option>
          <option value="b">B</option>
        </select>
      </>,
    )
    const [box, select] = c.children as any
    expect([box.checked, select.value]).toEqual([false, 'a'])
  })

  it('a textarea follows a default added after mount (#38)', async () => {
    const { c, render } = await mount(<textarea />)
    await render(<textarea defaultValue="d" />)
    expect((c.firstElementChild as HTMLTextAreaElement).value).toBe('d')
    await render(<textarea />)
    expect((c.firstElementChild as HTMLTextAreaElement).value).toBe('')
  })

  it('keeps the value of a textarea that becomes uncontrolled (#43)', async () => {
    const restore = quiet()
    const { c, render } = await mount(<textarea value="a" readOnly />)
    await render(<textarea readOnly />)
    restore()
    expect((c.firstElementChild as HTMLTextAreaElement).value).toBe('a')
  })

  it('ignores defaultValue next to value (#43)', async () => {
    const restore = quiet()
    const { c, render } = await mount(<textarea value="a" defaultValue="d" readOnly />)
    await render(<textarea value="a" defaultValue="d" readOnly />)
    restore()
    expect(c.firstElementChild!.textContent).toBe('d')
  })

  it('marks no option selected for defaultValue next to value (#43)', async () => {
    const restore = quiet()
    const { c } = await mount(
      <select value="a" defaultValue="b" onChange={() => {}}>
        <option value="a">A</option>
        <option value="b">B</option>
      </select>,
    )
    restore()
    expect(c.querySelectorAll('option')[1].hasAttribute('selected')).toBe(false)
  })
})

describe('events', () => {
  it('does not call onClick of a disabled control (#37)', async () => {
    const calls: string[] = []
    const { c } = await mount(
      <div onClick={() => calls.push('div')}>
        <button disabled onClick={() => calls.push('button')} />
        <input disabled onClick={() => calls.push('input')} />
        <span onClick={() => calls.push('span')} />
      </div>,
    )
    for (const t of c.querySelectorAll('button, input, span'))
      await act(async () => void t.dispatchEvent(new MouseEvent('click', { bubbles: true })))
    expect(calls).toEqual(['div', 'div', 'span', 'div'])
  })
})

describe('effects', () => {
  it('runs the unmount effects of a list in the old order (#42)', async () => {
    const log: string[] = []
    function A({ id }: { id: string }) {
      useEffect(() => () => void log.push(id), [])
      return null
    }
    function B() {
      return null
    }
    const { render } = await mount([<A key="b" id="b" />, <A key="c" id="c" />, <A key="d" id="d" />])
    await render([<B key="c" />, <B key="b" />])
    expect(log).toEqual(['b', 'c', 'd'])
  })
  it('cleans up the effects of an update and of a deletion in tree order', async () => {
    const log: string[] = []
    function E({ id, dep }: { id: string; dep: number }) {
      useEffect(() => () => void log.push(id), [dep])
      return null
    }
    const { render } = await mount([[<E key="a" id="a" dep={1} />], [<E key="b" id="b" dep={0} />]])
    await render([[<E key="a" id="a" dep={2} />], []])
    expect(log).toEqual(['a', 'b'])
  })
})

describe('server', () => {
  it('writes an image preload (#40)', () => {
    expect(renderToString(<img src="x.png" alt="" />)).toBe('<link rel="preload" as="image" href="x.png"/><img src="x.png" alt=""/>')
  })
  it('hydrates past the image preload and keeps it until the root is emptied and filled again', async () => {
    const el = (n: number) => (n ? ['x', <img key="i" srcSet="x.png 1x" />] : [])
    const c = document.createElement('div')
    document.body.append(c)
    c.innerHTML = renderToString(el(1))
    let errors = 0
    let root!: ReturnType<typeof hydrateRoot>
    await act(async () => void (root = hydrateRoot(c, el(1), { onRecoverableError: () => errors++ })))
    expect(errors).toBe(0)
    await act(async () => root.render(el(0)))
    expect(c.innerHTML).toBe('<link rel="preload" as="image" imagesrcset="x.png 1x">')
    await act(async () => root.render(el(1)))
    expect(c.innerHTML).toBe('x<img srcset="x.png 1x">')
    await act(async () => root.unmount())
    c.remove()
  })
})

describe('hydration', () => {
  it('throws away the server markup of a root that does not match (#47)', async () => {
    const el = (name: string) => (
      <div className={name}>
        <button style={{ float: 'left' }}>
          <button />
        </button>
      </div>
    )
    const c = document.createElement('div')
    document.body.append(c)
    // What the parser of jsdom makes of renderToString(el('server')): two sibling buttons. (Chromium
    // now keeps a button in a button.)
    expect(renderToString(el('server'))).toBe('<div class="server"><button style="float:left"><button></button></button></div>')
    c.innerHTML = '<div class="server"><button style="float:left"></button><button></button></div>'
    const server = c.firstChild
    const errors: unknown[] = []
    let root!: ReturnType<typeof hydrateRoot>
    const restore = quiet()
    await act(async () => void (root = hydrateRoot(c, el('client'), { onRecoverableError: (e) => errors.push(e) })))
    restore()
    expect(errors.length).toBe(1)
    expect([c.firstChild === server, c.innerHTML]).toEqual([false, '<div class="client"><button style="float: left;"><button></button></button></div>'])
    await act(async () => root.unmount())
    c.remove()
  })

  it('leaves the muted attribute of a hydrated video (#48)', async () => {
    const c = document.createElement('div')
    document.body.append(c)
    c.innerHTML = renderToString(<video muted />)
    let root!: ReturnType<typeof hydrateRoot>
    await act(async () => void (root = hydrateRoot(c, <video muted />)))
    await act(async () => root.render(<video />))
    const video = c.querySelector('video')!
    expect([video.muted, video.hasAttribute('muted')]).toEqual([false, true])
    await act(async () => root.unmount())
    c.remove()
  })
})

// Found by the widened fuzzer (#58 to #65).
class Boundary extends Component<{ children: ReactNode }, { error: boolean }> {
  state = { error: false }
  static getDerivedStateFromError() {
    return { error: true }
  }
  render() {
    return this.state.error ? <q>error</q> : this.props.children
  }
}

describe('widened fuzzer', () => {
  it('calls a setState callback from componentDidMount after the update, with the new state (#58)', async () => {
    const log: string[] = []
    class C extends Component<{}, { n: number }> {
      state = { n: 0 }
      componentDidMount() {
        this.setState({ n: 1 }, () => log.push(`callback n=${this.state.n}`))
      }
      componentDidUpdate() {
        log.push('didUpdate')
      }
      render() {
        return this.state.n
      }
    }
    await mount(<C />)
    expect(log).toEqual(['didUpdate', 'callback n=1'])
  })

  it('hides what a portal renders in a hidden Activity (#59)', async () => {
    const target = document.createElement('div')
    document.body.append(target)
    await mount(
      <Activity mode="hidden">
        {createPortal(<b>portal</b>, target)}
      </Activity>,
    )
    expect(target.innerHTML).toBe('<b style="display: none !important;">portal</b>')
    target.remove()
  })

  it('removes the server\'s markup of a boundary whose content throws on the client after the server gave up (#60)', async () => {
    const restore = quiet()
    let onServer = true
    const Throws = () => {
      if (onServer) throw new Error('server')
      throw new Error('client')
    }
    const app = (
      <Boundary>
        <Suspense fallback={<em>loading</em>}>
          <Throws />
        </Suspense>
      </Boundary>
    )
    const c = document.createElement('div')
    c.innerHTML = renderToString(app)
    onServer = false
    const errors: unknown[] = []
    await act(async () => void hydrateRoot(c, app, { onRecoverableError: (e) => void errors.push(e) }))
    restore()
    expect([c.innerHTML, errors.length]).toEqual(['<q>error</q>', 0])
  })

  it('removes all that the content of an error boundary took of the server markup when it catches (#60)', async () => {
    const restore = quiet()
    let onServer = true
    const Throws = () => {
      if (onServer) throw new Error('server')
      throw new Error('client')
    }
    const app = (
      <section>
        <Boundary>
          <p>before</p>
          <div>
            <Suspense fallback={<em>loading</em>}>
              <Throws />
            </Suspense>
          </div>
        </Boundary>
        <p>after</p>
      </section>
    )
    const c = document.createElement('div')
    c.innerHTML = renderToString(app)
    onServer = false
    const errors: unknown[] = []
    await act(async () => void hydrateRoot(c, app, { onRecoverableError: (e) => void errors.push(e) }))
    restore()
    expect([c.innerHTML, errors.length]).toEqual(['<section><q>error</q><p>after</p></section>', 0])
  })

  it('shows an error after a component that suspends (#61)', async () => {
    const restore = quiet()
    const never = new Promise(() => {})
    const Wait = (): ReactNode => use(never) as never
    const Throws = () => {
      throw new Error('x')
    }
    const { c } = await mount(
      <Boundary>
        <Suspense fallback={<em>loading</em>}>
          <Wait />
          <Throws />
        </Suspense>
      </Boundary>,
    )
    restore()
    expect(c.innerHTML).toBe('<q>error</q>')
  })

  it('shows an error after a component that suspends outside of a Suspense boundary (#61)', async () => {
    const restore = quiet()
    const never = new Promise(() => {})
    const Wait = (): ReactNode => use(never) as never
    const Throws = () => {
      throw new Error('x')
    }
    const { c } = await mount(
      <Boundary>
        <Wait />
        <Throws />
      </Boundary>,
    )
    restore()
    expect(c.innerHTML).toBe('<q>error</q>')
  })

  it('hides what a portal renders when a Suspense boundary shows its fallback again (#59)', async () => {
    const target = document.createElement('div')
    document.body.append(target)
    const never = new Promise(() => {})
    const Wait = ({ on }: { on: boolean }): ReactNode => (on ? (use(never) as never) : null)
    const app = (on: boolean) => (
      <Suspense fallback="loading">
        {createPortal(<b>portal</b>, target)}
        <Wait on={on} />
      </Suspense>
    )
    const { render } = await mount(app(false))
    await render(app(true))
    expect(target.innerHTML).toBe('<b style="display: none !important;">portal</b>')
    target.remove()
  })

  it('calls onRecoverableError once for a boundary that the server left to the client (#62)', async () => {
    const never = new Promise(() => {})
    const Wait = (): ReactNode => use(never) as never
    const app = (
      <Suspense fallback="loading">
        <Wait />
      </Suspense>
    )
    const c = document.createElement('div')
    c.innerHTML = renderToString(app)
    const errors: unknown[] = []
    await act(async () => void hydrateRoot(c, app, { onRecoverableError: (e) => void errors.push(e) }))
    expect(errors.length).toBe(1)
  })

  it('runs the effects and refs of a hydrated StrictMode root twice (#63)', async () => {
    const log: string[] = []
    function A() {
      useEffect(() => {
        log.push('effect')
        return () => void log.push('cleanup')
      }, [])
      useLayoutEffect(() => {
        log.push('layout')
        return () => void log.push('layout cleanup')
      }, [])
      return <b ref={(el) => void log.push(el ? 'ref' : 'ref null')}>x</b>
    }
    const app = (
      <StrictMode>
        <A />
      </StrictMode>
    )
    const c = document.createElement('div')
    c.innerHTML = renderToString(app)
    await act(async () => void hydrateRoot(c, app))
    expect(log).toEqual(['ref', 'layout', 'effect', 'layout cleanup', 'ref null', 'cleanup', 'ref', 'layout', 'effect'])
  })

  it('runs the effects of a hydrated StrictMode that is not the root element once, as React does', async () => {
    const log: string[] = []
    function A() {
      useEffect(() => {
        log.push('effect')
        return () => void log.push('cleanup')
      }, [])
      return <b>x</b>
    }
    const App = () => (
      <StrictMode>
        <A />
      </StrictMode>
    )
    const c = document.createElement('div')
    c.innerHTML = renderToString(<App />)
    await act(async () => void hydrateRoot(c, <App />))
    expect(log).toEqual(['effect'])
  })

  it('calls componentDidCatch once in StrictMode (#64)', async () => {
    const restore = quiet()
    const log: string[] = []
    class B extends Boundary {
      componentDidCatch() {
        log.push('didCatch')
      }
    }
    const Throws = () => {
      throw new Error('x')
    }
    await mount(
      <StrictMode>
        <B>
          <Throws />
        </B>
      </StrictMode>,
    )
    restore()
    expect(log).toEqual(['didCatch'])
  })

  it('commits the new value of useDeferredValue in an Activity that is shown (#65)', async () => {
    const log: unknown[] = []
    function D({ value }: { value: number }) {
      const d = useDeferredValue(value)
      useEffect(() => void log.push(d), [d])
      return d
    }
    const { render } = await mount(
      <Activity mode="hidden">
        <D value={0} />
      </Activity>,
    )
    await render(
      <Activity mode="visible">
        <D value={1} />
      </Activity>,
    )
    expect(log).toEqual([1])
  })
})
