// Runs one of React's own test files (Jest, CommonJS, JSX) under Vitest, against either the real
// React or riakuto/compat. See vitest.react-suite.config.ts for how the two runs are set up and
// scripts/react-suite.mjs for how their results are compared.
//
// React's tests are written for its own Jest setup: a mocked Scheduler that the test drives step by
// step, fake timers, and helpers from its `internal-test-utils` package. Only the public API of
// `react` and `react-dom` can be swapped for riakuto, so this harness gives the tests a stand-in for
// each of those that works with any implementation: `act` is the public `act`, "flush the
// Scheduler" waits until rendering has settled, `Scheduler.log` is a plain log. A test that needs
// more than that (stepping through a render, React's internals, the noop renderer) fails on the real
// React as well, and only tests that pass on the real React are compared.
//
// Two kinds of check are kept apart from the rest, because riakuto may differ there on purpose:
// the order and number of renders that a test logs, and the warnings it expects on the console.
// They do not stop the test; at the end it fails with a message that starts with [SOFT] instead.
import { appendFileSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInThisContext } from 'node:vm'
import { dirname, resolve } from 'node:path'
import { afterAll, afterEach, beforeEach, expect, vi } from 'vitest'
import { makeTestUtils } from './test-utils.js'
import { featureFlags, gate } from './flags.js'
import { hangs } from './hangs.js'

declare const __RIAKUTO__: boolean

const g = globalThis as any
const nodeRequire = createRequire(import.meta.url)

// Taken before any fake timers are installed.
export const realSetTimeout = g.setTimeout as typeof setTimeout
export const realSetImmediate = g.setImmediate as typeof setImmediate

/** What the test logged with `Scheduler.log`. */
export const log: unknown[] = []
/** Checks that did not hold but must not stop the test (see the top of this file). */
export const soft: { kind: 'LOG' | 'CONSOLE'; message: string }[] = []

// ---------------------------------------------------------------------------------------------
// Modules

/** The implementation under test, by module name. */
type Loaders = Record<string, () => any>

const reactModules = [
  'react',
  'react/jsx-runtime',
  'react/jsx-dev-runtime',
  'react/compiler-runtime',
  'react-dom',
  'react-dom/client',
  'react-dom/server',
  'react-dom/server.browser',
  'react-dom/server.node',
  'react-dom/server.edge',
  'react-dom/static',
  'react-dom/static.browser',
  'react-dom/static.node',
  'react-dom/static.edge',
  'react-dom/test-utils',
  'use-sync-external-store/shim',
  'use-sync-external-store/shim/with-selector',
  'use-sync-external-store/with-selector',
]

// Modules that do not depend on React and may be loaded as they are.
const plainModules = new Set(['util', 'stream', 'async_hooks', 'jsdom', 'immutable', 'random-seed', 'pretty-format'])

let riakuto: Record<string, any> = {}

/** Loads a fresh copy of riakuto/compat. Awaited before each test (it is, in `runFile`). */
async function loadRiakuto() {
  vi.resetModules()
  const m = await import('./riakuto-modules.js')
  riakuto = await m.load()
}

// A file may require `react` once at the top and keep it for every test. Since each test gets a
// fresh copy of riakuto, what `require` returns forwards to the copy of the test being run.
const views = new Map<string, any>()
function view(name: string) {
  let v = views.get(name)
  if (!v) {
    const current = () => {
      const m = riakuto[name]
      if (!m) throw new Error(`react-suite: riakuto/compat has no module for ${name}`)
      return m
    }
    v = new Proxy(Object.create(null), {
      get: (_, key) => current()[key],
      has: (_, key) => key in current(),
      ownKeys: () => Reflect.ownKeys(current()),
      getOwnPropertyDescriptor: (_, key) => {
        const d = Reflect.getOwnPropertyDescriptor(current(), key)
        return d && { ...d, configurable: true }
      },
    })
    views.set(name, v)
  }
  return v
}

function clearReactCache() {
  for (const key of Object.keys(nodeRequire.cache)) {
    if (/node_modules[\\/](react|react-dom|scheduler|use-sync-external-store)[\\/]/.test(key)) delete nodeRequire.cache[key]
  }
}

const loaders: Loaders = {}
for (const name of reactModules) {
  loaders[name] = __RIAKUTO__ ? () => view(name) : () => nodeRequire(name)
}

const overrides = new Map<string, () => any>()
const mocked = new Map<string, any>()

function makeRequire(from: string) {
  const req = (name: string): any => {
    if (overrides.has(name)) {
      if (!mocked.has(name)) mocked.set(name, overrides.get(name)!())
      return mocked.get(name)
    }
    return actual(name)
  }
  const actual = (name: string): any => {
    if (name === '@@lazy/jsx-dev-runtime' || name === '@@lazy/jsx-runtime') return lazyJsx(name.slice(7))
    if (name === 'internal-test-utils') return testUtils
    if (name === 'scheduler' || name === 'scheduler/unstable_mock') return Scheduler
    if (name === 'shared/ReactFeatureFlags') return featureFlags()
    if (name in loaders) return loaders[name]()
    if (name in stubs) return stubs[name]
    if (/scripts[\\/]jest[\\/]patch(MessageChannel|SetImmediate)$/.test(name)) {
      // They make React's mock Scheduler see what is scheduled through these; the real one does not need it.
      return { patchMessageChannel() {}, patchSetImmediate() {} }
    }
    if (name.startsWith('.')) return loadFile(resolve(dirname(from), name.endsWith('.js') ? name : name + '.js'))
    if (plainModules.has(name) || name.startsWith('node:')) return nodeRequire(name)
    throw new Error(`react-suite: unsupported module ${name}`)
  }
  ;(req as any).requireActual = actual
  return req
}

// propTypes are ignored since React 19; the tests that still declare them need the validators only.
const validator: any = () => validator
validator.isRequired = validator
const stubs: Record<string, any> = {
  'prop-types': new Proxy({ checkPropTypes() {}, resetWarningCache() {} } as any, { get: (t, k) => (k in t ? t[k] : validator) }),
  'react-reconciler/constants': {
    NoEventPriority: 0,
    DiscreteEventPriority: 2,
    ContinuousEventPriority: 8,
    DefaultEventPriority: 32,
    IdleEventPriority: 268435456,
    ConcurrentRoot: 1,
    LegacyRoot: 0,
  },
  'web-streams-polyfill/ponyfill/es6': globalThis,
  'internal-test-utils/shouldIgnoreConsoleError': (format: unknown, args: unknown[]) => ignored([format, ...args]),
}

// React's Jest setup requires the JSX runtime when an element is created, not when the file loads,
// so that a test that resets its modules gets elements from the React it loads afterwards.
function lazyJsx(name: string) {
  const get = () => loaders['react/' + name]()
  return {
    jsx: (...a: any[]) => get().jsx(...a),
    jsxs: (...a: any[]) => get().jsxs(...a),
    jsxDEV: (...a: any[]) => get().jsxDEV(...a),
    get Fragment() {
      return get().Fragment
    },
  }
}

let currentRequire: ReturnType<typeof makeRequire> | undefined

function loadFile(file: string) {
  // The copy that global-setup.ts compiled.
  const compiled = file.replace(/([\\/])\.react-tests[\\/]packages[\\/]/, '$1.react-tests$1.compiled$1')
  const code = readFileSync(compiled, 'utf8')
  const module = { exports: {} as any }
  const require = makeRequire(file)
  // The first file is the test file: `jest.requireActual` resolves from there.
  currentRequire ??= require
  // Compiled with the original file name, so that each inline snapshot has a place of its own.
  // Vitest's globals as this module sees them, which need not be those of the context it runs in.
  const names = ['describe', 'it', 'test', 'expect', 'beforeEach', 'afterEach', 'beforeAll', 'afterAll', 'jest', 'gate', 'fit', 'xit', 'xdescribe', 'fdescribe', 'spyOnDev', 'spyOnProd', 'spyOnDevAndProd']
  const fn = runInThisContext(`(function (require, module, exports, __filename, __dirname, ${names}) {${code}\n})`, { filename: file })
  fn(require, module, module.exports, file, dirname(file), ...names.map((n) => g[n]))
  return module.exports
}

// ---------------------------------------------------------------------------------------------
// Scheduler: only its log. Driving it step by step needs React's mock build.

const unsupported = (what: string) => () => {
  throw new Error(`react-suite: ${what} needs React's mock Scheduler`)
}

const Scheduler = {
  log: (value: unknown) => void log.push(value),
  unstable_clearLog: () => log.splice(0),
  unstable_advanceTime: () => {},
  unstable_requestPaint: () => {},
  unstable_now: () => performance.now(),
  unstable_flushAll: unsupported('Scheduler.unstable_flushAll'),
  unstable_flushAllWithoutAsserting: unsupported('Scheduler.unstable_flushAllWithoutAsserting'),
  unstable_flushNumberOfYields: unsupported('Scheduler.unstable_flushNumberOfYields'),
  unstable_flushExpired: unsupported('Scheduler.unstable_flushExpired'),
  unstable_flushUntilNextPaint: unsupported('Scheduler.unstable_flushUntilNextPaint'),
  unstable_scheduleCallback: unsupported('Scheduler.unstable_scheduleCallback'),
  unstable_runWithPriority: (_: unknown, fn: () => unknown) => fn(),
  unstable_ImmediatePriority: 1,
  unstable_UserBlockingPriority: 2,
  unstable_NormalPriority: 3,
  unstable_LowPriority: 4,
  unstable_IdlePriority: 5,
}

// ---------------------------------------------------------------------------------------------
// Jest

const fakeTimers = { toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] as any }
const ifFake = (fn: () => void) => () => {
  if (vi.isFakeTimers()) fn()
}

const jest = {
  fn: vi.fn,
  spyOn: vi.spyOn,
  isMockFunction: vi.isMockFunction,
  clearAllMocks: vi.clearAllMocks,
  resetAllMocks: vi.resetAllMocks,
  restoreAllMocks: vi.restoreAllMocks,
  useFakeTimers: () => vi.useFakeTimers(fakeTimers),
  useRealTimers: () => vi.useRealTimers(),
  runAllTimers: ifFake(() => vi.runAllTimers()),
  runOnlyPendingTimers: ifFake(() => vi.runOnlyPendingTimers()),
  runAllTicks: () => {},
  advanceTimersByTime: (ms: number) => {
    if (vi.isFakeTimers()) vi.advanceTimersByTime(ms)
  },
  getTimerCount: () => (vi.isFakeTimers() ? vi.getTimerCount() : 0),
  setTimeout: () => {},
  isEnvironmentTornDown: () => false,
  resetModules() {
    mocked.clear()
    // riakuto is loaded again before each test; a reset within a test keeps the copy it has.
    if (!__RIAKUTO__) clearReactCache()
  },
  isolateModules: (fn: () => void) => fn(),
  mock(name: string, factory?: () => any) {
    if (!factory) throw new Error(`react-suite: jest.mock(${name}) needs a factory`)
    overrides.set(name, factory)
    mocked.delete(name)
  },
  doMock(name: string, factory?: () => any) {
    jest.mock(name, factory)
  },
  unmock(name: string) {
    overrides.delete(name)
    mocked.delete(name)
  },
  requireActual: (name: string) => (currentRequire as any).requireActual(name),
}

// ---------------------------------------------------------------------------------------------
// Console: React's setup fails a test that logs an error or a warning it does not assert.

type Call = { method: 'error' | 'warn' | 'log'; text: string }
export const consoleCalls: Call[] = []
const original = { error: console.error, warn: console.warn, log: console.log }

export function format(args: unknown[]): string {
  if (typeof args[0] !== 'string') return args.map(String).join(' ')
  let i = 1
  let text = args[0].replace(/%[sdifoOc]/g, (spec) => {
    if (i >= args.length) return spec
    const a = args[i++]
    return spec === '%c' ? '' : String(a)
  })
  for (; i < args.length; i++) text += ' ' + String(args[i])
  return text
}

/** The message without its component stack, which riakuto does not have in the same form. */
export const message = (text: string) => text.split(/\n {4}(?:in|at) /)[0].trim()

function ignored(args: unknown[]) {
  const [first] = args
  const rest = typeof first === 'string' && first.startsWith('%c%s') ? args.slice(4) : args.slice(1)
  const a = rest[0] as any
  if (a && typeof a === 'object' && typeof a.message === 'string' && typeof a.stack === 'string') return true
  if (typeof a === 'string' && a.startsWith('An error occurred in ')) return true
  // jsdom reporting an error that the test expects to be thrown.
  if (typeof first === 'string' && first.startsWith('Error: Uncaught [')) return true
  if (first && typeof first === 'object' && (first as any).type === 'unhandled exception') return true
  return false
}

for (const method of ['error', 'warn', 'log'] as const) {
  console[method] = (...args: unknown[]) => {
    if (method !== 'log' && ignored(args)) return
    consoleCalls.push({ method, text: format(args) })
  }
}

// ---------------------------------------------------------------------------------------------
// Globals that React's tests expect

const testUtils = makeTestUtils({ log, soft, consoleCalls, loaders })

Object.assign(g, {
  __DEV__: true,
  __EXPERIMENTAL__: false,
  __VARIANT__: false,
  __PROFILE__: true,
  __EXTENSION__: false,
  __TEST__: false,
  IS_REACT_ACT_ENVIRONMENT: true,
  jest,
  gate,
  spyOnDev: vi.spyOn,
  spyOnDevAndProd: vi.spyOn,
  spyOnProd: () => {},
  fit: g.it.only,
  xit: g.it.skip,
  xdescribe: g.describe.skip,
  fdescribe: g.describe.only,
})

// ---------------------------------------------------------------------------------------------
// Running a file

export async function runFile(file: string) {
  // Some files put a window of their own in place (React runs them with a Node environment that has
  // jsdom's globals as plain properties); Vitest's jsdom environment defines some with getters only.
  for (const key of ['window', 'document', 'navigator', 'Node', 'addEventListener', 'MutationObserver', 'requestAnimationFrame']) {
    const d = Object.getOwnPropertyDescriptor(g, key)
    if (d && d.configurable && !('value' in d && d.writable)) Object.defineProperty(g, key, { value: g[key], writable: true, configurable: true, enumerable: d.enumerable })
  }
  if (__RIAKUTO__) await loadRiakuto()
  else clearReactCache()

  beforeEach(async () => {
    log.length = 0
    soft.length = 0
    consoleCalls.length = 0
    overrides.clear()
    mocked.clear()
    g.IS_REACT_ACT_ENVIRONMENT = true
    if (__RIAKUTO__) await loadRiakuto()
    if (process.env.REACT_SUITE_TRACE) appendFileSync(process.env.REACT_SUITE_TRACE, `${file} > ${expect.getState().currentTestName}\n`)
    vi.useFakeTimers(fakeTimers)
  })
  afterEach(() => {
    vi.useRealTimers()
    for (const c of consoleCalls.splice(0)) {
      if (c.method !== 'log') soft.push({ kind: 'CONSOLE', message: `unexpected console.${c.method}: ${message(c.text)}` })
    }
    const failures = soft.splice(0)
    if (failures.length) {
      throw new Error(`[SOFT] ${failures.map((f) => `${f.kind}: ${f.message}`).join('\n---\n')}`)
    }
  })
  if (__RIAKUTO__) {
    afterAll(() => {
      const loaded = Object.keys(nodeRequire.cache).filter((f) => /node_modules[\\/]react(-dom)?[\\/]/.test(f))
      expect(loaded, 'the real React was loaded in the riakuto run').toEqual([])
    })
  }

  const skip = __RIAKUTO__ ? hangs[file.replace(/^.*[\\/]packages[\\/]/, '').replace(/\\/g, '/')] : undefined
  if (skip) withoutHangs(new Set(skip), () => loadFile(file))
  else loadFile(file)
}

// Reports the tests in `skip` as failing, without running them.
function withoutHangs(skip: Set<string>, fn: () => void) {
  const path: string[] = []
  const { describe, it, test } = g
  const wrapIt = (orig: any) => {
    const wrapped: any = (name: string, body: any, ...rest: any[]) =>
      skip.has([...path, name].join(' '))
        ? orig(name, () => {
            throw new Error('[HANG] never finishes on riakuto (listed in test/react-suite/hangs.ts)')
          })
        : orig(name, body, ...rest)
    return Object.assign(wrapped, orig)
  }
  const wrapDescribe = (orig: any) =>
    Object.assign((name: string, body: () => void, ...rest: any[]) =>
      orig(name, () => {
        path.push(name)
        try {
          body()
        } finally {
          path.pop()
        }
      }, ...rest), orig)
  const set = (values: Record<string, unknown>) => {
    for (const [k, value] of Object.entries(values)) Object.defineProperty(g, k, { value, writable: true, configurable: true })
  }
  set({ describe: wrapDescribe(describe), it: wrapIt(it), test: wrapIt(test) })
  try {
    fn()
  } finally {
    set({ describe, it, test })
  }
}

// Restored for Vitest's own output after the run.
afterAll(() => Object.assign(console, original))
