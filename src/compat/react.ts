// The `react` module surface, on top of riakuto.
import './setup'
import * as core from '../index'
import { wrap } from './class'

export * from '../index'
export { Component, PureComponent } from './class'

/** Libraries feature-detect on this; riakuto implements the React 19 API. */
export const version = '19.2.0'

export const createElement = (type: any, config?: any, ...children: any[]) => core.createElement(wrap(type), config, ...children)
export const memo = (type: any, compare?: (a: any, b: any) => boolean) => core.memo(wrap(type), compare)
export const lazy = (load: () => Promise<{ default: any }>) => core.lazy(() => load().then((m) => ({ default: wrap(m.default) })))
export const createFactory = (type: any) => createElement.bind(null, type)

export const unstable_batchedUpdates = <R>(fn: (...args: any[]) => R, ...args: any[]): R => fn(...args)
/** There is no server renderer yet, so there is nothing for these to memoize across or report. */
export const cache = <F>(fn: F): F => fn
export const captureOwnerStack = () => null
