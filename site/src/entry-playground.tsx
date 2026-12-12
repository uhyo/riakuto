// The one page that runs code in the browser: it takes over the markup that the build rendered.
import { hydrateRoot } from 'riakuto'
import { Playground } from './Playground.tsx'

const root = document.getElementById('playground')!
hydrateRoot(root, <Playground packageUrl={new URL(root.dataset.package!, location.href).href} />)
