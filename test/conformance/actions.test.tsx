import { startTransition, useActionState, useOptimistic, useState, useTransition } from 'react'
import { useFormStatus } from 'react-dom'
import { describe, expect, it } from 'vitest'
import { act, click, deferred, mount } from './util'

describe('transitions', () => {
  it('a synchronous transition is applied and leaves isPending false', async () => {
    const seen: boolean[] = []
    function App() {
      const [n, set] = useState(0)
      const [pending, start] = useTransition()
      seen.push(pending)
      return <button onClick={() => start(() => set(n + 1))}>{n}</button>
    }
    const { c } = await mount(<App />)
    await click(c.querySelector('button'))
    expect(c.textContent).toBe('1')
    expect(seen[seen.length - 1]).toBe(false)
    expect(seen).toContain(true)
  })

  it('an urgent update is not held back by a pending transition and both end up applied', async () => {
    let setA!: (n: number) => void
    let setB!: (n: number) => void
    function App() {
      const [a, sa] = useState(0)
      const [b, sb] = useState(0)
      setA = sa
      setB = sb
      return (
        <p>
          {a},{b}
        </p>
      )
    }
    const { c } = await mount(<App />)
    await act(async () => {
      startTransition(() => setA(1))
      setB(1)
    })
    expect(c.textContent).toBe('1,1')
  })

  it('rebases updates: an urgent update is not lost when an earlier transition lands', async () => {
    let set!: (f: (s: string) => string) => void
    const seen: string[] = []
    function App() {
      const [s, st] = useState('')
      set = st
      seen.push(s)
      return <p>{s}</p>
    }
    const { c } = await mount(<App />)
    await act(async () => {
      startTransition(() => set((s) => s + 'A'))
      set((s) => s + 'B')
    })
    expect(c.textContent).toBe('AB')
    expect(seen).toEqual(['', 'B', 'AB'])
  })

  it('isPending stays true for the whole async action', async () => {
    const d = deferred()
    function App() {
      const [n, set] = useState(0)
      const [pending, start] = useTransition()
      return (
        <button
          onClick={() =>
            start(async () => {
              await d.promise
              startTransition(() => set(1))
            })
          }
        >
          {pending ? 'pending' : 'idle'} {n}
        </button>
      )
    }
    const { c } = await mount(<App />)
    await click(c.querySelector('button'))
    expect(c.textContent).toBe('pending 0')
    await act(async () => d.resolve())
    expect(c.textContent).toBe('idle 1')
  })
})

describe('useOptimistic', () => {
  it('shows the optimistic value during the action and the real one after', async () => {
    const d = deferred()
    function App() {
      const [saved, setSaved] = useState('old')
      const [shown, setShown] = useOptimistic(saved)
      return (
        <button
          onClick={() =>
            startTransition(async () => {
              setShown('new?')
              await d.promise
              startTransition(() => setSaved('new'))
            })
          }
        >
          {shown}
        </button>
      )
    }
    const { c } = await mount(<App />)
    await click(c.querySelector('button'))
    expect(c.textContent).toBe('new?')
    await act(async () => d.resolve())
    expect(c.textContent).toBe('new')
  })

  it('reverts when the action does not change the real state', async () => {
    const d = deferred()
    function App() {
      const [list, add] = useOptimistic(['a'], (s: string[], x: string) => [...s, x])
      return (
        <button
          onClick={() =>
            startTransition(async () => {
              add('b')
              await d.promise
            })
          }
        >
          {list.join()}
        </button>
      )
    }
    const { c } = await mount(<App />)
    await click(c.querySelector('button'))
    expect(c.textContent).toBe('a,b')
    await act(async () => d.resolve())
    expect(c.textContent).toBe('a')
  })
})

describe('useActionState and forms', () => {
  it('feeds each result into the next call and reports pending', async () => {
    const gates = [deferred(), deferred()]
    let calls = 0
    function App() {
      const [state, run, pending] = useActionState(async (prev: number, by: number) => {
        await gates[calls++].promise
        return prev + by
      }, 0)
      return (
        <button onClick={() => startTransition(() => run(5))}>
          {state} {pending ? 'pending' : 'idle'}
        </button>
      )
    }
    const { c } = await mount(<App />)
    await click(c.querySelector('button'))
    await click(c.querySelector('button'))
    expect(c.textContent).toBe('0 pending')
    await act(async () => gates[0].resolve())
    expect(c.textContent).toBe('0 pending')
    await act(async () => gates[1].resolve())
    expect(c.textContent).toBe('10 idle')
  })

  it('runs a form action with the form data, reports status and resets the form', async () => {
    const d = deferred()
    const seen: unknown[] = []
    function Status() {
      const { pending, data } = useFormStatus()
      return <u>{pending ? 'sending ' + data!.get('name') : 'idle'}</u>
    }
    function App() {
      return (
        <form
          action={async (data: FormData) => {
            seen.push(data.get('name'))
            await d.promise
          }}
        >
          <input name="name" defaultValue="" />
          <Status />
          <button>send</button>
        </form>
      )
    }
    const { c } = await mount(<App />)
    const input = c.querySelector('input')!
    input.value = 'riakuto'
    await click(c.querySelector('button'))
    expect(seen).toEqual(['riakuto'])
    expect(c.querySelector('u')!.textContent).toBe('sending riakuto')
    await act(async () => d.resolve())
    expect(c.querySelector('u')!.textContent).toBe('idle')
    expect(input.value).toBe('')
  })

  it('uses useActionState as a form action, and formAction on the submitter', async () => {
    const log: string[] = []
    function App() {
      const [msg, action] = useActionState(async (_prev: string, data: FormData) => 'hello ' + data.get('who'), 'none')
      return (
        <form action={action}>
          <input name="who" defaultValue="world" />
          <p>{msg}</p>
          <button id="main">go</button>
          <button id="alt" formAction={() => void log.push('alt')}>
            alt
          </button>
        </form>
      )
    }
    const { c } = await mount(<App />)
    await click(c.querySelector('#alt'))
    expect(log).toEqual(['alt'])
    expect(c.querySelector('p')!.textContent).toBe('none')
    await click(c.querySelector('#main'))
    expect(c.querySelector('p')!.textContent).toBe('hello world')
  })
})
