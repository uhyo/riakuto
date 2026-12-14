import { Activity, startTransition, useActionState, useOptimistic, useState, useTransition } from 'react'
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

  it('keeps an initial state that is a function as it is', async () => {
    const initial = () => 'called'
    let seen: unknown
    function App() {
      const [state] = useActionState(async (s: any) => s, initial)
      seen = state
      return null
    }
    await mount(<App />)
    expect(seen).toBe(initial)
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

  it('gives the status of a form to what is inside of it only, and runs no action for a submit that onSubmit prevents', async () => {
    const d = deferred()
    const ran: string[] = []
    function Status({ id }: { id: string }) {
      const { pending, method, action } = useFormStatus()
      return <u id={id}>{pending ? `pending ${method} ${typeof action}` : 'idle'}</u>
    }
    const text = (c: Element) => [...c.querySelectorAll('u')].map((u) => u.textContent)
    function App() {
      return (
        <div>
          <Status id="out" />
          <form
            action={async () => {
              ran.push('a')
              await d.promise
            }}
          >
            <p>
              <Status id="in-a" />
            </p>
            <button id="a">a</button>
          </form>
          <form onSubmit={(e) => e.preventDefault()} action={() => void ran.push('b')}>
            <Status id="in-b" />
            <button id="b">b</button>
          </form>
          <form onSubmit={() => void ran.push('c: onSubmit')} action={() => void ran.push('c: action')}>
            <button id="c">c</button>
          </form>
        </div>
      )
    }
    const { c } = await mount(<App />)
    expect(text(c)).toEqual(['idle', 'idle', 'idle'])
    await click(c.querySelector('#a'))
    expect(ran).toEqual(['a'])
    expect(text(c)).toEqual(['idle', 'pending get function', 'idle'])
    await click(c.querySelector('#b'))
    expect(ran).toEqual(['a'])
    await click(c.querySelector('#c'))
    expect(ran).toEqual(['a', 'c: onSubmit', 'c: action'])
    expect(text(c)).toEqual(['idle', 'pending get function', 'idle'])
    await act(async () => d.resolve())
    expect(text(c)).toEqual(['idle', 'idle', 'idle'])
  })

  it('tells the status to what is mounted while the action runs', async () => {
    const d = deferred()
    const log: string[] = []
    function Status({ late }: { late?: boolean }) {
      const state = useFormStatus().pending ? 'pending' : 'idle'
      if (late) log.push(state)
      return <u>{state}</u>
    }
    function App() {
      const [more, setMore] = useState(false)
      return (
        <form action={() => d.promise}>
          <Status />
          {more && <Status late />}
          <button id="send">send</button>
          <button id="more" type="button" onClick={() => setMore(true)}>
            more
          </button>
        </form>
      )
    }
    const text = (c: Element) => [...c.querySelectorAll('u')].map((u) => u.textContent)
    const { c } = await mount(<App />)
    await click(c.querySelector('#send'))
    expect(text(c)).toEqual(['pending'])
    await click(c.querySelector('#more'))
    expect(text(c)).toEqual(['pending', 'pending'])
    // From its first render on.
    expect(new Set(log)).toEqual(new Set(['pending']))
    await act(async () => d.resolve())
    expect(text(c)).toEqual(['idle', 'idle'])
  })

  it('tells the status to what was hidden when the action started', async () => {
    const d = deferred()
    function Status() {
      return <u>{useFormStatus().pending ? 'pending' : 'idle'}</u>
    }
    function App() {
      const [shown, setShown] = useState(false)
      return (
        <form action={() => d.promise}>
          <Activity mode={shown ? 'visible' : 'hidden'}>
            <Status />
          </Activity>
          <button id="send">send</button>
          <button id="show" type="button" onClick={() => setShown(true)}>
            show
          </button>
        </form>
      )
    }
    const { c } = await mount(<App />)
    await click(c.querySelector('#send'))
    await click(c.querySelector('#show'))
    expect(c.querySelector('u')!.textContent).toBe('pending')
    await act(async () => d.resolve())
    expect(c.querySelector('u')!.textContent).toBe('idle')
  })

  it('shows a form as pending right away when a transition submits it', async () => {
    const d = deferred()
    function Status() {
      return <u>{useFormStatus().pending ? 'pending' : 'idle'}</u>
    }
    const { c } = await mount(
      <form action={() => d.promise}>
        <Status />
      </form>,
    )
    await act(async () => startTransition(() => c.querySelector('form')!.requestSubmit()))
    expect(c.querySelector('u')!.textContent).toBe('pending')
    await act(async () => d.resolve())
    expect(c.querySelector('u')!.textContent).toBe('idle')
  })

  it('shows the form as idle in the render that shows what its action did', async () => {
    const d = deferred()
    const log: string[] = []
    function Row({ msg }: { msg: string }) {
      const { pending } = useFormStatus()
      log.push(msg + (pending ? ' pending' : ' idle'))
      return (
        <p>
          {msg} {pending ? 'pending' : 'idle'}
        </p>
      )
    }
    function App() {
      const [msg, action] = useActionState(async () => {
        await d.promise
        return 'done'
      }, 'none')
      return (
        <form action={action}>
          <Row msg={msg} />
          <button>go</button>
        </form>
      )
    }
    const { c } = await mount(<App />)
    await click(c.querySelector('button'))
    expect(c.querySelector('p')!.textContent).toBe('none pending')
    await act(async () => d.resolve())
    expect(c.querySelector('p')!.textContent).toBe('done idle')
    // Never what was before the action without it being pending again, nor its result while pending.
    expect(new Set(log.slice(log.indexOf('none pending')))).toEqual(new Set(['none pending', 'done idle']))
  })

  it('keeps the status of the last submit until every action of the form is done', async () => {
    const gates = [deferred(), deferred()]
    let calls = 0
    function Status() {
      const { pending, data } = useFormStatus()
      return <u>{pending ? 'sending ' + data!.get('name') : 'idle'}</u>
    }
    function App() {
      return (
        <form action={() => gates[calls++].promise}>
          <input name="name" defaultValue="" />
          <Status />
          <button>send</button>
        </form>
      )
    }
    const { c } = await mount(<App />)
    const input = c.querySelector('input')!
    input.value = 'one'
    await click(c.querySelector('button'))
    expect(c.querySelector('u')!.textContent).toBe('sending one')
    input.value = 'two'
    await click(c.querySelector('button'))
    expect(c.querySelector('u')!.textContent).toBe('sending two')
    await act(async () => gates[0].resolve())
    expect(c.querySelector('u')!.textContent).toBe('sending two')
    await act(async () => gates[1].resolve())
    expect(c.querySelector('u')!.textContent).toBe('idle')
  })

  it('takes an action that changes: from an address to a function and back', async () => {
    const ran: string[] = []
    const App = ({ fn }: { fn: boolean }) => (
      <form action={fn ? () => void ran.push('ran') : '/somewhere'} onSubmit={(e) => fn || e.preventDefault()}>
        <button>go</button>
      </form>
    )
    const { c, render } = await mount(<App fn={false} />)
    const form = c.querySelector('form')!
    expect(form.getAttribute('action')).toBe('/somewhere')
    await render(<App fn />)
    expect(form.getAttribute('action')).not.toBe('/somewhere')
    await click(c.querySelector('button'))
    expect(ran).toEqual(['ran'])
    await render(<App fn={false} />)
    expect(form.getAttribute('action')).toBe('/somewhere')
    await click(c.querySelector('button'))
    expect(ran).toEqual(['ran'])
  })
})
