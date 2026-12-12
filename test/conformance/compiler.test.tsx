// Components and hooks compiled by React Compiler (vitest.config.ts compiles this file first), so
// that they memoize into the cache of `react/compiler-runtime`. Helpers that must stay as written
// say `'use no memo'`.
import { createContext, StrictMode, Suspense, use, useContext, useEffect, useState, useTransition, type ReactNode } from 'react'
import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { act, click, deferred, mount } from './util'

const log: string[] = []
const record = (entry: string) => {
  'use no memo'
  log.push(entry)
}
/** How a test reaches the setters of a component: the compiler does not let a render assign to a variable outside. */
const handles: Record<string, any> = {}
const expose = (name: string, value: unknown) => {
  'use no memo'
  handles[name] = value
}
/** A computation the compiler cannot see into: counts how often it runs. */
const label = (n: number) => {
  'use no memo'
  record(`label ${n}`)
  return `#${n}`
}

function Child({ value }: { value: number }) {
  'use no memo'
  record(`Child ${value}`)
  return <i>{value}</i>
}

function Parent({ value }: { value: number }) {
  const [other, setOther] = useState(0)
  expose('setOther', setOther)
  return (
    <p>
      {other}
      <Child value={value} />
    </p>
  )
}

function Counter({ step }: { step: number }) {
  const [n, setN] = useState(0)
  return <button onClick={() => setN(n + step)}>{label(n)}</button>
}

const Theme = createContext('light')

/** A compiled hook (the compiler leaves a function alone that calls no hook): its cache is the second one of the component that calls it. */
function usePair(a: number, b: number) {
  const theme = useContext(Theme)
  return { sum: a + b, theme }
}
function Pairs() {
  const [[a, b, unrelated], setPair] = useState<[number, number, number]>([1, 2, 0])
  expose('setPair', setPair)
  const pair = usePair(a, b)
  useEffect(() => record(`pair ${pair.sum}`), [pair])
  return (
    <b>
      {pair.sum} {unrelated}
    </b>
  )
}

function Themed({ suffix }: { suffix: string }) {
  const theme = useContext(Theme)
  return <span>{theme + suffix}</span>
}

describe('code compiled by React Compiler', () => {
  it('renders and updates', async () => {
    const { c, render } = await mount(<Counter step={2} />)
    expect(c.textContent).toBe('#0')
    await click(c.querySelector('button'))
    await click(c.querySelector('button'))
    expect(c.textContent).toBe('#4')
    await render(<Counter step={5} />)
    await click(c.querySelector('button'))
    expect(c.textContent).toBe('#9')
  })

  it('keeps an element whose props have not changed, so the child is not rendered again', async () => {
    log.length = 0
    const { c, render } = await mount(<Parent value={1} />)
    await act(async () => handles.setOther(1))
    await act(async () => handles.setOther(2))
    expect(c.innerHTML).toBe('<p>2<i>1</i></p>')
    expect(log).toEqual(['Child 1'])
    await render(<Parent value={3} />)
    expect(c.innerHTML).toBe('<p>2<i>3</i></p>')
    expect(log).toEqual(['Child 1', 'Child 3'])
  })

  it('does not compute again what depends on nothing that changed', async () => {
    log.length = 0
    const { c, render } = await mount(<Counter step={1} />)
    await render(<Counter step={2} />)
    await render(<Counter step={3} />)
    expect(log).toEqual(['label 0'])
    await click(c.querySelector('button'))
    expect(log).toEqual(['label 0', 'label 3'])
  })

  it('gives a compiled hook its own cache, which keeps the identity of what it returns', async () => {
    log.length = 0
    const { c } = await mount(<Pairs />)
    await act(async () => handles.setPair([1, 2, 1]))
    await act(async () => handles.setPair([2, 1, 2]))
    expect(c.textContent).toBe('3 2')
    expect(log).toEqual(['pair 3'])
    await act(async () => handles.setPair([2, 2, 2]))
    expect(c.textContent).toBe('4 2')
    expect(log).toEqual(['pair 3', 'pair 4'])
  })

  it('renders again when a context that it reads changes', async () => {
    const { c, render } = await mount(
      <Theme value="light">
        <Themed suffix="!" />
      </Theme>,
    )
    expect(c.textContent).toBe('light!')
    await render(
      <Theme value="dark">
        <Themed suffix="!" />
      </Theme>,
    )
    expect(c.textContent).toBe('dark!')
  })

  it('does not keep what a render that was not committed wrote into the cache', async () => {
    log.length = 0
    const d = deferred<string>()
    function Reader({ value }: { value: number }) {
      'use no memo'
      return <>{value === 2 ? use(d.promise) : 'ready'}</>
    }
    function Screen() {
      const [value, setValue] = useState(1)
      const [extra, setExtra] = useState(0)
      const [, start] = useTransition()
      expose('go', () => start(() => setValue(2)))
      expose('bump', () => setExtra((x) => x + 1))
      const item = { value }
      useEffect(() => record(`item ${item.value}`), [item])
      return (
        <div>
          {extra} <Reader value={item.value} />
        </div>
      )
    }
    const { c } = await mount(
      <Suspense fallback="loading">
        <Screen />
      </Suspense>,
    )
    expect(log).toEqual(['item 1'])
    // The transition renders `value` 2 and suspends, so the old screen stays.
    await act(async () => handles.go())
    expect(c.textContent).toBe('0 ready')
    // An urgent update renders from what is on the screen, where `item` has not changed.
    await act(async () => handles.bump())
    expect(c.textContent).toBe('1 ready')
    expect(log).toEqual(['item 1'])
    await act(async () => d.resolve('done'))
    expect(c.textContent).toBe('1 done')
    expect(log).toEqual(['item 1', 'item 2'])
  })

  it('shares the cache between the two calls of a StrictMode', async () => {
    log.length = 0
    const { c } = await mount(
      <StrictMode>
        <Counter step={1} />
      </StrictMode>,
    )
    expect(c.textContent).toBe('#0')
    expect(log).toEqual(['label 0'])
    await click(c.querySelector('button'))
    expect(c.textContent).toBe('#1')
    expect(log).toEqual(['label 0', 'label 1'])
  })

  it('renders on the server', () => {
    const Page = ({ children }: { children: ReactNode }) => {
      'use no memo'
      return <main>{children}</main>
    }
    expect(
      renderToString(
        <Page>
          <Themed suffix="?" />
          <Counter step={1} />
        </Page>,
      ),
    ).toBe('<main><span>light?</span><button>#0</button></main>')
  })
})
