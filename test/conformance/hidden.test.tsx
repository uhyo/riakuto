// What happens to content that a Suspense boundary hides instead of unmounting.
import { Component, Suspense, use, useEffect, useImperativeHandle, useInsertionEffect, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from 'react'
import { describe, expect, it } from 'vitest'
import { act, click, deferred, mount } from './util'

const Read = ({ p }: { p?: Promise<unknown> }) => {
  if (p) use(p)
  return null
}

/** Hides its children behind the fallback while `p` is pending. */
const Shell = ({ p, children, fallback = <b>loading</b> }: { p?: Promise<unknown>; children: ReactNode; fallback?: ReactNode }) => (
  <Suspense fallback={fallback}>
    {children}
    <Read p={p} />
  </Suspense>
)

describe('content hidden by Suspense', () => {
  it('disconnects layout effects while hidden and reconnects them when shown again', async () => {
    const log: string[] = []
    function Child({ name }: { name: string }) {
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
    const App = ({ p }: { p?: Promise<unknown> }) => (
      <Shell p={p}>
        <Child name="a" />
        <div>
          <Child name="b" />
        </div>
      </Shell>
    )
    const { c, render } = await mount(<App />)
    log.length = 0
    const d = deferred()
    await render(<App p={d.promise} />)
    expect(log).toEqual(['layout cleanup a', 'layout cleanup b'])
    expect(c.querySelector('b')!.textContent).toBe('loading')
    expect([...c.querySelectorAll<HTMLElement>(':scope > :not(b)')].map((e) => e.style.display)).toEqual(['none', 'none'])
    log.length = 0
    await act(async () => d.resolve())
    expect(log).toEqual(['layout a', 'layout b'])
    expect(c.textContent).toBe('ab')
    log.length = 0
    await render(null)
    expect(log).toEqual(['insertion cleanup a', 'layout cleanup a', 'insertion cleanup b', 'layout cleanup b', 'passive cleanup a', 'passive cleanup b'])
  })

  it('detaches refs while hidden and attaches them again', async () => {
    const log: string[] = []
    const object = { current: null as HTMLElement | null }
    const App = ({ p }: { p?: Promise<unknown> }) => (
      <Shell p={p}>
        <i ref={object} />
        <u
          ref={(node) => {
            log.push(node ? 'callback set' : 'callback null')
          }}
        />
        <s
          ref={(node) => {
            log.push(`cleanup-style set ${!!node}`)
            return () => void log.push('cleanup-style cleanup')
          }}
        />
      </Shell>
    )
    const stable = <App />
    const { c, render } = await mount(stable)
    expect(object.current).toBe(c.querySelector('i'))
    log.length = 0
    const d = deferred()
    await render(<App p={d.promise} />)
    expect(object.current).toBe(null)
    expect(log).toEqual(['callback null', 'cleanup-style cleanup'])
    log.length = 0
    await act(async () => d.resolve())
    expect(object.current).toBe(c.querySelector('i'))
    expect(log).toEqual(['callback set', 'cleanup-style set true'])
  })

  it('does not disconnect twice when hidden content is unmounted', async () => {
    const log: string[] = []
    function Child() {
      useLayoutEffect(() => () => void log.push('layout cleanup'), [])
      useEffect(() => () => void log.push('passive cleanup'), [])
      return <i ref={(node) => void log.push(node ? 'ref set' : 'ref null')} />
    }
    const App = ({ p }: { p?: Promise<unknown> }) => (
      <Shell p={p}>
        <Child />
      </Shell>
    )
    const { render } = await mount(<App />)
    await render(<App p={new Promise(() => {})} />)
    await render(null)
    expect(log).toEqual(['ref set', 'layout cleanup', 'ref null', 'passive cleanup'])
  })

  it('stays disconnected when it suspends again before it could be shown', async () => {
    const log: string[] = []
    function Child() {
      useLayoutEffect(() => {
        log.push('layout')
        return () => void log.push('layout cleanup')
      }, [])
      return <i />
    }
    const App = ({ p }: { p?: Promise<unknown> }) => (
      <Shell p={p}>
        <Child />
      </Shell>
    )
    const { render } = await mount(<App />)
    const first = deferred()
    const second = deferred()
    await render(<App p={first.promise} />)
    await render(<App p={second.promise} />)
    await act(async () => first.resolve())
    expect(log).toEqual(['layout', 'layout cleanup'])
    await act(async () => second.resolve())
    expect(log).toEqual(['layout', 'layout cleanup', 'layout'])
  })

  it('runs the effects of an update that arrives together with the reveal exactly once', async () => {
    const log: string[] = []
    function Child({ v }: { v: number }) {
      useLayoutEffect(() => {
        log.push(`layout ${v}`)
        return () => void log.push(`layout cleanup ${v}`)
      }, [v])
      useLayoutEffect(() => {
        log.push('layout every')
        return () => void log.push('layout every cleanup')
      })
      return <i ref={(node) => void log.push(node ? 'ref set' : 'ref null')}>{v}</i>
    }
    const App = ({ p, v }: { p?: Promise<unknown>; v: number }) => (
      <Shell p={p}>
        <Child v={v} />
      </Shell>
    )
    const { c, render } = await mount(<App v={1} />)
    await render(<App v={1} p={new Promise(() => {})} />)
    log.length = 0
    await render(<App v={2} />)
    expect(log).toEqual(['ref set', 'layout 2', 'layout every'])
    expect(c.textContent).toBe('2')
  })

  it('handles a boundary inside hidden content', async () => {
    const log: string[] = []
    function Child({ name }: { name: string }) {
      useLayoutEffect(() => {
        log.push(`layout ${name}`)
        return () => void log.push(`layout cleanup ${name}`)
      }, [])
      return <i>{name}</i>
    }
    const App = ({ outer, inner }: { outer?: Promise<unknown>; inner?: Promise<unknown> }) => (
      <Shell p={outer}>
        <Child name="outer" />
        <Shell p={inner} fallback={<Child name="inner fallback" />}>
          <Child name="inner" />
        </Shell>
      </Shell>
    )
    const { c, render } = await mount(<App />)
    const inner = deferred()
    const outer = deferred()
    log.length = 0
    await render(<App inner={inner.promise} />)
    expect(log).toEqual(['layout cleanup inner', 'layout inner fallback'])
    log.length = 0
    await render(<App inner={inner.promise} outer={outer.promise} />)
    expect(log).toEqual(['layout cleanup outer', 'layout cleanup inner fallback'])
    log.length = 0
    await act(async () => outer.resolve())
    expect(log).toEqual(['layout outer', 'layout inner fallback'])
    log.length = 0
    await act(async () => inner.resolve())
    expect(log).toEqual(['layout cleanup inner fallback', 'layout inner'])
    expect(c.textContent).toBe('outerinner')
  })

  it('keeps state and passive effects of hidden content alive', async () => {
    const log: string[] = []
    function Counter() {
      const [n, set] = useState(0)
      useEffect(() => {
        log.push(`passive ${n}`)
      }, [n])
      return <button onClick={() => set(n + 1)}>{n}</button>
    }
    const App = ({ p }: { p?: Promise<unknown> }) => (
      <Shell p={p}>
        <Counter />
      </Shell>
    )
    const { c, render } = await mount(<App />)
    await click(c.querySelector('button'))
    const d = deferred()
    await render(<App p={d.promise} />)
    await act(async () => d.resolve())
    expect(c.textContent).toBe('1')
    expect(log).toEqual(['passive 0', 'passive 1'])
  })

  it('takes away and restores imperative handles', async () => {
    const handle = { current: null as { hello(): string } | null }
    function Child({ ref }: { ref: Ref<{ hello(): string }> }) {
      useImperativeHandle(ref, () => ({ hello: () => 'hi' }), [])
      return <i />
    }
    const App = ({ p }: { p?: Promise<unknown> }) => (
      <Shell p={p}>
        <Child ref={handle} />
      </Shell>
    )
    const { render } = await mount(<App />)
    expect(handle.current!.hello()).toBe('hi')
    const d = deferred()
    await render(<App p={d.promise} />)
    expect(handle.current).toBe(null)
    await act(async () => d.resolve())
    expect(handle.current!.hello()).toBe('hi')
  })

  it('restores the display an element asked for', async () => {
    const App = ({ p }: { p?: Promise<unknown> }) => (
      <Shell p={p}>
        <i style={{ display: 'flex' }} />
        <u />
        text
      </Shell>
    )
    const { c, render } = await mount(<App />)
    const d = deferred()
    await render(<App p={d.promise} />)
    const i = c.querySelector('i')!
    expect([i.style.display, i.style.getPropertyPriority('display'), c.textContent]).toEqual(['none', 'important', 'loading'])
    await act(async () => d.resolve())
    expect([i.style.display, i.style.getPropertyPriority('display'), c.querySelector('u')!.style.display, c.textContent]).toEqual(['flex', '', '', 'text'])
  })

  it('unmounts and remounts class components the same way', async () => {
    const log: string[] = []
    class Child extends Component<{ v: number }> {
      componentDidMount() {
        log.push('did mount')
      }
      componentDidUpdate() {
        log.push('did update')
      }
      componentWillUnmount() {
        log.push('will unmount')
      }
      render() {
        return <i>{this.props.v}</i>
      }
    }
    const App = ({ p, v }: { p?: Promise<unknown>; v: number }) => (
      <Shell p={p}>
        <Child v={v} />
      </Shell>
    )
    const { render } = await mount(<App v={1} />)
    await render(<App v={2} />)
    const d = deferred()
    await render(<App v={2} p={d.promise} />)
    expect(log).toEqual(['did mount', 'did update', 'will unmount'])
    await act(async () => d.resolve())
    expect(log).toEqual(['did mount', 'did update', 'will unmount', 'did mount'])
    await render(null)
    expect(log).toEqual(['did mount', 'did update', 'will unmount', 'did mount', 'will unmount'])
  })
})
