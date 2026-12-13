// A stand-in for React's `internal-test-utils` package that works with any implementation of the
// public API. React's own version drives its mock Scheduler; this one lets the real scheduling run
// and waits until it has settled. See harness.ts.
import { expect, vi } from 'vitest'

type Ctx = {
  log: unknown[]
  soft: { kind: 'LOG' | 'CONSOLE'; message: string }[]
  consoleCalls: { method: 'error' | 'warn' | 'log'; text: string }[]
  loaders: Record<string, () => any>
}

const g = globalThis as any
const realSetTimeout = g.setTimeout as typeof setTimeout
const realSetImmediate = g.setImmediate as typeof setImmediate

const task = () =>
  new Promise<void>((resolve) => realSetImmediate(() => realSetTimeout(resolve, 0)))

const show = (v: unknown) => JSON.stringify(v)

function same(a: unknown[], b: unknown[]) {
  try {
    expect(a).toEqual(b)
    return true
  } catch {
    return false
  }
}

export function makeTestUtils({ log, soft, consoleCalls, loaders }: Ctx) {
  const softLog = (where: string, expected: unknown[], actual: unknown[]) =>
    soft.push({ kind: 'LOG', message: `${where}: expected ${show(expected)}, got ${show(actual)}` })

  const cleared = (where: string) => {
    if (log.length) softLog(`${where} (log not cleared before)`, [], log.splice(0))
  }

  /** Waits until nothing is rendered or logged for a few tasks in a row, or `until` holds. */
  async function settle(until?: () => boolean) {
    let dirty = false
    const mo = typeof MutationObserver === 'function' && typeof document === 'object' ? new MutationObserver(() => (dirty = true)) : undefined
    mo?.observe(document, { subtree: true, childList: true, attributes: true, characterData: true })
    try {
      let quiet = 0
      for (let i = 0; i < 300 && quiet < 3; i++) {
        const before = log.length
        dirty = false
        await task()
        if (until?.()) return
        quiet = log.length === before && !dirty ? quiet + 1 : 0
      }
    } finally {
      mo?.disconnect()
    }
  }

  /** Errors that reach the window while `fn` runs, as React's `act` collects them. */
  async function catching<T>(fn: () => Promise<T>): Promise<{ value?: T; errors: unknown[] }> {
    const errors: unknown[] = []
    const onError = (e: ErrorEvent) => {
      e.preventDefault()
      errors.push(e.error)
    }
    const onNode = (e: unknown) => void errors.push(e)
    const win = typeof window === 'object' && typeof window.addEventListener === 'function' ? window : undefined
    if (win) win.addEventListener('error', onError)
    else process.on('uncaughtException', onNode)
    try {
      return { value: await fn(), errors }
    } catch (e) {
      errors.push(e)
      return { errors }
    } finally {
      if (win) win.removeEventListener('error', onError)
      else process.off('uncaughtException', onNode)
    }
  }

  const throwAll = (errors: unknown[]) => {
    if (errors.length === 1) throw errors[0]
    if (errors.length > 1) throw new AggregateError(errors)
  }

  let depth = 0
  async function act<T>(scope: () => T | Promise<T>): Promise<T> {
    cleared('act')
    const React = loaders.react()
    depth++
    try {
      const { value, errors } = await catching(async () => {
        const v = await React.act(async () => scope())
        // React's version also runs the timers that are due when nothing else is left to do.
        for (let i = 0; i < 50 && vi.isFakeTimers() && vi.getTimerCount() > 0; i++) {
          await React.act(async () => vi.runOnlyPendingTimers())
        }
        return v
      })
      throwAll(errors)
      return value as T
    } finally {
      depth--
    }
  }

  async function serverAct<T>(scope: () => T | Promise<T>): Promise<T> {
    const { value, errors } = await catching(async () => {
      const v = await scope()
      for (let i = 0; i < 50; i++) {
        await task()
        if (vi.isFakeTimers() && vi.getTimerCount() > 0) vi.runOnlyPendingTimers()
        else if (i > 3) break
      }
      return v
    })
    throwAll(errors)
    return value as T
  }

  async function waitForAll(expected: unknown[]) {
    cleared('waitForAll')
    await settle()
    const actual = log.splice(0)
    if (!same(actual, expected)) softLog('waitForAll', expected, actual)
  }

  // React's version stops rendering once these values are logged. The real scheduler cannot be
  // stopped there; what is logged after them stays in the log for the next assertion.
  async function waitFor(expected: unknown[]) {
    cleared('waitFor')
    await settle(() => log.length >= expected.length)
    const actual = log.splice(0, expected.length)
    if (!same(actual, expected)) softLog('waitFor', expected, actual)
  }

  async function waitForThrow(expected: unknown) {
    cleared('waitForThrow')
    const { errors } = await catching(() => settle())
    if (!errors.length) throw new Error('react-suite: expected an error to be thrown')
    const e: any = errors[0]
    if (typeof expected === 'string') expect(e?.message).toBe(expected)
    else expect(e).toEqual(expected)
  }

  function assertLog(expected: unknown[]) {
    const actual = log.splice(0)
    if (!same(actual, expected)) softLog('assertLog', expected, actual)
  }

  const consoleAssertion = (method: 'error' | 'warn' | 'log', name: string) => (expected: unknown[]) => {
    const want = expected.map((e) => message(String(Array.isArray(e) ? e[0] : e)))
    const calls = consoleCalls.filter((c) => c.method === method)
    for (const c of calls) consoleCalls.splice(consoleCalls.indexOf(c), 1)
    const got = calls.map((c) => message(c.text))
    if (!same(got, want)) soft.push({ kind: 'CONSOLE', message: `${name}: expected ${show(want)}, got ${show(got)}` })
  }

  return {
    act,
    serverAct,
    waitFor,
    waitForAll,
    waitForPaint: waitFor,
    waitForDiscrete: waitFor,
    unstable_waitForExpired: waitFor,
    waitForMicrotasks: task,
    waitForThrow,
    assertLog,
    assertConsoleErrorDev: consoleAssertion('error', 'assertConsoleErrorDev'),
    assertConsoleWarnDev: consoleAssertion('warn', 'assertConsoleWarnDev'),
    assertConsoleLogDev: consoleAssertion('log', 'assertConsoleLogDev'),
    simulateEventDispatch: async (node: Node, type: string) => {
      node.dispatchEvent(new Event(type, { bubbles: true }))
      await task()
    },
    getDebugInfo: () => {
      throw new Error('react-suite: getDebugInfo reads React internals')
    },
  }
}

export const message = (text: string) => text.split(/\n {4}(?:in|at) /)[0].trim()
