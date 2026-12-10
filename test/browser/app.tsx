// The application driven by scripts/browser.mjs in a real browser, once on React and once on
// riakuto/compat. It covers what jsdom cannot show: a browser runs microtasks between the
// listeners of an event, it moves the caret when a value is written, and it has view transitions.
import { ViewTransition, startTransition, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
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

/** The same through a portal: the button is in the body, its React parent is not on its DOM path. */
function PortalBatching() {
  const [a, setA] = useState(0)
  const [b, setB] = useState(0)
  const [k, setK] = useState(0)
  const [enters, setEnters] = useState(0)
  renders++
  return (
    <div
      onClickCapture={() => setK(k + 1)}
      onClick={(e) => {
        window.report.portalParentSaw = document.getElementById('portal')!.textContent
        window.report.portalRendersInBetween = renders
        window.report.portalCurrentTarget = e.currentTarget.tagName
        setB(b + 1)
      }}
      onFocus={() => setEnters(enters + 1)}
    >
      {createPortal(
        <button id="portal" onClick={() => setA(a + 1)}>
          {a},{b},{k},{enters}
        </button>,
        document.body,
      )}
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

/** What the browser animates right now, by the name of the pseudo-element. */
const pictures = () => [
  ...new Set(
    document
      .getAnimations()
      .map((a) => (a.effect as KeyframeEffect).pseudoElement || '')
      .filter((p) => /-(old|new)\(vt-/.test(p)),
  ),
].sort()
const nameOf = (id: string) => (document.getElementById(id)!.style as any).viewTransitionName

/** A transition that changes one <ViewTransition>, leaves one as it is, and adds or removes one. */
function Transitions() {
  const [n, setN] = useState(0)
  return (
    <div>
      <button id="vt-go" onClick={() => startTransition(() => setN(n + 1))}>
        go
      </button>
      <ViewTransition
        name="vt-count"
        onUpdate={() => {
          // The animations are about to start: what has a picture, and what still has its name.
          window.report.vt = {
            pictures: pictures(),
            names: ['vt-count', 'vt-same'].map(nameOf),
            page: document.documentElement.style.viewTransitionName,
            text: document.getElementById('vt-count')!.textContent,
          }
        }}
      >
        <p id="vt-count">{n}</p>
      </ViewTransition>
      <ViewTransition name="vt-same">
        <p id="vt-same">same</p>
      </ViewTransition>
      {n % 2 === 1 && (
        <ViewTransition name="vt-new" onEnter={() => void (window.report.vtEntered = true)} onExit={() => void (window.report.vtExited = true)}>
          <p id="vt-new">new</p>
        </ViewTransition>
      )}
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <>
    <Batching />
    <PortalBatching />
    <Stopped />
    <Controls />
    <Transitions />
  </>,
)
window.report.renders = () => renders
