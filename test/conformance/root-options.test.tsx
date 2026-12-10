// The options of createRoot and hydrateRoot: where errors are told, and the prefix of the ids.
import { Component, Suspense, useEffect, useId, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { createRoot, hydrateRoot, type Root } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from './util'

const roots: { root: Root; c: HTMLElement }[] = []
const container = (html = '') => {
  const c = document.createElement('div')
  document.body.append(c)
  c.innerHTML = html
  return c
}
afterEach(async () => {
  for (const { root, c } of roots.splice(0)) {
    await act(async () => root.unmount())
    c.remove()
  }
  vi.restoreAllMocks()
})

type Options = NonNullable<Parameters<typeof hydrateRoot>[2]>
async function render(element: ReactNode, options?: Options) {
  const c = container()
  const root = createRoot(c, options)
  roots.push({ root, c })
  await act(async () => root.render(element))
  return c
}
async function hydrate(server: ReactNode, client: ReactNode, options?: Options) {
  const c = container(renderToString(server))
  let root!: Root
  await act(async () => {
    root = hydrateRoot(c, client, options)
  })
  roots.push({ root, c })
  return c
}

/** The names in a component stack, from the inside out. */
const names = (stack?: string | null) =>
  (stack || '')
    .trim()
    .split('\n')
    .map((line) => line.trim().split(' ')[1])

const log: string[] = []
beforeEach(() => void (log.length = 0))

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(error: Error) {
    log.push('componentDidCatch ' + error.message)
  }
  render() {
    return this.state.failed ? 'caught' : this.props.children
  }
}
function Boom({ message }: { message: string }): ReactNode {
  throw Error(message)
}
function EffectBoom({ message }: { message: string }) {
  useEffect(() => {
    throw Error(message)
  }, [message])
  return null
}
const Id = () => <i id={useId()} />

const options: Options = {
  onCaughtError: (error, info) => void log.push(`caught ${(error as Error).message} at ${names(info.componentStack)}`),
  onUncaughtError: (error, info) => void log.push(`uncaught ${(error as Error).message} at ${names(info.componentStack)}`),
  onRecoverableError: (error) => void log.push(`recoverable ${(error as Error).message.split('. ')[0]}`),
}

describe('identifierPrefix', () => {
  it('starts the ids of useId', async () => {
    const c = await render(
      <>
        <Id />
        <Id />
      </>,
      { identifierPrefix: 'p-' },
    )
    const [a, b] = [...c.querySelectorAll('i')].map((i) => i.id)
    expect(a).toMatch(/^_p-r_\w+_$/)
    expect(b).toMatch(/^_p-r_\w+_$/)
    expect(a).not.toBe(b)
  })
})

describe('onCaughtError', () => {
  it('is told an error that a boundary catches, before the boundary, and where it was thrown', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const c = await render(
      <Boundary>
        <div>
          <Boom message="in render" />
        </div>
      </Boundary>,
      options,
    )
    expect(c.textContent).toBe('caught')
    expect(log).toEqual(['caught in render at Boom,div,Boundary', 'componentDidCatch in render'])
    expect(error).not.toHaveBeenCalled()
  })

  it('is told an error that is thrown in an effect', async () => {
    const c = await render(
      <Boundary>
        <EffectBoom message="in effect" />
      </Boundary>,
      options,
    )
    expect(c.textContent).toBe('caught')
    expect(log).toEqual(['caught in effect at EffectBoom,Boundary', 'componentDidCatch in effect'])
  })

  it('is told by a root that hydrates', async () => {
    const c = await hydrate(
      'caught',
      <Boundary>
        <Boom message="hydrating" />
      </Boundary>,
      { onCaughtError: options.onCaughtError },
    )
    expect(c.textContent).toBe('caught')
    expect(log).toEqual(['caught hydrating at Boom,Boundary', 'componentDidCatch hydrating'])
  })

  it('writes the error with console.error when there is none', async () => {
    const errors: unknown[][] = []
    vi.spyOn(console, 'error').mockImplementation((...args) => void errors.push(args))
    const c = await render(
      <Boundary>
        <Boom message="logged" />
      </Boundary>,
    )
    expect(c.textContent).toBe('caught')
    const thrown = errors.flat().filter((x) => x instanceof Error) as Error[]
    expect(thrown.map((e) => e.message)).toEqual(['logged'])
  })
})

describe('onUncaughtError', () => {
  // In `act`, React throws such an error to the caller of `act` instead.
  const outsideOfAct = (fn: () => void) => {
    const g = globalThis as any
    g.IS_REACT_ACT_ENVIRONMENT = false
    try {
      fn()
    } finally {
      g.IS_REACT_ACT_ENVIRONMENT = true
    }
  }

  it('is told an error that nothing catches, and where it was thrown, in place of reporting it', async () => {
    const reported: string[] = []
    const onError = (e: ErrorEvent) => void reported.push(e.message)
    window.addEventListener('error', onError)
    const c = container()
    const root = createRoot(c, options)
    roots.push({ root, c })
    outsideOfAct(() =>
      flushSync(() =>
        root.render(
          <p>
            <Boom message="nobody" />
          </p>,
        ),
      ),
    )
    window.removeEventListener('error', onError)
    expect(c.innerHTML).toBe('')
    expect(log).toEqual(['uncaught nobody at Boom,p'])
    expect(reported).toEqual([])
  })
})

describe('onRecoverableError', () => {
  it('is told once about markup that is not what the client renders', async () => {
    const c = await hydrate(
      <div>
        <p>server</p>
        <b>there</b>
      </div>,
      <div>
        <p>client</p>
        <i>here</i>
      </div>,
      options,
    )
    expect(c.innerHTML).toBe('<div><p>client</p><i>here</i></div>')
    expect(log.length).toBe(1)
    expect(log[0]).toMatch(/^recoverable Hydration failed because the server rendered (text|HTML) didn't match the client$/)
  })

  it('is told about a boundary that the server left to the client', async () => {
    const never = new Promise<never>(() => {})
    const Wait = (): ReactNode => {
      throw never
    }
    const page = (content: ReactNode) => (
      <Suspense fallback="wait">
        <p>{content}</p>
      </Suspense>
    )
    const c = await hydrate(page(<Wait />), page('content'), options)
    expect(c.innerHTML).toBe('<p>content</p>')
    expect(log.length).toBe(1)
    expect(log[0]).toMatch(/^recoverable /)
  })

  it('is not told about markup that is what the client renders', async () => {
    const page = (
      <div>
        <p>same</p>
        <Suspense fallback="wait">
          <b>too</b>
        </Suspense>
      </div>
    )
    await hydrate(page, page, options)
    expect(log).toEqual([])
  })
})
