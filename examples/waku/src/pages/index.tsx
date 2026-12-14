import { Suspense } from 'react'
import { addMessage, greet } from '../actions'
import { Counter } from '../components/counter'
import { Greeting } from '../components/greeting'
import { messages } from '../messages'
import '../style.css'

/** The page: a Server Component. It runs only on the server, and its code is not sent to the browser. */
export default async function HomePage() {
  return (
    <>
      <title>riakuto × Waku</title>
      <h1>Server Components on riakuto</h1>

      <section>
        <h2>Server Component</h2>
        <p>
          Rendered on the server at <time data-testid="rendered-at">{new Date().toISOString()}</time>.
        </p>
      </section>

      <section>
        <h2>Client Component</h2>
        <Counter />
      </section>

      <section>
        <h2>Streaming with Suspense</h2>
        <Suspense fallback={<p data-testid="fallback">Loading…</p>}>
          <Slow />
        </Suspense>
      </section>

      <section>
        <h2>Server Action</h2>
        <form action={addMessage}>
          <input name="text" aria-label="Message" required />
          <button>Post</button>
        </form>
        <ul data-testid="messages">
          {messages.map((m, i) => (
            <li key={i}>{m}</li>
          ))}
        </ul>
      </section>

      <section>
        <h2>useActionState</h2>
        <Greeting action={greet} />
      </section>
    </>
  )
}

/** An async Server Component: the page is sent before it has finished, and it streams in when it has. */
async function Slow() {
  await new Promise((resolve) => setTimeout(resolve, 1000))
  return <p data-testid="slow">This part arrived one second after the rest of the page.</p>
}

// Rendered for each request, as the page shows what has been posted.
export const getConfig = async () => {
  return { render: 'dynamic' } as const
}
