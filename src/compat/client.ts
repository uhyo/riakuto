// `riakuto/compat/client`: alias `react-dom/client` to this module.
import './setup'
import { createRoot as coreCreateRoot } from '../core'
import { hydrateRoot as coreHydrateRoot } from '../hydrate'
import type { Root } from '../types'
import * as ReactDOMClient from './client'

export const createRoot: (container: Element | DocumentFragment, options?: any) => Root = coreCreateRoot

export const hydrateRoot: (container: Element | Document, element: any, options?: any) => Root = coreHydrateRoot

/** The module itself, as with `react` (index.ts). */
export default ReactDOMClient as Omit<typeof import('./client'), 'default'>
