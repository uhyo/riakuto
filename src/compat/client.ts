// `riakuto/compat/client`: alias `react-dom/client` to this module.
import './setup'
import { createRoot as coreCreateRoot } from '../core'
import { hydrateRoot as coreHydrateRoot } from '../hydrate'

export const createRoot = (container: Element | DocumentFragment, options?: any) => coreCreateRoot(container, options)

export const hydrateRoot = (container: Element | Document, element: any, options?: any) => coreHydrateRoot(container, element, options)

export default { createRoot, hydrateRoot }
