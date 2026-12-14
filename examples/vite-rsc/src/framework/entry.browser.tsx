// The browser. Flight's client reads the payload that the page carries, and riakuto hydrates the page with it.
import {
  createFromFetch,
  createFromReadableStream,
  createTemporaryReferenceSet,
  encodeReply,
  setServerCallback,
} from '@vitejs/plugin-rsc/browser'
import { startTransition, useEffect, useState } from 'react'
import { hydrateRoot } from 'react-dom/client'
import { rscStream } from 'rsc-html-stream/client'
import type { RscPayload } from './entry.rsc.tsx'

async function main() {
  const initial = await createFromReadableStream<RscPayload>(rscStream)

  let setPayload: (payload: RscPayload) => void = () => {}
  function BrowserRoot() {
    const [payload, set] = useState(initial)
    useEffect(() => {
      setPayload = (next) => startTransition(() => set(next))
    }, [])
    return payload.root
  }

  // A Server Action called from the client posts its arguments, and the server answers with the new payload,
  // which is rendered in place: Client Components keep their state.
  setServerCallback(async (id, args) => {
    const temporaryReferences = createTemporaryReferenceSet()
    const payload = await createFromFetch<RscPayload>(
      fetch(location.href, {
        method: 'POST',
        headers: { accept: 'text/x-component', 'x-rsc-action': id },
        body: await encodeReply(args, { temporaryReferences }),
      }),
      { temporaryReferences },
    )
    setPayload(payload)
    const { ok, data } = payload.returnValue!
    if (!ok) throw data
    return data
  })

  hydrateRoot(document, <BrowserRoot />, { formState: initial.formState })

  // When a server file changes in development, fetch the payload again.
  if (import.meta.hot) {
    import.meta.hot.on('rsc:update', async () => {
      setPayload(await createFromFetch<RscPayload>(fetch(location.href, { headers: { accept: 'text/x-component' } })))
    })
  }
}

main()
