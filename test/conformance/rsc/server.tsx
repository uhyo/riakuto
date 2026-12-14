// The server of the tests of React Server Components (rsc.test.tsx). It is bundled with the
// `react-server` condition, as an application's server is: on React, or with `react` aliased to
// riakuto/compat. Nothing here is a test.
import { Suspense, cache } from 'react'
import { preload } from 'react-dom'
import {
  renderToReadableStream,
  registerClientReference,
  registerServerReference,
  decodeAction,
  decodeFormState,
  decodeReply,
} from 'react-server-dom-webpack/server.edge'

const client = (name: string) => registerClientReference(() => {}, 'client', name) as any
const Counter = client('Counter')
const ActionForm = client('ActionForm')
const PlainForm = client('PlainForm')

/** The modules that a Server Action can be in. */
const modules: Record<string, any> = {}
const action = (fn: any, name: string) => ((modules[name] = fn), registerServerReference(fn, 'actions', name))

export const log: string[] = []
const add = action(async (prev: number, data: FormData) => prev + Number(data.get('by')), 'add')
const note = action(async (tag: string, data: FormData) => void log.push(tag + ':' + data.get('text')), 'note')

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms))

// `cache` is the same for each render: it is called once, however many components ask.
let calls = 0
const user = cache(async (id: number) => {
  calls++
  await delay(5)
  return { id, name: 'user' + id }
})

async function Name({ id }: { id: number }) {
  const u = await user(id)
  return <b>{u.name}</b>
}

async function Slow() {
  await delay(20)
  return <p>slow data</p>
}

function Page() {
  preload('/style.css', { as: 'style' })
  return (
    <main>
      <h1>
        <Name id={1} /> and <Name id={1} />
      </h1>
      <Suspense fallback={<p>loading</p>}>
        <Slow />
      </Suspense>
      <Counter start={3}>
        <i>from the server</i>
      </Counter>
      {[1, 2].map((n) => (
        <span key={n}>{n}</span>
      ))}
      <ActionForm add={add} />
      <PlainForm note={note.bind(null, 'T')} />
    </main>
  )
}

const manifest = new Proxy({}, { get: (_, id: string) => ({ id: 'client', chunks: [], name: id.split('#')[1] }) })
const serverManifest = { actions: { id: 'actions', chunks: [], name: '*' } }
/** For `__webpack_require__` of the client. */
export const actions = modules

/** The payload of the page. `calls`: how often `cache` ran its function, once the stream is read. */
export const render = () => {
  calls = 0
  return renderToReadableStream(<Page />, manifest)
}
export const cacheCalls = () => calls

/** Preloads what is named after `tag` once it has waited: then the page that reads it is not rendering. */
async function Late({ tag }: { tag: string }) {
  await delay(10)
  preload('/' + tag + '.css', { as: 'style' })
  await delay(10)
  return <i>{tag}</i>
}
/** The payload of a page that preloads late. */
export const renderLate = (tag: string) =>
  renderToReadableStream(
    <Suspense fallback="...">
      <Late tag={tag} />
    </Suspense>,
    manifest,
  )

/** A form that the browser sent by itself: runs its action, and returns the `formState`. */
export async function post(data: FormData) {
  const run = await decodeAction(data, serverManifest)
  return decodeFormState(await run!(), data, serverManifest)
}

/** An action that the client calls (`callServer`). */
export async function call(id: string, body: any) {
  const args = await decodeReply(body, serverManifest)
  return modules[id.split('#')[1]](...(args as any[]))
}
