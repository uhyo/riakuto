// Data fetching libraries: caches, subscriptions, Suspense and error boundaries.
import { QueryClient, QueryClientProvider, useMutation, useQuery, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { Suspense, useState } from 'react'
import { ErrorBoundary } from 'react-error-boundary'
import useSWR, { SWRConfig } from 'swr'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act, click, deferred, mount, quiet } from '../conformance/util'

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))))

describe('@tanstack/react-query', () => {
  const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } })

  it('goes from pending to success and refetches when the key changes', async () => {
    const calls: number[] = []
    function User() {
      const [id, setId] = useState(1)
      const q = useQuery({
        queryKey: ['user', id],
        queryFn: async () => {
          calls.push(id)
          return 'user ' + id
        },
      })
      return <button onClick={() => setId(id + 1)}>{q.isPending ? 'pending' : q.data}</button>
    }
    const { c } = await mount(
      <QueryClientProvider client={client()}>
        <User />
      </QueryClientProvider>,
    )
    await settle()
    expect(c.textContent).toBe('user 1')
    await click(c.querySelector('button'))
    await settle()
    expect(c.textContent).toBe('user 2')
    expect(calls).toEqual([1, 2])
  })

  it('runs a mutation and refreshes invalidated queries', async () => {
    let server = ['a']
    function Todos() {
      const qc = useQueryClient()
      const q = useQuery({ queryKey: ['todos'], queryFn: async () => [...server] })
      const m = useMutation({
        mutationFn: async (t: string) => void server.push(t),
        onSuccess: () => qc.invalidateQueries({ queryKey: ['todos'] }),
      })
      return (
        <button onClick={() => m.mutate('b')}>
          {q.data?.join()} {m.status}
        </button>
      )
    }
    const { c } = await mount(
      <QueryClientProvider client={client()}>
        <Todos />
      </QueryClientProvider>,
    )
    await settle()
    expect(c.textContent).toBe('a idle')
    await click(c.querySelector('button'))
    await settle()
    expect(c.textContent).toBe('a,b success')
  })

  describe('with boundaries', () => {
    let restore: () => void
    beforeEach(() => void (restore = quiet()))
    afterEach(() => restore())

    it('suspends with useSuspenseQuery and reports failures to an error boundary', async () => {
      const ok = deferred<string>()
      const Show = ({ k, fn }: { k: string; fn: () => Promise<string> }) => <i>{useSuspenseQuery({ queryKey: [k], queryFn: fn }).data}</i>
      const { c } = await mount(
        <QueryClientProvider client={client()}>
          <ErrorBoundary fallbackRender={({ error }) => <b>failed: {(error as Error).message}</b>}>
            <Suspense fallback={<u>loading ok</u>}>
              <Show k="ok" fn={() => ok.promise} />
            </Suspense>
          </ErrorBoundary>
          <ErrorBoundary fallbackRender={({ error }) => <b>failed: {(error as Error).message}</b>}>
            <Suspense fallback={<u>loading bad</u>}>
              <Show k="bad" fn={() => Promise.reject(new Error('nope'))} />
            </Suspense>
          </ErrorBoundary>
        </QueryClientProvider>,
      )
      expect(c.querySelector('u')!.textContent).toBe('loading ok')
      await act(async () => ok.resolve('fine'))
      await settle()
      expect(c.innerHTML).toBe('<i>fine</i><b>failed: nope</b>')
    })
  })
})

describe('swr', () => {
  it('fetches, dedupes between components and revalidates on mutate', async () => {
    let calls = 0
    let value = 'v1'
    const fetcher = async (key: string) => (calls++, key + ':' + value)
    function Show() {
      const { data, mutate } = useSWR('k', fetcher)
      return <button onClick={() => mutate()}>{data ?? 'loading'}</button>
    }
    const { c } = await mount(
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
        <Show />
        <Show />
      </SWRConfig>,
    )
    await settle()
    expect(c.textContent).toBe('k:v1k:v1')
    expect(calls).toBe(1)
    value = 'v2'
    await click(c.querySelector('button'))
    await settle()
    expect(c.textContent).toBe('k:v2k:v2')
  })
})

describe('react-error-boundary', () => {
  let restore: () => void
  beforeEach(() => void (restore = quiet()))
  afterEach(() => restore())

  it('shows the fallback, resets on demand and on resetKeys', async () => {
    let broken = true
    const errors: string[] = []
    const Flaky = () => {
      if (broken) throw new Error('broken')
      return <i>fine</i>
    }
    const App = ({ k }: { k: number }) => (
      <ErrorBoundary
        resetKeys={[k]}
        onError={(e) => errors.push((e as Error).message)}
        fallbackRender={({ error, resetErrorBoundary }) => <button onClick={resetErrorBoundary}>{(error as Error).message}</button>}
      >
        <Flaky />
      </ErrorBoundary>
    )
    const { c, render } = await mount(<App k={1} />)
    expect(c.innerHTML).toBe('<button>broken</button>')
    await click(c.querySelector('button'))
    expect(c.innerHTML).toBe('<button>broken</button>')
    broken = false
    await render(<App k={2} />)
    expect(c.innerHTML).toBe('<i>fine</i>')
    expect(errors).toEqual(['broken', 'broken'])
  })
})
