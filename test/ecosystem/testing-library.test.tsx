// React Testing Library: `render`, `fireEvent`, `rerender` and `renderHook` rely on a synchronous
// `act`; `findBy*`, `waitFor` and user-event rely on the awaited one.
import { Suspense, use, useEffect, useReducer, useState } from 'react'
import { createPortal } from 'react-dom'
import { cleanup, fireEvent, render, renderHook, screen, waitFor, within, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'

afterEach(cleanup)

function Counter({ step = 1 }: { step?: number }) {
  const [n, setN] = useState(0)
  return <button onClick={() => setN(n + step)}>count {n}</button>
}

it('render and fireEvent are synchronous', () => {
  const { container } = render(<Counter />)
  const button = screen.getByRole('button')
  expect(button.textContent).toBe('count 0')
  fireEvent.click(button)
  expect(button.textContent).toBe('count 1')
  expect(container.innerHTML).toBe('<button>count 1</button>')
})

it('rerender keeps state, unmount runs cleanups', () => {
  const cleanups = vi.fn()
  function App({ step }: { step: number }) {
    useEffect(() => cleanups, [])
    return <Counter step={step} />
  }
  const { rerender, unmount, container } = render(<App step={1} />)
  fireEvent.click(screen.getByRole('button'))
  rerender(<App step={10} />)
  fireEvent.click(screen.getByRole('button'))
  expect(screen.getByRole('button').textContent).toBe('count 11')
  unmount()
  expect(cleanups).toHaveBeenCalledTimes(1)
  expect(container.innerHTML).toBe('')
})

it('effects have run when render returns', () => {
  function App() {
    const [text, setText] = useState('before')
    useEffect(() => setText('after'), [])
    return <p>{text}</p>
  }
  render(<App />)
  expect(screen.getByText('after')).toBeTruthy()
})

it('wrapper, baseElement and portals', () => {
  function Modal() {
    return createPortal(<div role="dialog">in a portal</div>, document.body)
  }
  const { baseElement } = render(<Modal />, { wrapper: ({ children }) => <section>{children}</section> })
  expect(within(baseElement).getByRole('dialog').textContent).toBe('in a portal')
  expect(baseElement.querySelector('section')).toBeTruthy()
})

it('fireEvent.change on a controlled input', () => {
  function Form() {
    const [value, setValue] = useState('')
    return (
      <label>
        Name
        <input value={value} onChange={(e) => setValue(e.target.value.toUpperCase())} />
      </label>
    )
  }
  render(<Form />)
  const input = screen.getByLabelText('Name') as HTMLInputElement
  fireEvent.change(input, { target: { value: 'abc' } })
  expect(input.value).toBe('ABC')
})

it('renderHook with act and rerender', () => {
  const { result, rerender } = renderHook(({ by }: { by: number }) => useReducer((n: number) => n + by, 0), { initialProps: { by: 1 } })
  expect(result.current[0]).toBe(0)
  act(() => result.current[1]())
  expect(result.current[0]).toBe(1)
  rerender({ by: 5 })
  act(() => result.current[1]())
  expect(result.current[0]).toBe(6)
})

it('findBy and waitFor see async updates', async () => {
  function Late() {
    const [text, setText] = useState('loading')
    useEffect(() => {
      const t = setTimeout(() => setText('loaded'), 10)
      return () => clearTimeout(t)
    }, [])
    return <p>{text}</p>
  }
  render(<Late />)
  expect(screen.getByText('loading')).toBeTruthy()
  expect(await screen.findByText('loaded')).toBeTruthy()
  await waitFor(() => expect(screen.queryByText('loading')).toBeNull())
})

it('Suspense with findBy', async () => {
  // Resolved by hand once the fallback has been seen: a timer could fire before `act` returns on a
  // slow machine, and then both React and riakuto would already show the data.
  let resolve!: (value: string) => void
  const data = new Promise<string>((r) => (resolve = r))
  function Show() {
    return <p>{use(data)}</p>
  }
  await act(async () => {
    render(
      <Suspense fallback={<p>waiting</p>}>
        <Show />
      </Suspense>,
    )
  })
  expect(screen.getByText('waiting')).toBeTruthy()
  setTimeout(() => resolve('data'), 10)
  expect(await screen.findByText('data')).toBeTruthy()
})

it('user-event clicks and types', async () => {
  function Form() {
    const [value, setValue] = useState('')
    const [sent, setSent] = useState<string | null>(null)
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault()
          setSent(value)
        }}
      >
        <input aria-label="name" value={value} onChange={(e) => setValue(e.target.value)} />
        <button>send</button>
        {sent !== null && <output>sent {sent}</output>}
      </form>
    )
  }
  const user = userEvent.setup()
  render(<Form />)
  await user.type(screen.getByLabelText('name'), 'riakuto')
  expect((screen.getByLabelText('name') as HTMLInputElement).value).toBe('riakuto')
  await user.click(screen.getByRole('button'))
  expect(screen.getByRole('status').textContent).toBe('sent riakuto')
})

it('works with fake timers', async () => {
  vi.useFakeTimers()
  try {
    function Late() {
      const [text, setText] = useState('loading')
      useEffect(() => {
        const t = setTimeout(() => setText('loaded'), 1000)
        return () => clearTimeout(t)
      }, [])
      return <p>{text}</p>
    }
    render(<Late />)
    act(() => void vi.advanceTimersByTime(1000))
    expect(screen.getByText('loaded')).toBeTruthy()
  } finally {
    vi.useRealTimers()
  }
})
