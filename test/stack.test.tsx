// The component stack that is given with an error, in a development build. What riakuto shares
// with React (`componentDidCatch`) is in test/conformance/errors.test.tsx.
import { afterEach, expect, test, vi } from 'vitest'
import { ErrorBoundary, Suspense, forwardRef, memo, useEffect, useState, type ErrorInfo, type ReactElement, type ReactNode } from 'riakuto'
import { renderToReadableStream, renderToString } from 'riakuto/server'
import { click, deferred, mount, tick } from './util'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetModules()
})

const Throw = ({ msg = 'x' }: { msg?: string }): ReactNode => {
  throw new Error(msg)
}
const Pass = ({ children }: { children?: ReactNode }) => children

test('onError and the fallback of an ErrorBoundary are told where the error was thrown', async () => {
  const seen: ErrorInfo[] = []
  const { c } = await mount(
    <main>
      <ErrorBoundary onError={(_e, info) => seen.push(info)} fallback={(_e, _reset, info) => <pre>{info.componentStack}</pre>}>
        <Pass>
          <p>
            <Throw />
          </p>
        </Pass>
      </ErrorBoundary>
    </main>,
  )
  const stack = '\n    at Throw\n    at p\n    at Pass\n    at main'
  expect(seen).toEqual([{ componentStack: stack }])
  expect(c.querySelector('pre')!.textContent).toBe(stack)
})

test('the stack is that of the error which is shown, also after a retry', async () => {
  let where = 'a'
  const A = (): ReactNode => (where === 'a' ? <Throw /> : null)
  const B = (): ReactNode => (where === 'b' ? <Throw /> : null)
  const { c } = await mount(
    <ErrorBoundary fallback={(_e, reset, info) => <button onClick={reset}>{info.componentStack}</button>}>
      <A />
      <i>
        <B />
      </i>
    </ErrorBoundary>,
  )
  expect(c.textContent).toBe('\n    at Throw\n    at A')
  where = 'b'
  await click(c.querySelector('button'))
  expect(c.textContent).toBe('\n    at Throw\n    at B\n    at i')
})

test('an error of an effect, or of an update, has the stack of its component', async () => {
  const seen: (string | null | undefined)[] = []
  const onError = (_e: unknown, info: ErrorInfo) => void seen.push(info.componentStack)
  const InEffect = () => {
    useEffect(() => {
      throw new Error('effect')
    }, [])
    return null
  }
  const Later = () => {
    const [n, set] = useState(0)
    if (n) throw new Error('update')
    return <a onClick={() => set(1)} />
  }
  const { c } = await mount(
    <div>
      <ErrorBoundary onError={onError} fallback="failed">
        <InEffect />
      </ErrorBoundary>
      <ErrorBoundary onError={onError} fallback="failed">
        <Later />
      </ErrorBoundary>
    </div>,
  )
  expect(seen).toEqual(['\n    at InEffect\n    at div'])
  await click(c.querySelector('a'))
  expect(seen[1]).toBe('\n    at Later\n    at div')
})

test('components are named by displayName, memo and forwardRef by what they wrap, and one without a name is left out', async () => {
  let stack: string | null | undefined
  const Named = ({ children }: { children?: ReactNode }) => children
  Named.displayName = 'Display'
  const Memo = memo(function Inner({ children }: { children?: ReactNode }) {
    return children
  })
  const Fwd = forwardRef<unknown, { children?: ReactNode }>(function Render({ children }) {
    return children
  })
  const Renamed = forwardRef<unknown, { children?: ReactNode }>(function Render({ children }) {
    return children
  })
  Renamed.displayName = 'Renamed'
  const Anonymous = [({ children }: { children?: ReactNode }) => children][0]
  await mount(
    <ErrorBoundary onError={(_e, info) => (stack = info.componentStack)} fallback="failed">
      <Named>
        <Memo>
          <Fwd>
            <Renamed>
              <Anonymous>
                <Suspense fallback="loading">
                  <Throw />
                </Suspense>
              </Anonymous>
            </Renamed>
          </Fwd>
        </Memo>
      </Named>
    </ErrorBoundary>,
  )
  expect(stack).toBe('\n    at Throw\n    at Suspense\n    at Renamed\n    at Render\n    at Inner\n    at Display')
})

test('the server tells onError where an error was thrown, now or later', async () => {
  const stacks: (string | null | undefined)[] = []
  const d = deferred<ReactNode>()
  const Show = ({ of }: { of: Promise<ReactNode> }): ReactNode => {
    const [v] = useState(of)
    return <Pass>{v as any}</Pass>
  }
  const Wait = ({ of }: { of: Promise<ReactNode> }) => <em>{of as Promise<ReactElement>}</em>
  const stream = await renderToReadableStream(
    <div>
      <Suspense fallback="a">
        <p>
          <Throw />
        </p>
      </Suspense>
      <Suspense fallback="b">
        <section>
          <Show of={d.promise} />
        </section>
      </Suspense>
      <Suspense fallback="c">
        <Wait of={d.promise} />
      </Suspense>
      <b>
        <Pass>after</Pass>
      </b>
    </div>,
    { onError: (_e, info) => void stacks.push(info.componentStack) },
  )
  expect(stacks).toEqual(['\n    at Throw\n    at p\n    at Suspense\n    at div'])
  d.resolve(<Throw />)
  await stream.allReady
  expect(stacks.slice(1)).toEqual([
    '\n    at Throw\n    at Pass\n    at Show\n    at section\n    at Suspense\n    at div',
    '\n    at Throw\n    at em\n    at Wait\n    at Suspense\n    at div',
  ])
})

test('the server tells where the error that fails the shell was thrown, and where an abort found what was waiting', async () => {
  const stacks: (string | null | undefined)[] = []
  const onError = (_e: unknown, info: ErrorInfo) => void stacks.push(info.componentStack)
  await expect(renderToReadableStream(<ul><Throw msg="shell" /></ul>, { onError })).rejects.toThrow('shell')
  // A render inside of a render does not get in the way.
  const Outer = () => <q>{renderToString(<Pass>inner</Pass>)}<Throw msg="outer" /></q>
  await expect(renderToReadableStream(<Outer />, { onError })).rejects.toThrow('outer')
  const abort = new AbortController()
  const promise = renderToReadableStream(<Pass>{new Promise<ReactElement>(() => {})}</Pass>, { onError, signal: abort.signal })
  abort.abort(new Error('aborted'))
  await expect(promise).rejects.toThrow('aborted')
  await tick()
  expect(stacks).toEqual(['\n    at Throw\n    at ul', '\n    at Throw\n    at q\n    at Outer', '\n    at Pass'])
})

test('a production build has no component stacks', async () => {
  vi.stubEnv('NODE_ENV', 'production')
  vi.resetModules()
  // Another instance of riakuto, which reads the environment when it is loaded.
  const production = await import('riakuto')
  const server = await import('riakuto/server')
  const h = production.createElement
  const seen: unknown[] = []
  const onError = (_e: unknown, info: ErrorInfo) => void seen.push(info)
  const c = document.createElement('div')
  const root = production.createRoot(c)
  await production.act(() =>
    root.render(h(production.ErrorBoundary, { onError, fallback: (_e: unknown, _r: () => void, info: ErrorInfo) => typeof info.componentStack }, h('p', null, h(Throw)))),
  )
  expect(c.textContent).toBe('string')
  await expect(server.renderToReadableStream(h('p', null, h(Throw)), { onError })).rejects.toThrow('x')
  expect(seen).toEqual([{ componentStack: '' }, { componentStack: '' }])
})

