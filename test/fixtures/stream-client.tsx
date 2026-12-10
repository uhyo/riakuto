// What the page of test/fixtures/stream-page.tsx loads when it is to be hydrated. The test opens the gates of the
// client, which stand for the data that the client has to get as well.
import { hydrateRoot } from 'riakuto'
import { Page, makeGates } from './stream-page'

const gates = makeGates()
;(window as any).gates = gates
hydrateRoot(document, <Page g={gates} client="/client.js" />)
