// `riakuto/compat/client`: alias `react-dom/client` to this module.
import './setup'
import { createRoot as coreCreateRoot } from '../core'

export const createRoot = (container: Element | DocumentFragment, _options?: any) => coreCreateRoot(container)

/** Hydration is not implemented: the server markup is replaced by a client render. */
export const hydrateRoot = (container: Element | Document, element: any, _options?: any) => {
  const root = coreCreateRoot(container as Element)
  root.render(element)
  return root
}

export default { createRoot, hydrateRoot }
