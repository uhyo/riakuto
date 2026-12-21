// Which update interrupts a transition that is being rendered, checked against React and riakuto/compat alike.
import { memo, startTransition, useState } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it } from 'vitest'

const g = globalThis as any
beforeEach(() => (g.IS_REACT_ACT_ENVIRONMENT = false))
afterEach(() => (g.IS_REACT_ACT_ENVIRONMENT = true))

const busy = (ms: number) => {
  const end = performance.now() + ms
  while (performance.now() < end);
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function setup() {
  let setN: any, setText: any
  const seen: string[] = []
  const Slow = memo(({ n }: { n: number }) => {
    busy(1)
    return <i>{n}</i>
  })
  function App() {
    const [n, sn] = useState(0)
    const [text, st] = useState('a')
    setN = sn
    setText = st
    seen.push(text + n)
    return (
      <div>
        <p>{text}</p>
        {Array.from({ length: 100 }, (_, i) => <Slow key={i} n={n} />)}
      </div>
    )
  }
  const c = document.createElement('div')
  document.body.append(c)
  const root = createRoot(c)
  flushSync(() => root.render(<App />))
  startTransition(() => setN(1))
  // Rendering in the background, nothing of it committed yet.
  await wait(30)
  expect(c.querySelector('i')!.textContent).toBe('0')
  const done = async () => {
    for (let i = 0; i < 100 && !(c.querySelector('p')!.textContent === 'b' && c.querySelector('i')!.textContent === '1'); i++) await wait(10)
    flushSync(() => root.unmount())
    c.remove()
  }
  return { seen, setText, done }
}

it('an update that no event made waits for the transition that is being rendered', async () => {
  const { seen, setText, done } = await setup()
  setText('b')
  await done()
  expect(seen).toEqual(['a0', 'a1', 'b1'])
})

it('an update of an event interrupts the transition, which is rendered again', async () => {
  const { seen, setText, done } = await setup()
  flushSync(() => setText('b'))
  await done()
  expect(seen).toEqual(['a0', 'a1', 'b0', 'b1'])
})
