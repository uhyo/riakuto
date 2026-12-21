// In a test (`IS_REACT_ACT_ENVIRONMENT`, see setup.ts), React warns about an update outside of `act`, and its `act`
// throws to its caller an error that nothing catches, in place of telling the root. Development only, as in React.
import { Component, Suspense, forwardRef, memo, use, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { act } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const tick = () => new Promise((r) => setTimeout(r, 20))
let error: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  error = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => error.mockRestore())
/** What was written with `console.error` since the last call: the first line, with the name in it. */
const said = () => {
  const lines = error.mock.calls.map((c: any[]) => (typeof c[0] === 'string' ? c[0].split('\n')[0].replace('%s', String(c[1])) : c[0]))
  error.mockClear()
  return lines
}

it('warns about an update outside of act, with what React calls what is updated', async () => {
  let set!: (n: number) => void
  let setF!: (n: number) => void
  let setM!: (n: number) => void
  let k!: Component<any, { n: number }>
  function Counter() {
    const [n, s] = useState(0)
    set = s
    return <p>{n}</p>
  }
  const Fwd = forwardRef(function Inner(_: {}, _ref: any) {
    const [n, s] = useState(0)
    setF = s
    return <p>{n}</p>
  })
  const Memo = memo(function M() {
    const [n, s] = useState(0)
    setM = s
    return <p>{n}</p>
  })
  class K extends Component<{}, { n: number }> {
    state = { n: 0 }
    componentDidMount() {
      k = this
    }
    render() {
      return <p>{this.state.n}</p>
    }
  }
  const c = document.createElement('div')
  const root = createRoot(c)
  root.render(
    <>
      <Counter />
      <Fwd />
      <Memo />
      <K />
    </>,
  )
  await tick()
  expect(said()).toEqual(['An update to Root inside a test was not wrapped in act(...).'])
  set(1)
  await tick()
  setF(1)
  setM(1)
  k.setState({ n: 1 })
  await tick()
  expect(c.textContent).toBe('1111')
  expect(said()).toEqual([
    'An update to Counter inside a test was not wrapped in act(...).',
    'An update to ForwardRef(Inner) inside a test was not wrapped in act(...).',
    'An update to M inside a test was not wrapped in act(...).',
    'An update to K inside a test was not wrapped in act(...).',
  ])
  act(() => set(2))
  await act(async () => {
    await tick()
    set(3)
  })
  expect(c.textContent).toBe('3111')
  expect(said()).toEqual([])
  root.unmount()
  expect(said()).toEqual(['An update to Root inside a test was not wrapped in act(...).'])
})

it('warns when what a render waits for settles outside of act', async () => {
  let resolve!: (v: string) => void
  const p = new Promise<string>((r) => (resolve = r))
  const Reader = () => <p>{use(p)}</p>
  const c = document.createElement('div')
  const root = createRoot(c)
  await act(async () =>
    root.render(
      <Suspense fallback="...">
        <Reader />
      </Suspense>,
    ),
  )
  expect(c.textContent).toBe('...')
  expect(said()).toEqual([])
  resolve('done')
  await vi.waitFor(() => expect(c.textContent).toBe('done'))
  // React says it once for each render that waited for it; riakuto once.
  expect([...new Set(said())]).toEqual(['A suspended resource finished loading inside a test, but the event was not wrapped in act(...).'])
  act(() => root.unmount())
})

it('throws what nothing catches to the caller of act, even with onUncaughtError', async () => {
  const Boom = ({ m }: { m: string }): null => {
    throw Error(m)
  }
  const told: string[] = []
  const a = createRoot(document.createElement('div'), { onUncaughtError: (e: any) => void told.push(e.message) })
  const b = createRoot(document.createElement('div'))
  expect(() => act(() => a.render(<Boom m="one" />))).toThrow('one')
  expect(told).toEqual([])
  // Several: an AggregateError.
  let thrown: any
  try {
    act(() => {
      a.render(<Boom m="two" />)
      b.render(<Boom m="three" />)
    })
  } catch (e) {
    thrown = e
  }
  expect(thrown).toBeInstanceOf(AggregateError)
  expect(thrown.errors.map((e: Error) => e.message)).toEqual(['two', 'three'])
  // An async act rejects with it.
  await expect(
    act(async () => {
      await tick()
      b.render(<Boom m="four" />)
    }),
  ).rejects.toThrow('four')
  // Also an effect's cleanup, as its component is removed.
  function Cleanup() {
    useEffect(
      () => () => {
        throw Error('cleanup')
      },
      [],
    )
    return null
  }
  act(() => b.render(<Cleanup />))
  expect(() => act(() => b.render(null))).toThrow('cleanup')
  // Nothing is left for the next one.
  act(() => {})
  expect(told).toEqual([])
  expect(said()).toEqual([])
})

// Where there is no setImmediate (a browser), a timer and React's MessageChannel come in no set order. The timer waits
// a few milliseconds: one of 0 can come before act is done on a busy machine (CI), with React as with riakuto.
it.skipIf(typeof setImmediate !== 'function')('does not wait, when awaited, for a timer that its callback set', async () => {
  let set!: (n: number) => void
  function Counter() {
    const [n, s] = useState(0)
    set = s
    return <p>{n}</p>
  }
  const c = document.createElement('div')
  const root = createRoot(c)
  await act(() => root.render(<Counter />))
  await act(() => {
    setTimeout(() => set(1), 5)
  })
  expect(c.textContent).toBe('0')
  expect(said()).toEqual([])
  await tick()
  expect(c.textContent).toBe('1')
  expect(said()).toEqual(['An update to Counter inside a test was not wrapped in act(...).'])
  await act(() => root.unmount())
})
