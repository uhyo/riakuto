// riakuto/compat/its-fine takes the place of its-fine (see src/compat/its-fine.ts): it must export what its-fine does.
// A new version of its-fine that adds or removes a function fails here, in CI and in the weekly run against the
// latest versions (.github/workflows/latest.yml), before an app finds out.
import * as itsFine from 'its-fine/dist/index.js'
import * as ours from '../../src/compat/its-fine.js'
import { expect, it } from 'vitest'

it('riakuto/compat/its-fine exports what its-fine does', () => {
  const shape = (m: object) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, typeof v]))
  expect(shape(ours)).toEqual(shape(itsFine))
})
