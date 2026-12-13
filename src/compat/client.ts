// `riakuto/compat/client`: alias `react-dom/client` to this module.
import './setup.js'
import { createRoot as coreCreateRoot } from '../core.js'
import { hydrateRoot as coreHydrateRoot } from '../hydrate.js'
import type { Root } from '../types.js'
import * as ReactDOMClient from './client.js'

export { version } from './react.js'

export const createRoot: (container: Element | DocumentFragment, options?: any) => Root = coreCreateRoot

export const hydrateRoot: (container: Element | Document, element: any, options?: any) => Root = coreHydrateRoot

/** The module itself, as with `react` (index.ts). */
export default ReactDOMClient as Omit<typeof import('./client.js'), 'default'>
