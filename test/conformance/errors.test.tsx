import { Component, Fragment, StrictMode, Suspense, createContext, forwardRef, lazy, memo, use, useEffect, useLayoutEffect, useState, useTransition, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act, click, deferred, mount, quiet } from './util'

let restore: () => void
beforeEach(() => {
  restore = quiet()
})
afterEach(() => restore())

const log: string[] = []
const take = () => log.splice(0)

class Boundary extends Component<{ name?: string; children?: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  componentDidCatch(error: Error, info: { componentStack?: string | null }) {
    log.push(`${this.props.name ?? 'boundary'} caught ${error.message} ${typeof info.componentStack}`)
  }
  render() {
    return this.state.error ? (
      <button onClick={() => this.setState({ error: null })}>
        {this.props.name ?? 'boundary'}: {this.state.error.message}
      </button>
    ) : (
      this.props.children
    )
  }
}

const Throw = ({ msg }: { msg: string }): ReactNode => {
  throw new Error(msg)
}

describe('error boundaries', () => {
  it('catches a render error on mount and shows the fallback', async () => {
    take()
    const { c } = await mount(
      <div>
        <i>outside</i>
        <Boundary>
          <u>sibling</u>
          <Throw msg="boom" />
        </Boundary>
      </div>,
    )
    expect(c.innerHTML).toBe('<div><i>outside</i><button>boundary: boom</button></div>')
    expect(take()).toEqual(['boundary caught boom string'])
  })

  it('catches an error thrown by an update and recovers when reset', async () => {
    take()
    let fail = false
    function Flaky() {
      const [n, set] = useState(0)
      if (fail && n > 0) throw new Error('update ' + n)
      return <a onClick={() => set(n + 1)}>ok {n}</a>
    }
    const { c } = await mount(
      <Boundary>
        <Flaky />
      </Boundary>,
    )
    fail = true
    await click(c.querySelector('a'))
    expect(c.textContent).toBe('boundary: update 1')
    fail = false
    await click(c.querySelector('button'))
    expect(c.textContent).toBe('ok 0')
    expect(take()).toEqual(['boundary caught update 1 string'])
  })

  it('uses the nearest boundary, and the next one when the fallback itself fails', async () => {
    take()
    class Bad extends Component<{ children?: ReactNode }, { failed: boolean }> {
      state = { failed: false }
      static getDerivedStateFromError() {
        return { failed: true }
      }
      render() {
        if (this.state.failed) throw new Error('fallback failed')
        return this.props.children
      }
    }
    const { c } = await mount(
      <Boundary name="outer">
        <Boundary name="inner">
          <Throw msg="a" />
        </Boundary>
        <Bad>
          <Throw msg="b" />
        </Bad>
      </Boundary>,
    )
    expect(c.textContent).toBe('outer: fallback failed')
    expect(take()).toContain('outer caught fallback failed string')
  })

  it('passes the error on when the boundary renders the failing content again', async () => {
    take()
    class Stubborn extends Component<{ children?: ReactNode }> {
      static getDerivedStateFromError() {
        return null
      }
      render() {
        return this.props.children
      }
    }
    const { c } = await mount(
      <Boundary name="outer">
        <Stubborn>
          <Throw msg="again" />
        </Stubborn>
      </Boundary>,
    )
    expect(c.textContent).toBe('outer: again')
  })

  it('catches errors thrown in effects and layout effects', async () => {
    const InEffect = ({ layout }: { layout?: boolean }) => {
      ;(layout ? useLayoutEffect : useEffect)(() => {
        throw new Error(layout ? 'layout' : 'effect')
      }, [])
      return <i>rendered</i>
    }
    const { c } = await mount(
      <>
        <Boundary name="a">
          <InEffect />
        </Boundary>
        <Boundary name="b">
          <InEffect layout />
        </Boundary>
      </>,
    )
    expect(c.textContent).toBe('a: effectb: layout')
  })

  it('catches a rejected promise read with use()', async () => {
    const d = deferred<string>()
    const Read = () => <i>{use(d.promise)}</i>
    const { c } = await mount(
      <Boundary>
        <Suspense fallback="loading">
          <Read />
        </Suspense>
      </Boundary>,
    )
    expect(c.textContent).toBe('loading')
    await act(async () => d.reject(new Error('rejected')))
    expect(c.textContent).toBe('boundary: rejected')
  })

  it('routes an error thrown by a useTransition action to the boundary', async () => {
    function App() {
      const [, start] = useTransition()
      return (
        <a
          onClick={() =>
            start(async () => {
              await null
              throw new Error('action failed')
            })
          }
        >
          go
        </a>
      )
    }
    const { c } = await mount(
      <Boundary>
        <App />
      </Boundary>,
    )
    await click(c.querySelector('a'))
    expect(c.textContent).toBe('boundary: action failed')
  })

  it('componentDidCatch alone unmounts the content until state changes', async () => {
    class Legacy extends Component<{ children?: ReactNode }, { msg: string }> {
      state = { msg: '' }
      componentDidCatch(error: Error) {
        this.setState({ msg: error.message })
      }
      render() {
        return this.state.msg ? <b>{this.state.msg}</b> : this.props.children
      }
    }
    const { c } = await mount(
      <Legacy>
        <Throw msg="legacy" />
      </Legacy>,
    )
    expect(c.innerHTML).toBe('<b>legacy</b>')
  })

  it('unmounts the whole root when nothing catches the error', async () => {
    const { c, render } = await mount(<i>before</i>)
    try {
      // React's act() rethrows the error; riakuto reports it with reportError().
      await render(
        <div>
          <i>content</i>
          <Throw msg="fatal" />
        </div>,
      )
    } catch {}
    expect(c.innerHTML).toBe('')
  })

  it('cleans up the effects of content that is replaced by a fallback', async () => {
    take()
    let fail = false
    function Child({ n }: { n: number }) {
      useEffect(() => () => void log.push('cleanup'), [])
      if (fail) throw new Error('late ' + n)
      return <i>{n}</i>
    }
    const { c, render } = await mount(
      <Boundary>
        <Child n={1} />
      </Boundary>,
    )
    fail = true
    await render(
      <Boundary>
        <Child n={2} />
      </Boundary>,
    )
    expect(c.textContent).toBe('boundary: late 2')
    expect(take().sort()).toEqual(['boundary caught late 2 string', 'cleanup'])
  })
})

// React also says where in the source each component is: `    at Name (file:line:column)`, and
// `(<anonymous>)` for a host element. riakuto only has the names.
const names = (stack: unknown) => (stack as string).replace(/ \(.*\)$/gm, '')

describe('componentStack', () => {
  let stack: unknown
  class Catch extends Component<{ children?: ReactNode }, { failed: boolean }> {
    state = { failed: false }
    static getDerivedStateFromError() {
      return { failed: true }
    }
    componentDidCatch(_error: unknown, info: { componentStack?: string | null }) {
      stack = info.componentStack
    }
    render() {
      return this.state.failed ? 'failed' : this.props.children
    }
  }
  const Pass = ({ children }: { children?: ReactNode }) => children

  it('names what an error was thrown in, from the inside out', async () => {
    const { c } = await mount(
      <Catch>
        <div>
          <Pass>
            <p>
              <Throw msg="x" />
            </p>
          </Pass>
        </div>
      </Catch>,
    )
    expect(c.textContent).toBe('failed')
    expect(names(stack)).toBe('\n    at Throw\n    at p\n    at Pass\n    at div\n    at Catch')
  })

  it('has components, host elements and Suspense boundaries, and nothing else', async () => {
    const Ctx = createContext(0)
    const Memoized = memo(function Inner({ children }: { children?: ReactNode }) {
      return children
    })
    const Forwarded = forwardRef<unknown, { children?: ReactNode }>(function Render({ children }, _ref) {
      return children
    })
    class Cls extends Component<{ children?: ReactNode }> {
      render() {
        return this.props.children
      }
    }
    const Lazy = lazy(async () => ({ default: function Loaded({ children }: { children?: ReactNode }) {
      return children
    } }))
    const elsewhere = document.createElement('div')
    await mount(
      <StrictMode>
        <Catch>
          <Ctx.Provider value={1}>
            <Suspense fallback="loading">
              <Memoized>
                <Forwarded>
                  <Cls>
                    <Fragment key="k">
                      <Lazy>
                        <svg>
                          <g>
                            {[
                              <form key="a">
                                <Ctx.Consumer>{() => createPortal(<span><Throw msg="x" /></span>, elsewhere)}</Ctx.Consumer>
                              </form>,
                            ]}
                          </g>
                        </svg>
                      </Lazy>
                    </Fragment>
                  </Cls>
                </Forwarded>
              </Memoized>
            </Suspense>
          </Ctx.Provider>
        </Catch>
      </StrictMode>,
    )
    await act(async () => {})
    expect(names(stack)).toBe(
      '\n    at Throw\n    at span\n    at form\n    at g\n    at svg\n    at Loaded\n    at Cls\n    at Render\n    at Inner\n    at Suspense\n    at Catch',
    )
  })

  it('starts at the component whose effect threw', async () => {
    const InEffect = ({ layout }: { layout?: boolean }) => {
      ;(layout ? useLayoutEffect : useEffect)(() => {
        throw new Error('effect')
      }, [])
      return <i />
    }
    await mount(
      <Catch>
        <p>
          <InEffect />
        </p>
      </Catch>,
    )
    expect(names(stack)).toBe('\n    at InEffect\n    at p\n    at Catch')
    await mount(
      <Catch>
        <h1>
          <InEffect layout />
        </h1>
      </Catch>,
    )
    expect(names(stack)).toBe('\n    at InEffect\n    at h1\n    at Catch')
  })
})
