// Helpers for tests that run against both React and riakuto/compat.
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, it } from 'vitest'

declare global {
  /** True when `react` is aliased to riakuto/compat. */
  const __RIAKUTO__: boolean
}

const mounted: { root: Root; c: HTMLElement }[] = []

export async function mount(element: ReactNode) {
  const c = document.createElement('div')
  document.body.append(c)
  const root = createRoot(c)
  mounted.push({ root, c })
  await act(async () => root.render(element))
  return { c, root, render: (el: ReactNode) => act(async () => root.render(el)) }
}

afterEach(async () => {
  for (const { root, c } of mounted.splice(0)) {
    await act(async () => root.unmount())
    c.remove()
  }
})

export { act }

/**
 * A behaviour of React that riakuto knowingly does not have (yet). The test must pass on React and
 * must fail on riakuto, so the list of gaps cannot go stale: closing one makes the suite fail.
 */
export const knownGap: typeof it = (__RIAKUTO__ ? it.fails : it) as any

export const click = (el: Element | null) => act(async () => void el!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })))


export function deferred<T = void>() {
  let resolve!: (v: T) => void
  let reject!: (e: any) => void
  const promise = new Promise<T>((res, rej) => ((resolve = res), (reject = rej)))
  return { promise, resolve, reject }
}

/** Silences the console noise React produces for errors that a test triggers on purpose. */
export function quiet() {
  const { error, warn } = console
  console.error = console.warn = () => {}
  const swallow = (e: Event) => e.preventDefault()
  window.addEventListener('error', swallow)
  return () => {
    console.error = error
    console.warn = warn
    window.removeEventListener('error', swallow)
  }
}

/** Sets the value of a (possibly controlled) form control the way a user edit would, then fires `event`. */
export const edit = (el: Element | null, value: string, event = 'input') =>
  act(async () => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value)
    el!.dispatchEvent(new Event(event, { bubbles: true }))
  })

/** Types into an input or textarea. */
export const type = (el: Element | null, value: string) => edit(el, value)

const ancestors = (el: Element | null) => {
  const out: Element[] = []
  for (; el; el = el.parentElement) out.push(el)
  return out
}

/**
 * Moves the pointer from one element to another the way a browser reports it: `mouseout` and
 * `mouseover` bubble, `mouseleave` and `mouseenter` are fired on each element that was left or
 * entered and do not bubble.
 */
export const hover = (from: Element | null, to: Element | null) =>
  act(async () => {
    const left = ancestors(from)
    const entered = ancestors(to)
    const init = (relatedTarget: Element | null, bubbles: boolean) => ({ bubbles, cancelable: bubbles, relatedTarget })
    if (from) from.dispatchEvent(new MouseEvent('mouseout', init(to, true)))
    for (const el of left) if (!entered.includes(el)) el.dispatchEvent(new MouseEvent('mouseleave', init(to, false)))
    if (to) to.dispatchEvent(new MouseEvent('mouseover', init(from, true)))
    for (const el of entered.reverse()) if (!left.includes(el)) el.dispatchEvent(new MouseEvent('mouseenter', init(from, false)))
  })
