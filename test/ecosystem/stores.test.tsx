// State libraries built on useSyncExternalStore, context and effects.
import { configureStore, createSlice } from '@reduxjs/toolkit'
import { Provider as JotaiProvider, atom, useAtom, useAtomValue, useSetAtom } from 'jotai'
import { Suspense, memo } from 'react'
import { Provider as ReduxProvider, useDispatch, useSelector } from 'react-redux'
import { describe, expect, it } from 'vitest'
import { create } from 'zustand'
import { act, click, deferred, mount } from '../conformance/util'

describe('zustand', () => {
  it('re-renders only the components whose selection changed', async () => {
    const useStore = create<{ a: number; b: number; incA(): void }>((set) => ({
      a: 0,
      b: 0,
      incA: () => set((s) => ({ a: s.a + 1 })),
    }))
    const renders = { a: 0, b: 0 }
    const A = () => (renders.a++, (<button onClick={useStore((s) => s.incA)}>{useStore((s) => s.a)}</button>))
    const B = () => (renders.b++, (<i>{useStore((s) => s.b)}</i>))
    const { c } = await mount(
      <>
        <A />
        <B />
      </>,
    )
    await click(c.querySelector('button'))
    expect(c.innerHTML).toBe('<button>1</button><i>0</i>')
    await act(async () => useStore.setState({ b: 5 }))
    expect(c.innerHTML).toBe('<button>1</button><i>5</i>')
    expect(renders).toEqual({ a: 2, b: 2 })
  })
})

describe('jotai', () => {
  it('shares primitive and derived atoms, scoped by Provider', async () => {
    const count = atom(1)
    const doubled = atom((get) => get(count) * 2)
    const Controls = () => {
      const [n, set] = useAtom(count)
      return <button onClick={() => set((x) => x + 1)}>{n}</button>
    }
    const Doubled = memo(() => <i>{useAtomValue(doubled)}</i>)
    const Tree = () => (
      <p>
        <Controls />
        <Doubled />
      </p>
    )
    const { c } = await mount(
      <>
        <JotaiProvider>
          <Tree />
        </JotaiProvider>
        <JotaiProvider>
          <Tree />
        </JotaiProvider>
      </>,
    )
    await click(c.querySelector('button'))
    await click(c.querySelector('button'))
    expect(c.innerHTML).toBe('<p><button>3</button><i>6</i></p><p><button>1</button><i>2</i></p>')
  })

  it('suspends on async atoms', async () => {
    const d = deferred<string>()
    const source = atom(d.promise)
    const upper = atom(async (get) => (await get(source)).toUpperCase())
    const name = atom('x')
    const Show = () => (
      <i>
        {useAtomValue(upper)}
        {useAtomValue(name)}
      </i>
    )
    const Rename = () => {
      const set = useSetAtom(name)
      return <button onClick={() => set('y')} />
    }
    const { c } = await mount(
      <JotaiProvider>
        <Rename />
        <Suspense fallback={<b>loading</b>}>
          <Show />
        </Suspense>
      </JotaiProvider>,
    )
    expect(c.querySelector('b')!.textContent).toBe('loading')
    await act(async () => d.resolve('data'))
    expect(c.querySelector('i')!.textContent).toBe('DATAx')
    await click(c.querySelector('button'))
    expect(c.querySelector('i')!.textContent).toBe('DATAy')
  })
})

describe('react-redux', () => {
  it('connects a toolkit store with useSelector and useDispatch', async () => {
    const counter = createSlice({
      name: 'counter',
      initialState: { value: 0, other: 0 },
      reducers: {
        add: (s, a: { payload: number }) => void (s.value += a.payload),
        touch: (s) => void s.other++,
      },
    })
    const store = configureStore({ reducer: { counter: counter.reducer } })
    type State = ReturnType<typeof store.getState>
    let renders = 0
    function Counter() {
      const value = useSelector((s: State) => s.counter.value)
      const dispatch = useDispatch()
      renders++
      return <button onClick={() => dispatch(counter.actions.add(2))}>{value}</button>
    }
    const { c } = await mount(
      <ReduxProvider store={store}>
        <Counter />
      </ReduxProvider>,
    )
    await click(c.querySelector('button'))
    await act(async () => void store.dispatch(counter.actions.add(3)))
    expect(c.textContent).toBe('5')
    const before = renders
    await act(async () => void store.dispatch(counter.actions.touch()))
    expect(renders).toBe(before)
  })
})
