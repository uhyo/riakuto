// Differential fuzzing: random programs (see model.ts) are run on the real React and on
// riakuto/compat, and what each produced must be the same. A failure is shrunk by fast-check to a
// small program, printed as JSX. `npm run test:fuzz`; FUZZ_RUNS, FUZZ_SEED, FUZZ_STEPS,
// FUZZ_DEPTH and FUZZ_KNOWN tune it.
import fc from 'fast-check'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { has, includeKnown, runIsKnown } from './known'
import { react, riakuto } from './libs'
import { printProgram, program, type Program } from './model'
import { run, type RunOptions, type Trace } from './run'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const numRuns = Number(process.env.FUZZ_RUNS || 200)
const seed = process.env.FUZZ_SEED ? Number(process.env.FUZZ_SEED) : undefined
const size = { maxSteps: Number(process.env.FUZZ_STEPS || 4), maxDepth: Number(process.env.FUZZ_DEPTH || 4) }

// Development warnings differ between the two and are not what is compared here.
const { error, warn } = console
beforeAll(() => {
  console.error = console.warn = () => {}
})
afterAll(() => {
  console.error = error
  console.warn = warn
})

async function same(p: Program, o: RunOptions) {
  if (runIsKnown(p, o)) return
  let expected = await run(react, p, o)
  let actual = await run(riakuto, p, o)
  // Known (strict-effects-order): when components mount in an update of a <StrictMode> root, React unmounts and mounts
  // the effects of each one in turn again; riakuto unmounts those of all of them, then mounts them all. Only what
  // runs is compared there, not the order.
  if (o.strict && !includeKnown) [expected, actual] = [expected, actual].map(sortLogs)
  // Known (hydrate-boundary-same-pass): see known.ts. The order of what the hydration of the first step logs is not
  // compared when there is a boundary.
  if (o.mode === 'hydrate' && !includeKnown && has(p.tree, 'susp')) [expected, actual] = [expected, actual].map(sortFirst)
  try {
    expect(actual).toEqual(expected)
  } catch (e: any) {
    e.message = `riakuto differs from React for this program:\n\n${printProgram(p)}\n\n${e.message}`
    throw e
  }
}

const sortLogs = (t: Trace): Trace => ({ ...t, steps: t.steps.map((s) => ({ ...s, log: [...s.log].sort() })), unmount: [...t.unmount].sort() })

const sortFirst = (t: Trace): Trace => ({ ...t, steps: t.steps.map((s, i) => (i ? s : { ...s, log: [...s.log].sort() })) })

const check = (o: RunOptions) => () =>
  fc.assert(
    fc.asyncProperty(program(size), (p) => same(p, o)),
    { numRuns, seed, endOnFailure: false },
  )

describe('riakuto/compat renders what React renders', () => {
  it('on the client, step after step', check({ mode: 'client' }), 600_000)
  it('from the server, then hydrated and updated', check({ mode: 'hydrate' }), 600_000)
  it('and runs the same click handlers', check({ mode: 'client', clicks: true }), 600_000)
  it('and the same change and focus handlers', check({ mode: 'client', edits: true }), 600_000)
  it('in transitions', check({ mode: 'client', transition: true }), 600_000)
  it('in a <StrictMode>', check({ mode: 'client', strict: true }), 600_000)
  it('in a <StrictMode>, hydrated', check({ mode: 'hydrate', strict: true }), 600_000)
})
