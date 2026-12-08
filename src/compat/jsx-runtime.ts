// `riakuto/compat/jsx-runtime`: alias `react/jsx-runtime` and `react/jsx-dev-runtime` to this module.
import './setup'
import { jsx as coreJsx, Fragment } from '../element'
import { wrap } from './class'

export const jsx = (type: any, props: any, key?: any) => coreJsx(wrap(type), props, key)
export { jsx as jsxs, jsx as jsxDEV, Fragment }
