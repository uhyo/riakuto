// Element model. Symbols match React's so elements are recognisable by the ecosystem.
export const ELEMENT = Symbol.for('react.transitional.element')
export const PORTAL = Symbol.for('react.portal')
export const CONTEXT = Symbol.for('react.context')
export const CONSUMER = Symbol.for('react.consumer')
export const MEMO = Symbol.for('react.memo')
export const LAZY = Symbol.for('react.lazy')

export const Fragment: any = Symbol.for('react.fragment')
export const Suspense: any = Symbol.for('react.suspense')
export const StrictMode: any = Symbol.for('react.strict_mode')
export const Profiler: any = Symbol.for('react.profiler')
/**
 * Built-in error boundary (riakuto has no class components).
 * `<ErrorBoundary fallback={(error, reset) => ...} onError={...}>`
 */
export const ErrorBoundary: any = Symbol.for('riakuto.error_boundary')

export const jsx = (type: any, props: any, key?: any) => ({
  $$typeof: ELEMENT,
  type,
  key: key === undefined ? null : '' + key,
  props,
})

export function createElement(type: any, config?: any, ...children: any[]) {
  const props: any = {}
  let key
  for (const k in config) k === 'key' ? (key = config[k]) : (props[k] = config[k])
  if (children.length) props.children = children.length > 1 ? children : children[0]
  return jsx(type, props, key)
}

export const isValidElement = (x: any): boolean => !!x && x.$$typeof === ELEMENT

export function cloneElement(el: any, config?: any, ...children: any[]) {
  const props = { ...el.props }
  let key = el.key
  for (const k in config) k === 'key' ? (key = config[k]) : (props[k] = config[k])
  if (children.length) props.children = children.length > 1 ? children : children[0]
  return jsx(el.type, props, key === null ? undefined : key)
}

export const createPortal = (children: any, container: Element, key?: any) => ({
  $$typeof: PORTAL,
  key: key == null ? null : '' + key,
  children,
  containerInfo: container,
})

export function createContext<T>(defaultValue: T): any {
  const ctx: any = { $$typeof: CONTEXT, _v: defaultValue }
  ctx.Provider = ctx
  ctx.Consumer = { $$typeof: CONSUMER, _c: ctx }
  return ctx
}

export const createRef = () => ({ current: null })

export const memo = (type: any, compare?: (a: any, b: any) => boolean): any => ({ $$typeof: MEMO, type, compare })

/** Kept only for compatibility: `ref` is a regular prop. */
export const forwardRef = (render: (props: any, ref: any) => any) => (props: any) => render(props, props.ref)

export const lazy = (load: () => Promise<{ default: any }>): any => ({ $$typeof: LAZY, _l: load, _p: null, _s: 0, _r: null })

const flat = (c: any, out: any[]): any[] => {
  if (Array.isArray(c)) for (const x of c) flat(x, out)
  else if (c != null && typeof c !== 'boolean') out.push(c)
  return out
}
const toArray = (c: any) => flat(c, [])
export const Children = {
  toArray,
  map: (c: any, fn: (child: any, i: number) => any) => (c == null ? c : toArray(c).map(fn)),
  forEach: (c: any, fn: (child: any, i: number) => void) => toArray(c).forEach(fn),
  count: (c: any) => toArray(c).length,
  only: (c: any) => {
    if (!isValidElement(c)) throw Error('Children.only expects a single element')
    return c
  },
}
