// `riakuto/compiler-runtime`, which code compiled by React Compiler imports (with `react/compiler-runtime`
// aliased to it). Written here as the compiler writes it; test/conformance/compiler.test.tsx runs the
// compiler itself.
import { expect, test } from 'vitest'
import { act, useState } from 'riakuto'
import { c } from 'riakuto/compiler-runtime'
import { mount } from './util'

const EMPTY = Symbol.for('react.memo_cache_sentinel')

test('each slot holds the sentinel until the component writes it, and keeps what it wrote', async () => {
  const seen: unknown[][] = []
  const made: object[] = []
  let set: (n: number) => void = () => {}
  function App() {
    const $ = c(2)
    const [n, setN] = useState(0)
    set = setN
    seen.push([...$])
    let t0
    if ($[0] === EMPTY) {
      t0 = { made: n }
      $[0] = t0
    } else t0 = $[0]
    $[1] = n
    made.push(t0)
    return <p>{t0.made}</p>
  }
  const { c: container } = await mount(<App />)
  expect(seen[0]).toEqual([EMPTY, EMPTY])
  await act(() => set(1))
  expect(container.innerHTML).toBe('<p>0</p>')
  expect(seen[1]).toEqual([{ made: 0 }, 0])
  expect(made[1]).toBe(made[0])
})

test('the passes of one render share what they write', async () => {
  const passes: unknown[] = []
  function App() {
    const $ = c(1)
    const [n, setN] = useState(0)
    passes.push($[0])
    if ($[0] === EMPTY) $[0] = 'written'
    if (n === 0) setN(1)
    return <p>{n}</p>
  }
  const { c: container } = await mount(<App />)
  expect(container.innerHTML).toBe('<p>1</p>')
  expect(passes).toEqual([EMPTY, 'written'])
})

test('two caches of one component (a compiled hook, then the component) are kept apart', async () => {
  let set: (n: number) => void = () => {}
  const useLabel = (n: number) => {
    const $ = c(2)
    if ($[0] !== n) {
      $[0] = n
      $[1] = `#${n}`
    }
    return $[1] as string
  }
  function App() {
    const [n, setN] = useState(1)
    set = setN
    const label = useLabel(n)
    const $ = c(2)
    if ($[0] !== label) {
      $[0] = label
      $[1] = <b>{label}</b>
    }
    return $[1]
  }
  const { c: container } = await mount(<App />)
  const b = container.querySelector('b')
  expect(container.innerHTML).toBe('<b>#1</b>')
  await act(() => set(2))
  expect(container.innerHTML).toBe('<b>#2</b>')
  expect(container.querySelector('b')).toBe(b)
})
