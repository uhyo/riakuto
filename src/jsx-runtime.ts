import { jsx, Fragment } from './element'

export { jsx, jsx as jsxs, jsx as jsxDEV, Fragment }

export namespace JSX {
  export type Element = any
  export type ElementType = any
  export interface ElementChildrenAttribute {
    children: {}
  }
  export interface IntrinsicAttributes {
    key?: string | number | bigint | null
  }
  export interface IntrinsicElements {
    [name: string]: any
  }
}
