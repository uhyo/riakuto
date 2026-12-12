import { useEffect, useInsertionEffect, useLayoutEffect, useRef, useState } from 'react'
import { describe, expect, it } from 'vitest'
import { act, click, mount } from './util'

const log: string[] = []
const take = () => log.splice(0)

function Logger({ name, dep, children }: { name: string; dep?: unknown; children?: any }) {
  useInsertionEffect(() => {
    log.push(`${name} insertion`)
    return () => void log.push(`${name} insertion cleanup`)
  }, [dep])
  useLayoutEffect(() => {
    log.push(`${name} layout`)
    return () => void log.push(`${name} layout cleanup`)
  }, [dep])
  useEffect(() => {
    log.push(`${name} effect`)
    return () => void log.push(`${name} effect cleanup`)
  }, [dep])
  return children ?? null
}

describe('effect order', () => {
  it('mounts children before parents, by phase', async () => {
    take()
    await mount(
      <Logger name="parent">
        <Logger name="a" />
        <Logger name="b" />
      </Logger>,
    )
    expect(take()).toEqual([
      'a insertion', 'b insertion', 'parent insertion',
      'a layout', 'b layout', 'parent layout',
      'a effect', 'b effect', 'parent effect',
    ])
  })

  it('runs every cleanup of a phase before its effects on update', async () => {
    const App = ({ dep }: { dep: number }) => (
      <Logger name="parent" dep={dep}>
        <Logger name="child" dep={dep} />
      </Logger>
    )
    const { render } = await mount(<App dep={1} />)
    take()
    await render(<App dep={2} />)
    const l = take()
    const order = (a: string, b: string) => expect(l.indexOf(a)).toBeLessThan(l.indexOf(b))
    expect(l).toHaveLength(12)
    order('child layout cleanup', 'child layout')
    order('parent layout cleanup', 'child layout')
    order('child layout', 'parent layout')
    order('parent layout', 'child effect cleanup')
    order('child effect cleanup', 'parent effect cleanup')
    order('parent effect cleanup', 'child effect')
    order('child effect', 'parent effect')
    order('child insertion', 'child layout')
    order('parent insertion', 'child layout')
  })

  it('cleans up parents before children on unmount', async () => {
    const { render } = await mount(
      <Logger name="parent">
        <Logger name="child" />
      </Logger>,
    )
    take()
    await render(null)
    const l = take()
    expect(l.filter((x) => x.includes('layout'))).toEqual(['parent layout cleanup', 'child layout cleanup'])
    expect(l.filter((x) => x.includes('effect'))).toEqual(['parent effect cleanup', 'child effect cleanup'])
    expect(l.indexOf('child layout cleanup')).toBeLessThan(l.indexOf('parent effect cleanup'))
  })

  it('skips effects whose dependencies did not change', async () => {
    const App = ({ dep, other }: { dep: number; other: number }) => (
      <Logger name="x" dep={dep}>
        <p>{other}</p>
      </Logger>
    )
    const { render } = await mount(<App dep={1} other={1} />)
    take()
    await render(<App dep={1} other={2} />)
    expect(take()).toEqual([])
  })

  it('runs an effect without dependencies after every render', async () => {
    let runs = 0
    function App({ n }: { n: number }) {
      useEffect(() => {
        runs++
      })
      return <p>{n}</p>
    }
    const { render } = await mount(<App n={1} />)
    await render(<App n={2} />)
    await render(<App n={2} />)
    expect(runs).toBe(3)
  })
})

describe('effect timing', () => {
  it('layout effects see the updated DOM and attached refs', async () => {
    const seen: string[] = []
    function App({ n }: { n: number }) {
      const ref = useRef<HTMLParagraphElement>(null)
      useLayoutEffect(() => {
        seen.push(ref.current!.textContent + '/' + document.body.contains(ref.current))
      })
      return <p ref={ref}>{n}</p>
    }
    const { render } = await mount(<App n={1} />)
    await render(<App n={2} />)
    expect(seen).toEqual(['1/true', '2/true'])
  })

  it('renders state set in a layout effect synchronously, after flushing the pending passive effects', async () => {
    const seen: string[] = []
    function App() {
      const [n, set] = useState(0)
      const ref = useRef<HTMLParagraphElement>(null)
      useLayoutEffect(() => {
        if (n === 0) set(1)
      }, [n])
      useEffect(() => {
        seen.push(ref.current!.textContent!)
      }, [n])
      return <p ref={ref}>{n}</p>
    }
    const { c } = await mount(<App />)
    expect(c.textContent).toBe('1')
    expect(seen).toEqual(['0', '1'])
  })

  it('batches two events dispatched in the same act scope', async () => {
    const seen: string[] = []
    function App() {
      const [n, set] = useState(0)
      useEffect(() => {
        seen.push('effect ' + n)
        return () => void seen.push('cleanup ' + n)
      }, [n])
      return <button onClick={() => set((x) => x + 1)}>{n}</button>
    }
    const { c } = await mount(<App />)
    await act(async () => {
      c.querySelector('button')!.click()
      c.querySelector('button')!.click()
    })
    expect(c.textContent).toBe('2')
    expect(seen).toEqual(['effect 0', 'cleanup 0', 'effect 2'])
  })

  it('state set in an effect re-renders', async () => {
    function App({ id }: { id: number }) {
      const [loaded, setLoaded] = useState<number | null>(null)
      useEffect(() => {
        setLoaded(id)
      }, [id])
      return <p>{String(loaded)}</p>
    }
    const { c, render } = await mount(<App id={1} />)
    expect(c.textContent).toBe('1')
    await render(<App id={2} />)
    expect(c.textContent).toBe('2')
  })

  it('cleans up effects when the root unmounts', async () => {
    const { root } = await mount(<Logger name="x" />)
    take()
    await act(async () => root.unmount())
    expect(take().sort()).toEqual(['x effect cleanup', 'x insertion cleanup', 'x layout cleanup'])
  })

  it('an effect cleanup sees the props of the render it belongs to', async () => {
    const seen: number[] = []
    function App({ n }: { n: number }) {
      useEffect(() => () => void seen.push(n))
      return null
    }
    const { render } = await mount(<App n={1} />)
    await render(<App n={2} />)
    await render(null)
    expect(seen).toEqual([1, 2])
  })

  it('runs no effects after a render whose state ends up the same', async () => {
    const seen: string[] = []
    let set!: (n: number) => void
    function App() {
      const [n, s] = useState(0)
      set = s
      seen.push('render')
      useEffect(() => {
        seen.push('effect')
        return () => void seen.push('effect cleanup')
      })
      useLayoutEffect(() => {
        seen.push('layout')
        return () => void seen.push('layout cleanup')
      })
      useInsertionEffect(() => {
        seen.push('insertion')
        return () => void seen.push('insertion cleanup')
      })
      return <p>{n}</p>
    }
    const { c, root } = await mount(<App />)
    seen.length = 0
    await act(async () => {
      set(1)
      set(0)
    })
    expect(seen).toEqual(['render'])
    expect(c.textContent).toBe('0')
    seen.length = 0
    // The effects of the committed render are still the ones that are cleaned up.
    await act(async () => set(2))
    expect(seen).toEqual(['render', 'insertion cleanup', 'insertion', 'layout cleanup', 'layout', 'effect cleanup', 'effect'])
    seen.length = 0
    await act(async () => root.unmount())
    expect(seen.sort()).toEqual(['effect cleanup', 'insertion cleanup', 'layout cleanup'])
  })

  it('click handlers see effects of the previous click', async () => {
    const seen: number[] = []
    function App() {
      const [n, set] = useState(0)
      const latest = useRef(0)
      useEffect(() => {
        latest.current = n
      })
      return (
        <button
          onClick={() => {
            seen.push(latest.current)
            set(n + 1)
          }}
        />
      )
    }
    const { c } = await mount(<App />)
    await click(c.querySelector('button'))
    await click(c.querySelector('button'))
    expect(seen).toEqual([0, 1])
  })
})
