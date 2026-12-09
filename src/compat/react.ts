// The `react` module surface, on top of riakuto.
import './setup'
import { createElement } from '../index'

export * from '../index'
export { Component, PureComponent } from './class'

/** Libraries feature-detect on this; riakuto implements the React 19 API. */
export const version = '19.2.0'

export const createFactory = (type: any) => (createElement as any).bind(null, type)

export const unstable_batchedUpdates = <R>(fn: (...args: any[]) => R, ...args: any[]): R => fn(...args)
/** There is no server renderer yet, so there is nothing for these to memoize across or report. */
export const cache = <F>(fn: F): F => fn
export const captureOwnerStack = () => null
