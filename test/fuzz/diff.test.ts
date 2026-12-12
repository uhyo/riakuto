// Differential fuzzing: random programs (see model.ts) are run on the real React and on
// riakuto/compat, and what each produced must be the same. A failure is shrunk by fast-check to a
// small program, printed as JSX. `npm run test:fuzz`; FUZZ_RUNS, FUZZ_SEED, FUZZ_STEPS,
// FUZZ_DEPTH and FUZZ_KNOWN tune it.
import fc from 'fast-check'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { react, riakuto } from './libs'
import { printProgram, program, type Program } from './model'
import { run, type RunOptions } from './run'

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
  const expected = await run(react, p, o)
  const actual = await run(riakuto, p, o)
  try {
    expect(actual).toEqual(expected)
  } catch (e: any) {
    e.message = `riakuto differs from React for this program:\n\n${printProgram(p)}\n\n${e.message}`
    throw e
  }
}

const check = (o: RunOptions) => () =>
  fc.assert(
    fc.asyncProperty(program(size), (p) => same(p, o)),
    { numRuns, seed, endOnFailure: false },
  )

describe('riakuto/compat renders what React renders', () => {
  it('on the client, step after step', check({ mode: 'client' }), 600_000)
  it('from the server, then hydrated and updated', check({ mode: 'hydrate' }), 600_000)
  it('and runs the same click handlers', check({ mode: 'client', clicks: true }), 600_000)
})
