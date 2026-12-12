// The two libraries that the differential fuzzer compares, loaded side by side in one process:
// the real React from node_modules, and riakuto/compat from the sources (no alias is involved).
// With FUZZ_DIST set, riakuto/compat is taken from dist/ instead, as built by `npm run build`, so
// that what the build changes (the shortened private fields of scripts/mangle.mjs) is fuzzed too.
import { pathToFileURL } from 'node:url'
import * as React from 'react'
import * as ReactDOM from 'react-dom'
import * as ReactClient from 'react-dom/client'
import * as ReactServer from 'react-dom/server'

const dist = !!process.env.FUZZ_DIST
const [Compat, CompatDOM, CompatClient, CompatServer] = dist
  ? // Built by `npm run build`, which FUZZ_DIST needs first. A computed path, so that nothing resolves it without.
    await Promise.all(['index', 'dom', 'client', 'server'].map((m) => import(/* @vite-ignore */ pathToFileURL(`${import.meta.dirname}/../../dist/compat/${m}.js`).href)))
  : await Promise.all([import('../../src/compat/index'), import('../../src/compat/dom'), import('../../src/compat/client'), import('../../src/compat/server')])

export interface Lib {
  name: 'react' | 'riakuto'
  createElement: (type: any, props?: any, ...children: any[]) => any
  Fragment: any
  Component: any
  Suspense: any
  Activity: any
  StrictMode: any
  useEffect: (fn: () => any, deps?: any[]) => void
  useLayoutEffect: (fn: () => any, deps?: any[]) => void
  useInsertionEffect: (fn: () => any, deps?: any[]) => void
  useState: <T>(v: T) => [T, (v: T | ((v: T) => T)) => void]
  useReducer: (r: (s: any, a: any) => any, init: any) => [any, (a: any) => void]
  useMemo: <T>(fn: () => T, deps: any[]) => T
  useTransition: () => [boolean, (fn: () => void) => void]
  useDeferredValue: <T>(v: T) => T
  useSyncExternalStore: <T>(sub: (cb: () => void) => () => void, get: () => T, server?: () => T) => T
  use: (x: any) => any
  useImperativeHandle: (ref: any, create: () => any, deps?: any[]) => void
  startTransition: (fn: () => void) => void
  memo: (c: any) => any
  createContext: (v: any) => any
  useContext: (c: any) => any
  act: (fn: () => any) => Promise<any>
  createPortal: (children: any, c: Element) => any
  createRoot: (c: Element, o?: any) => { render(el: any): void; unmount(): void }
  hydrateRoot: (c: Element, el: any, o?: any) => { render(el: any): void; unmount(): void }
  renderToString: (el: any) => string
}

const pick = (name: Lib['name'], R: any, D: any, C: any, S: any): Lib => ({
  name,
  createElement: R.createElement,
  Fragment: R.Fragment,
  Component: R.Component,
  Suspense: R.Suspense,
  Activity: R.Activity,
  StrictMode: R.StrictMode,
  useEffect: R.useEffect,
  useLayoutEffect: R.useLayoutEffect,
  useInsertionEffect: R.useInsertionEffect,
  useState: R.useState,
  useReducer: R.useReducer,
  useMemo: R.useMemo,
  useTransition: R.useTransition,
  useDeferredValue: R.useDeferredValue,
  useSyncExternalStore: R.useSyncExternalStore,
  use: R.use,
  useImperativeHandle: R.useImperativeHandle,
  startTransition: R.startTransition,
  memo: R.memo,
  createContext: R.createContext,
  useContext: R.useContext,
  act: R.act,
  createPortal: D.createPortal,
  createRoot: C.createRoot,
  hydrateRoot: C.hydrateRoot,
  renderToString: S.renderToString,
})

export const react = pick('react', React, ReactDOM, ReactClient, ReactServer)
export const riakuto = pick('riakuto', Compat, CompatDOM, CompatClient, CompatServer)
