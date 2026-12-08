import { createRoot, act } from 'riakuto'

export async function mount(element: any) {
  const c = document.createElement('div')
  document.body.append(c)
  const root = createRoot(c)
  await act(() => root.render(element))
  return { c, root }
}

export const tick = () => new Promise<void>((r) => setTimeout(r))

/** A promise that can be resolved from the test. */
export function deferred<T = void>() {
  let resolve!: (v: T) => void
  let reject!: (e: any) => void
  const promise = new Promise<T>((res, rej) => ((resolve = res), (reject = rej)))
  return { promise, resolve, reject }
}

export const click = (el: Element | null) => act(() => void (el as HTMLElement).click())
