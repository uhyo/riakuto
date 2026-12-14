// The server of Server Components. It runs with the `react-server` condition: `react` here is riakuto's
// `react-server` entry, and Flight's server (react-server-dom-webpack) turns the tree into a payload.
import {
  createTemporaryReferenceSet,
  decodeAction,
  decodeFormState,
  decodeReply,
  loadServerAction,
  renderToReadableStream,
} from '@vitejs/plugin-rsc/rsc'
import type { ReactNode } from 'react'
import type { ReactFormState } from 'react-dom/client'
import { Root } from '../root.tsx'

export type RscPayload = {
  root: ReactNode
  /** What a Server Action called from the client returned. */
  returnValue?: { ok: boolean; data: unknown }
  /** What a form posted without JavaScript returned, for `useActionState`. */
  formState?: ReactFormState
}

export default async function handler(request: Request): Promise<Response> {
  let returnValue: RscPayload['returnValue']
  let formState: ReactFormState | undefined
  let temporaryReferences: unknown
  if (request.method === 'POST') {
    const actionId = request.headers.get('x-rsc-action')
    if (actionId) {
      // A Server Action called by the client, through `callServer` in entry.browser.tsx.
      const body = request.headers.get('content-type')?.startsWith('multipart/form-data')
        ? await request.formData()
        : await request.text()
      temporaryReferences = createTemporaryReferenceSet()
      const args = await decodeReply(body, { temporaryReferences })
      const action = await loadServerAction(actionId)
      try {
        returnValue = { ok: true, data: await action.apply(null, args) }
      } catch (e) {
        returnValue = { ok: false, data: e }
      }
    } else {
      // A form posted by the browser itself, before JavaScript has loaded or without it.
      const formData = await request.formData()
      const action = await decodeAction(formData)
      const result = await action()
      formState = await decodeFormState(result, formData)
    }
  }

  const payload: RscPayload = { root: <Root />, returnValue, formState }
  const rscStream = renderToReadableStream<RscPayload>(payload, { temporaryReferences })

  // The client asks for the payload itself when it calls a Server Action or refreshes the page.
  if (request.headers.get('accept')?.includes('text/x-component')) {
    return new Response(rscStream, { headers: { 'content-type': 'text/x-component;charset=utf-8', vary: 'accept' } })
  }

  // Otherwise the page: the server of the HTML renders the payload.
  const ssr = await import.meta.viteRsc.loadModule<typeof import('./entry.ssr.tsx')>('ssr', 'index')
  const html = await ssr.renderHtml(rscStream, { formState })
  return new Response(html, { headers: { 'content-type': 'text/html;charset=utf-8', vary: 'accept' } })
}

if (import.meta.hot) {
  import.meta.hot.accept()
}
