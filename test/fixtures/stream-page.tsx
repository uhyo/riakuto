// The page that scripts/browser-stream.mjs streams to a browser: rendered on the server by renderToReadableStream.
// Each `gate` is opened by the test. Without `client` the page has no script for the browser; with
// it, the page loads test/fixtures/stream-client.tsx, which hydrates it.
import { Suspense, use, useEffect, useState, type ReactNode } from 'riakuto'
import { prerender, renderToReadableStream, resume, type PostponedState } from 'riakuto/server'

export type Gate = Promise<string> & { open: (value: string) => void }
function gate(): Gate {
  let open!: (value: string) => void
  return Object.assign(new Promise<string>((r) => (open = r)), { open })
}
export const makeGates = () => ({ profile: gate(), posts: gate(), rows: gate(), meta: gate() })
export type Gates = ReturnType<typeof makeGates>

const Wait = ({ on, children }: { on: Gate; children: (value: string) => ReactNode }) => children(use(on))

/** Says that a click has reached the handler that the client gave to the element. */
const heard = (e: { currentTarget: HTMLElement }) => void (e.currentTarget.dataset.heard = '1')

function Counter() {
  const [n, setN] = useState(0)
  useEffect(() => void ((window as any).hydrated = true), [])
  return (
    <button id="count" onClick={() => setN(n + 1)}>
      {n}
    </button>
  )
}

export const Page = ({ g, client }: { g: Gates; client?: string }) => (
  <html>
    <head>
      <title>Stream</title>
      {client && <script type="module" async src={client} />}
      {/* With an itemProp, a meta stays where it is rendered: this is about a boundary in the head. */}
      <Suspense fallback={<meta name="state" content="waiting" itemProp="state" />}>
        <Wait on={g.meta}>{(v) => <meta name="state" content={v} itemProp="state" />}</Wait>
      </Suspense>
    </head>
    <body>
      <h1>Page</h1>
      <Counter />
      <section id="profile">
        before{' '}
        <Suspense fallback={<i>Loading profile…</i>}>
          <Wait on={g.profile}>{(name) => <b onClick={heard}>{name}</b>}</Wait>
          <div id="posts">
            <Suspense fallback="Loading posts…">
              <Wait on={g.posts}>
                {(v) =>
                  v.split(',').map((p) => (
                    <p key={p} onClick={heard}>
                      {p}
                    </p>
                  ))
                }
              </Wait>
            </Suspense>
          </div>
        </Suspense>{' '}
        after
      </section>
      <table>
        <tbody id="rows">
          <tr>
            <td>first</td>
          </tr>
          <Suspense
            fallback={
              <tr>
                <td>Loading rows…</td>
              </tr>
            }
          >
            <Wait on={g.rows}>
              {(v) =>
                v.split(',').map((r) => (
                  <tr key={r}>
                    <td onClick={heard}>{r}</td>
                  </tr>
                ))
              }
            </Wait>
          </Suspense>
        </tbody>
      </table>
      <footer>end</footer>
    </body>
  </html>
)

export const render = (g: Gates, client?: string) => renderToReadableStream(<Page g={g} client={client} />)

/** The page prerendered until `signal` aborts, for scripts/browser-stream.mjs to resume. */
export const prerendered = (g: Gates, signal: AbortSignal) => prerender(<Page g={g} />, { signal, onError() {} })
export const resumed = (g: Gates, postponed: PostponedState) => resume(<Page g={g} />, postponed)
