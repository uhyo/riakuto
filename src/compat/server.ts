// `riakuto/compat/server`: alias `react-dom/server` to this module.
import './setup'
import { renderToString as render } from '../server'

export const renderToString = (children: any, _options?: any): string => render(children)

export default { renderToString }
