// `riakuto/compat/client`: alias `react-dom/client` to this module.
import './setup'
import { createRoot as coreCreateRoot, hydrateRoot as coreHydrateRoot } from '../core'

export const createRoot = (container: Element | DocumentFragment, _options?: any) => coreCreateRoot(container)

export const hydrateRoot = (container: Element | Document, element: any, options?: any) => coreHydrateRoot(container, element, options)

export default { createRoot, hydrateRoot }
