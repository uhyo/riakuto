// The two libraries that the differential fuzzer compares, loaded side by side in one process:
// the real React from node_modules, and riakuto/compat from the sources (no alias is involved).
import * as React from 'react'
import * as ReactClient from 'react-dom/client'
import * as ReactServer from 'react-dom/server'
import * as Compat from '../../src/compat/index'
import * as CompatClient from '../../src/compat/client'
import * as CompatServer from '../../src/compat/server'

export interface Lib {
  name: 'react' | 'riakuto'
  createElement: (type: any, props?: any, ...children: any[]) => any
  Fragment: any
  Component: any
  useEffect: (fn: () => any, deps?: any[]) => void
  useLayoutEffect: (fn: () => any, deps?: any[]) => void
  useInsertionEffect: (fn: () => any, deps?: any[]) => void
  useState: <T>(v: T) => [T, (v: T) => void]
  memo: (c: any) => any
  createContext: (v: any) => any
  useContext: (c: any) => any
  act: (fn: () => any) => Promise<any>
  createRoot: (c: Element, o?: any) => { render(el: any): void; unmount(): void }
  hydrateRoot: (c: Element, el: any, o?: any) => { render(el: any): void; unmount(): void }
  renderToString: (el: any) => string
}

const pick = (name: Lib['name'], R: any, C: any, S: any): Lib => ({
  name,
  createElement: R.createElement,
  Fragment: R.Fragment,
  Component: R.Component,
  useEffect: R.useEffect,
  useLayoutEffect: R.useLayoutEffect,
  useInsertionEffect: R.useInsertionEffect,
  useState: R.useState,
  memo: R.memo,
  createContext: R.createContext,
  useContext: R.useContext,
  act: R.act,
  createRoot: C.createRoot,
  hydrateRoot: C.hydrateRoot,
  renderToString: S.renderToString,
})

export const react = pick('react', React, ReactClient, ReactServer)
export const riakuto = pick('riakuto', Compat, CompatClient, CompatServer)
