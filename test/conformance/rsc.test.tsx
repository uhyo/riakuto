// React Server Components: a payload of the server of React (react-server-dom-webpack) is rendered
// to HTML, hydrated, and its Server Actions work, with or without the client. The server is
// bundled with the `react-server` condition, as an application's is, so it runs on riakuto's
// entries for that condition (`riakuto/compat` and the rest) when the test does.
import * as React from 'react'
import * as ReactDOM from 'react-dom'
import { use, useState } from 'react'
import { createRoot, hydrateRoot } from 'react-dom/client'
import { renderToReadableStream } from 'react-dom/server'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import * as clientModule from './rsc/client'
import { act, click } from './util'

type Server = typeof import('./rsc/server')
type Flight = typeof import('./rsc/flight-client')
let server: Server
let flight: Flight

/** What a bundle made by webpack has, which react-server-dom-webpack loads Client Components and Server Actions with. */
;(globalThis as any).__webpack_require__ = (id: string) => (id === 'actions' ? server.actions : clientModule)
;(globalThis as any).__webpack_chunk_load__ = () => Promise.resolve()

const here = (p: string) => resolve('test/conformance/rsc', p)
const compat = (p: string) => resolve('src/compat', p)
mkdirSync(resolve('node_modules/.cache'), { recursive: true })
const dir = mkdtempSync(resolve('node_modules/.cache/rsc-'))
/** Bundles `entry` into `dir` and loads it. esbuild does not run in jsdom: it is run as a program. */
function bundle(entry: string, args: string[], alias: Record<string, string>) {
  const outfile = join(dir, entry.replace(/\.\w+$/, '.mjs'))
  execFileSync(resolve('node_modules/.bin/esbuild'), [
    here(entry),
    '--bundle',
    '--format=esm',
    '--platform=node',
    '--jsx=automatic',
    // Not the JSX of riakuto, which tsconfig.json has for its own code.
    '--jsx-import-source=react',
    '--tsconfig-raw={}',
    '--log-level=error',
    `--outfile=${outfile}`,
    `--define:process.env.NODE_ENV="${process.env.NODE_ENV === 'production' ? 'production' : 'development'}"`,
    ...args,
    ...Object.entries(alias).map(([k, v]) => `--alias:${k}=${v}`),
  ])
  return import(/* @vite-ignore */ outfile)
}

beforeAll(async () => {
  ;(globalThis as any).__rscReact = React
  ;(globalThis as any).__rscReactDom = ReactDOM
  flight = await bundle('flight-client.ts', [], { react: here('react.cjs'), 'react-dom': here('react-dom.cjs') })
  // The server: on the `react-server` condition, which has riakuto's entries for it.
  server = await bundle(
    'server.tsx',
    ['--conditions=react-server,workerd', `--inject:${here('async-local-storage.ts')}`],
    __RIAKUTO__
      ? {
          react: compat('react.react-server.ts'),
          'react/jsx-runtime': compat('jsx-runtime.react-server.ts'),
          'react/jsx-dev-runtime': compat('jsx-runtime.react-server.ts'),
          'react-dom': compat('dom.react-server.ts'),
        }
      : {},
  )
}, 60_000)
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const named = (id: string) => new Proxy({}, { get: (_, name: string) => ({ id, chunks: [], name }) })
const serverConsumerManifest = { moduleMap: { client: named('client') }, moduleLoading: null, serverModuleMap: null }

/** The page as the server of the application renders it: the payload to HTML, with everything ready. */
async function ssr(formState?: any) {
  // The payload is read while the page renders, so that what it asks to preload is the page's.
  let payload: any
  const Root = () => use((payload ||= flight.forSsr(server.render(), { serverConsumerManifest } as any))) as any
  const stream = await renderToReadableStream(<Root />, { formState } as any)
  await stream.allReady
  return new Response(stream).text()
}

/** What the browser sends for `form`, without the client: its inputs, and the button that sent it. */
function fieldsOf(form: HTMLFormElement, button?: HTMLButtonElement) {
  const data = new FormData()
  for (const el of form.querySelectorAll('input')) if (el.name) data.append(el.name, el.value)
  if (button && button.name) data.append(button.name, '')
  return data
}

const containers: HTMLElement[] = []
afterEach(() => {
  for (const c of containers.splice(0)) c.remove()
})
function serve(html: string) {
  const c = document.createElement('div')
  c.innerHTML = html
  document.body.append(c)
  containers.push(c)
  return c
}

/** Hydrates `c` with the payload, as the client of the application does. */
async function hydrate(c: HTMLElement, formState?: any) {
  const errors: unknown[] = []
  const callServer = async (id: string, args: any[]) => server.call(id, await flight.encodeReply(args))
  const payload = flight.createFromReadableStream(server.render(), { callServer })
  const Root = () => use(payload) as any
  await act(async () => {
    hydrateRoot(c, <Root />, { formState, onRecoverableError: (e) => errors.push(e) })
  })
  // The payload streams in: what suspended on it is hydrated once it has arrived.
  for (let i = 0; i < 5; i++) await act(() => new Promise((r) => setTimeout(r, 10)))
  return errors
}

describe('React Server Components', () => {
  it('renders the payload to HTML', async () => {
    const c = serve(await ssr())
    expect(c.querySelector('h1')!.textContent).toBe('user1 and user1')
    expect(server.cacheCalls()).toBe(1)
    expect(c.querySelector('p')!.textContent).toBe('slow data')
    expect(c.querySelector('#counter')!.textContent).toBe('3from the server')
    expect([...c.querySelectorAll('span')].map((s) => s.textContent)).toEqual(['1', '2'])
  })

  it('writes what the server components preload', async () => {
    const html = await ssr()
    expect(html).toMatch(/<link rel="preload" href="\/style.css" as="style"\/>/)
  })

  it('writes what arrives to preload while nothing renders into the page that reads it, when several pages render at once', async () => {
    const page = async (tag: string) => {
      let payload: any
      const Root = () => use((payload ||= flight.forSsr(server.renderLate(tag), { serverConsumerManifest } as any))) as any
      const stream = await renderToReadableStream(<Root />)
      await stream.allReady
      return new Response(stream).text()
    }
    const [a, b] = await Promise.all([page('a'), page('b')])
    expect(a).toMatch(/<link rel="preload" href="\/a.css" as="style"\/>/)
    expect(a).not.toMatch(/b\.css/)
    expect(b).toMatch(/<link rel="preload" href="\/b.css" as="style"\/>/)
    expect(b).not.toMatch(/a\.css/)
  })

  it('hydrates the HTML with the payload', async () => {
    const c = serve(await ssr())
    const before = [...c.querySelectorAll('*')]
    const errors = await hydrate(c)
    expect(errors).toEqual([])
    expect([...c.querySelectorAll('*')].filter((el) => el.localName !== 'link')).toEqual(before.filter((el) => el.localName !== 'link'))
    await click(c.querySelector('#counter'))
    expect(c.querySelector('#counter')!.textContent).toBe('4from the server')
  })

  it('keeps the state of client components when the page gets a new payload', async () => {
    const c = serve('')
    const callServer = async (id: string, args: any[]) => server.call(id, await flight.encodeReply(args))
    const read = () => flight.createFromReadableStream(server.render(), { callServer })
    let next!: (p: ReturnType<typeof read>) => void
    const first = read()
    function Root() {
      const [payload, set] = useState(first)
      next = set
      return use(payload) as any
    }
    await act(async () => createRoot(c).render(<Root />))
    for (let i = 0; i < 5; i++) await act(() => new Promise((r) => setTimeout(r, 10)))
    const counter = c.querySelector('#counter')!
    await click(counter)
    expect(counter.textContent).toBe('4from the server')
    // Flight makes new lazy wrappers for the client components of each payload.
    await act(async () => React.startTransition(() => next(read())))
    for (let i = 0; i < 5; i++) await act(() => new Promise((r) => setTimeout(r, 10)))
    expect(c.querySelector('#counter')).toBe(counter)
    expect(counter.textContent).toBe('4from the server')
  })

  it('writes Server Actions so that the browser can send them before the client has loaded', async () => {
    const c = serve(await ssr())
    const add = c.querySelector<HTMLFormElement>('#add')!
    expect(add.getAttribute('action')).toBe('')
    expect(add.getAttribute('method')).toBe('POST')
    expect(add.getAttribute('enctype')).toBe('multipart/form-data')
    expect([...add.querySelectorAll('input[type=hidden]')].map((i) => i.getAttribute('name')!.replace(/\d+/, 'N'))).toEqual([
      '$ACTION_REF_N',
      '$ACTION_N:0',
      '$ACTION_N:1',
      '$ACTION_KEY',
    ])
    const button = c.querySelector<HTMLButtonElement>('#note button')!
    expect(button.getAttribute('name')).toMatch(/^\$ACTION_REF_\d+$/)
    expect(button.getAttribute('formmethod')).toBe('POST')
    expect(button.querySelectorAll('input[type=hidden]')).toHaveLength(2)

    server.log.length = 0
    await server.post(fieldsOf(c.querySelector('#note')!, button))
    expect(server.log).toEqual(['T:hello'])
  })

  it('starts useActionState with what the action gave back, on the server and in the client', async () => {
    const first = serve(await ssr())
    const formState = await server.post(fieldsOf(first.querySelector('#add')!))
    expect(formState![0]).toBe(2)

    const c = serve(await ssr(formState))
    expect(c.querySelector('output')!.textContent).toBe('2')
    const output = c.querySelector('output')
    const errors = await hydrate(c, formState)
    expect(errors).toEqual([])
    expect(c.querySelector('output')).toBe(output)
    expect(output!.textContent).toBe('2')

    // Sent by the client now: it goes on from that state.
    await act(async () => c.querySelector<HTMLButtonElement>('#add button')!.click())
    for (let i = 0; i < 5; i++) await act(() => new Promise((r) => setTimeout(r, 10)))
    expect(output!.textContent).toBe('4')
  })

  it('hydrates useActionState without formState', async () => {
    const c = serve(await ssr())
    const errors = await hydrate(c)
    expect(errors).toEqual([])
    expect(c.querySelector('output')!.textContent).toBe('0')
  })
})
