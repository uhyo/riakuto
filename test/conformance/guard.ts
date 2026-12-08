// Compat project only: fail if the real React got loaded next to riakuto. That happens when a
// dependency reaches `react` through a path the aliases do not cover (a CommonJS build, say), and
// it would make its tests pass or fail for the wrong reasons.
import { createRequire } from 'node:module'
import { afterAll, expect } from 'vitest'

afterAll(() => {
  const loaded = Object.keys(createRequire(import.meta.url).cache).filter((f) => /node_modules\/react(-dom)?\//.test(f))
  expect(loaded, 'the real React was loaded in the riakuto/compat test project').toEqual([])
})
