import { expect, test, vi } from 'vitest'
import { act, ErrorBoundary, startTransition, useActionState, useFormStatus, useOptimistic, useState, useTransition } from 'riakuto'
import { click, deferred, mount, tick } from './util'

test('async transition: isPending stays true and state is held until the action finishes', async () => {
  const d = deferred()
  let go: any
  function App() {
    const [n, setN] = useState(0)
    const [pending, start] = useTransition()
    go = () => start(async () => {
      setN(1)
      await d.promise
      startTransition(() => setN(2))
    })
    return <p>{n}{pending ? ' pending' : ''}</p>
  }
  const { c } = await mount(<App />)
  await act(() => go())
  expect(c.textContent).toBe('0 pending')
  await act(() => d.resolve())
  expect(c.textContent).toBe('2')
})

test('useOptimistic shows the optimistic value until the action settles', async () => {
  const d = deferred()
  let send: any
  function App() {
    const [messages, setMessages] = useState(['a'])
    const [optimistic, add] = useOptimistic(messages, (s: string[], m: string) => [...s, m + '?'])
    send = (m: string) => startTransition(async () => {
      add(m)
      await d.promise
      startTransition(() => setMessages((s) => [...s, m]))
    })
    return <p>{optimistic.join(',')}</p>
  }
  const { c } = await mount(<App />)
  await act(() => send('b'))
  expect(c.textContent).toBe('a,b?')
  await act(() => d.resolve())
  expect(c.textContent).toBe('a,b')
})

test('useOptimistic reverts when the action fails', async () => {
  const d = deferred()
  let like: any
  function App() {
    const [liked] = useState(false)
    const [optimistic, set] = useOptimistic(liked)
    const [, start] = useTransition()
    like = () => start(async () => { set(true); await d.promise })
    return <p>{String(optimistic)}</p>
  }
  const { c } = await mount(<ErrorBoundary fallback={(e) => 'error: ' + (e as Error).message}><App /></ErrorBoundary>)
  await act(() => like())
  expect(c.textContent).toBe('true')
  await act(() => d.reject(new Error('failed')))
  expect(c.textContent).toBe('error: failed')
})

test('useActionState queues calls and exposes pending', async () => {
  const gates = [deferred(), deferred()]
  let i = 0
  let run: any
  function App() {
    const [state, dispatch, pending] = useActionState(async (prev: number, add: number) => {
      await gates[i++].promise
      return prev + add
    }, 0)
    run = dispatch
    return <p>{state}{pending ? ' pending' : ''}</p>
  }
  const { c } = await mount(<App />)
  // As in React, isPending is only set for calls in a transition, as a form's action is.
  await act(() => startTransition(() => { run(1); run(10) }))
  expect(c.textContent).toBe('0 pending')
  await act(() => gates[0].resolve())
  expect(c.textContent).toBe('0 pending')
  await act(() => gates[1].resolve())
  expect(c.textContent).toBe('11')
})

test('form actions, useFormStatus and formAction', async () => {
  const d = deferred()
  const calls: string[] = []
  function Status() {
    const { pending, data } = useFormStatus()
    return <span>{pending ? 'sending ' + data!.get('name') : 'idle'}</span>
  }
  function App() {
    return (
      <form action={async (data: FormData) => { calls.push('save ' + data.get('name')); await d.promise }}>
        <input name="name" defaultValue="x" />
        <Status />
        <button id="save">save</button>
        <button id="other" formAction={() => { calls.push('other') }}>other</button>
      </form>
    )
  }
  const { c } = await mount(<App />)
  const input = c.querySelector('input')!
  input.value = 'bob'
  await act(() => c.querySelector<HTMLButtonElement>('#other')!.click())
  expect(calls).toEqual(['other'])
  input.value = 'bob'
  await act(() => c.querySelector<HTMLButtonElement>('#save')!.click())
  expect(calls).toEqual(['other', 'save bob'])
  expect(c.querySelector('span')!.textContent).toBe('sending bob')
  await act(() => d.resolve())
  expect(c.querySelector('span')!.textContent).toBe('idle')
  expect(input.value).toBe('x')
})

test('a form is idle again when its action fails, and runs the next one', async () => {
  const reported: string[] = []
  const onError = (e: ErrorEvent) => {
    reported.push(e.message)
    e.preventDefault()
  }
  window.addEventListener('error', onError)
  const error = vi.spyOn(console, 'error').mockImplementation((e) => void reported.push(String(e)))
  try {
    const gates = [deferred(), deferred()]
    let calls = 0
    function Status() {
      return <span>{useFormStatus().pending ? 'pending' : 'idle'}</span>
    }
    const { c } = await mount(
      <form action={() => gates[calls++].promise}>
        <Status />
        <button>go</button>
      </form>,
    )
    await click(c.querySelector('button'))
    expect(c.querySelector('span')!.textContent).toBe('pending')
    await act(() => gates[0].reject(new Error('failed')))
    expect(c.querySelector('span')!.textContent).toBe('idle')
    expect(reported.join()).toContain('failed')
    await click(c.querySelector('button'))
    expect(c.querySelector('span')!.textContent).toBe('pending')
    await act(() => gates[1].resolve())
    expect(c.querySelector('span')!.textContent).toBe('idle')
    expect(calls).toBe(2)
  } finally {
    window.removeEventListener('error', onError)
    error.mockRestore()
  }
})

test('a form outside of which useFormStatus is called tells nothing, and one without a function runs none', async () => {
  const sent: string[] = []
  function Status() {
    return <span>{useFormStatus().pending ? 'pending' : 'idle'}</span>
  }
  const { c } = await mount(
    <div>
      <Status />
      <form action="/go" onSubmit={(e) => { sent.push('submit'); e.preventDefault() }}>
        <Status />
        <button>go</button>
      </form>
    </div>,
  )
  await click(c.querySelector('button'))
  expect(sent).toEqual(['submit'])
  expect([...c.querySelectorAll('span')].map((s) => s.textContent)).toEqual(['idle', 'idle'])
  expect(c.querySelector('form')!.getAttribute('action')).toBe('/go')
})

test('useActionState as a form action', async () => {
  function App() {
    const [count, action, pending] = useActionState(async (prev: number, data: FormData) => {
      await tick()
      return prev + Number(data.get('by'))
    }, 0)
    return <form action={action}><input name="by" defaultValue="2" /><button>{count}{pending ? '…' : ''}</button></form>
  }
  const { c } = await mount(<App />)
  c.querySelector('button')!.click()
  await Promise.resolve()
  expect(c.querySelector('button')!.textContent).toBe('0…')
  await act()
  expect(c.querySelector('button')!.textContent).toBe('2')
})
