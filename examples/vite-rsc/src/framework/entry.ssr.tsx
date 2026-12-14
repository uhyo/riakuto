// The server of the HTML. It reads the payload with Flight's client and renders it with `react-dom/server`,
// which is riakuto's server renderer here.
import { createFromReadableStream, getClientEntryUrl } from '@vitejs/plugin-rsc/ssr'
import { use } from 'react'
import type { ReactFormState } from 'react-dom/client'
import { renderToReadableStream } from 'react-dom/server.edge'
import { injectRSCPayload } from 'rsc-html-stream/server'
import type { RscPayload } from './entry.rsc.tsx'

export async function renderHtml(
  rscStream: ReadableStream<Uint8Array>,
  options: { formState?: ReactFormState },
) {
  // One copy of the payload is rendered here, the other is put into the page for the browser to hydrate with.
  const [forHtml, forBrowser] = rscStream.tee()
  let payload: Promise<RscPayload> | undefined
  function SsrRoot() {
    // Read while the page renders, so that what the Server Components preload goes into this page.
    payload ??= createFromReadableStream<RscPayload>(forHtml)
    return use(payload).root
  }
  const html = await renderToReadableStream(<SsrRoot />, {
    bootstrapModules: [getClientEntryUrl()],
    formState: options.formState,
  })
  return html.pipeThrough(injectRSCPayload(forBrowser))
}
