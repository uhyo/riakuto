// The page that scripts/browser-stream.mjs streams to a browser: rendered on the server by renderToReadableStream, with
// no script for the browser. Each `gate` is opened by the test.
import { Suspense, use, type ReactNode } from 'riakuto'
import { renderToReadableStream } from 'riakuto/server'

export type Gate = Promise<string> & { open: (value: string) => void }
function gate(): Gate {
  let open!: (value: string) => void
  return Object.assign(new Promise<string>((r) => (open = r)), { open })
}
export const makeGates = () => ({ profile: gate(), posts: gate(), rows: gate(), meta: gate() })
export type Gates = ReturnType<typeof makeGates>

const Wait = ({ on, children }: { on: Gate; children: (value: string) => ReactNode }) => children(use(on))

export const render = (g: Gates) =>
  renderToReadableStream(
    <html>
      <head>
        <title>Stream</title>
        <Suspense fallback={<meta name="state" content="waiting" />}>
          <Wait on={g.meta}>{(v) => <meta name="state" content={v} />}</Wait>
        </Suspense>
      </head>
      <body>
        <h1>Page</h1>
        <section id="profile">
          before{' '}
          <Suspense fallback={<i>Loading profile…</i>}>
            <Wait on={g.profile}>{(name) => <b>{name}</b>}</Wait>
            <div id="posts">
              <Suspense fallback="Loading posts…">
                <Wait on={g.posts}>{(v) => v.split(',').map((p) => <p key={p}>{p}</p>)}</Wait>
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
                      <td>{r}</td>
                    </tr>
                  ))
                }
              </Wait>
            </Suspense>
          </tbody>
        </table>
        <footer>end</footer>
      </body>
    </html>,
  )
