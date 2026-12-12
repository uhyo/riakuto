// @vitest-environment node
// renderToString: what is riakuto's own. What it shares with React is in test/conformance/server.test.tsx.
import { describe, expect, it } from 'vitest'
import { ErrorBoundary, Suspense, createContext, use, useActionState, useDeferredValue, useFormStatus, useOptimistic, useState, useSyncExternalStore, useTransition } from 'riakuto'
import { renderToString } from 'riakuto/server'

const Boom = (): never => {
  throw new Error('boom')
}

describe('renderToString', () => {
  it('runs without a DOM', () => {
    expect(typeof document).toBe('undefined')
    expect(renderToString(<p className="a">hi</p>)).toBe('<p class="a">hi</p>')
  })

  it('does not catch errors in an ErrorBoundary: they go to the Suspense boundary or to the caller', () => {
    const seen: unknown[] = []
    const boundary = (
      <ErrorBoundary fallback="failed" onError={(e) => seen.push(e)}>
        <Boom />
      </ErrorBoundary>
    )
    expect(renderToString(<ErrorBoundary fallback="failed"><b>ok</b></ErrorBoundary>)).toBe('<b>ok</b>')
    expect(() => renderToString(boundary)).toThrow('boom')
    expect(renderToString(<Suspense fallback="later">{boundary}</Suspense>)).toBe('<!--$!--><template></template>later<!--/$-->')
    expect(seen).toEqual([])
  })

  it('explains what to do when a component suspends outside of a boundary', () => {
    const App = () => use(new Promise<string>(() => {}))
    expect(() => renderToString(<App />)).toThrow(/wrap the component in <Suspense>/)
  })

  it('treats an async component as one that suspends', () => {
    const Async = async () => <b>x</b>
    expect(renderToString(<Suspense fallback="wait"><Async /></Suspense>)).toBe('<!--$!--><template></template>wait<!--/$-->')
  })

  it('renders the initial state of the hooks that describe updates', () => {
    const store = { subscribe: () => () => {}, get: () => 'snapshot' }
    function App() {
      const [pending] = useTransition()
      const [optimistic] = useOptimistic('o')
      const [state, , busy] = useActionState(async (s: string) => s, 'a')
      const deferred = useDeferredValue('value', 'initial')
      const external = useSyncExternalStore(store.subscribe, store.get, store.get)
      return [pending, optimistic, state, busy, deferred, external].join(' ')
    }
    expect(renderToString(<App />)).toBe('false o a false initial snapshot')
  })

  it('ignores a state update from outside the render of its component', () => {
    let set!: (n: number) => void
    function App() {
      const [n, setN] = useState(1)
      set = setN
      return <b>{n}</b>
    }
    expect(renderToString(<App />)).toBe('<b>1</b>')
    set(2)
    expect(renderToString(<App />)).toBe('<b>1</b>')
  })

  it('renders a form whose action is a function with one that refuses, and an idle status', () => {
    const Status = () => <i>{String(useFormStatus().pending)}</i>
    const refused = 'javascript:throw new Error(&#x27;React form unexpectedly submitted.&#x27;)'
    expect(
      renderToString(
        <form action={async () => {}} method="post">
          <button formAction={async () => {}} />
          <Status />
        </form>,
      ),
    ).toBe(`<form action="${refused}"><button formAction="${refused}"></button><i>false</i></form>`)
    expect(renderToString(<form action="/go" />)).toBe('<form action="/go"></form>')
  })

  it('takes a style string, as the client does', () => {
    expect(renderToString(<p style={'color: red' as any} />)).toBe('<p style="color: red"></p>')
  })

  it('leaves out an attribute it does not know when its value is a boolean, as React and the client do', () => {
    expect(renderToString(<div {...({ foo: true, bar: false, hidden: 'until-found', is: 'x-y' } as object)} />)).toBe('<div hidden="until-found" is="x-y"></div>')
  })

  it('renders inside the render of another renderToString', () => {
    const Ctx = createContext('none')
    const Inner = () => <i>{use(Ctx)}{useState('inner')[0]}</i>
    function Outer() {
      const [a] = useState('a')
      const html = renderToString(<Inner />)
      const [b] = useState('b')
      return <p title={html}>{a}{b}{use(Ctx)}</p>
    }
    expect(renderToString(<Ctx value="ctx"><Outer /></Ctx>)).toBe('<p title="&lt;i&gt;none&lt;!-- --&gt;inner&lt;/i&gt;">a<!-- -->b<!-- -->ctx</p>')
  })
})
