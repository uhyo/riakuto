// The application driven by scripts/browser.mjs in a real browser, once on React and once on
// riakuto/compat. It covers what jsdom cannot show: a browser runs microtasks between the
// listeners of an event, and it moves the caret when a value is written.
import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'

declare global {
  interface Window {
    report: Record<string, unknown>
  }
}
window.report = {}
const valueOf = (e: { target: EventTarget }) => (e.target as HTMLInputElement | HTMLSelectElement).value
let renders = 0

function Batching() {
  const [a, setA] = useState(0)
  const [b, setB] = useState(0)
  const [k, setK] = useState(0)
  renders++
  const text = () => document.getElementById('batch')!.textContent
  return (
    <div
      onClickCapture={() => setK(k + 1)}
      onClick={() => {
        // The button's handler has run, but its update is not on screen yet. The capture handler's is.
        window.report.parentSaw = text()
        window.report.rendersInBetween = renders
        setB(b + 1)
      }}
    >
      <button id="batch" onClick={() => setA(a + 1)}>
        {a},{b},{k}
      </button>
    </div>
  )
}

/** A listener that is not ours stops the event between two of our handlers. */
function Stopped() {
  const [n, set] = useState(0)
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const stop = (e: Event) => e.stopPropagation()
    const span = ref.current!
    span.addEventListener('click', stop)
    return () => span.removeEventListener('click', stop)
  }, [])
  return (
    <div onClick={() => set(100)}>
      <span ref={ref}>
        <button id="stopped" onClick={() => set(n + 1)}>
          {n}
        </button>
      </span>
    </div>
  )
}

function Controls() {
  const [text, setText] = useState('abcd')
  const [n, setN] = useState(1)
  const [delegated, setDelegated] = useState('')
  const [choice, setChoice] = useState('a')
  return (
    <>
      <input id="caret" value={text} onChange={(e) => setText(e.target.value)} />
      <input id="locked" value="fixed" readOnly={false} />
      <input id="number" type="number" value={n} onChange={(e) => setN(Number(e.target.value))} />
      <form onChange={(e) => setDelegated(valueOf(e))}>
        <input id="delegated" value={delegated} />
      </form>
      <form id="radios">
        {['a', 'b'].map((x) => (
          <input key={x} id={'radio-' + x} type="radio" name="g" checked={x === 'a'} onChange={() => {}} />
        ))}
      </form>
      <select id="select-locked" value="a" onChange={() => {}}>
        <option value="a">A</option>
        <option value="b">B</option>
      </select>
      <div onChange={(e) => setChoice(valueOf(e))}>
        <select id="select-delegated" value={choice}>
          <option value="a">A</option>
          <option value="b">B</option>
        </select>
      </div>
      <p id="state">{JSON.stringify({ text, n, delegated, choice })}</p>
    </>
  )
}

createRoot(document.getElementById('root')!).render(
  <>
    <Batching />
    <Stopped />
    <Controls />
  </>,
)
window.report.renders = () => renders
