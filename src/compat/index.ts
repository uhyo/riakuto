// `riakuto/compat`: alias `react` to this module. Its default export is the module itself, so a
// bundle has one object of all of `react` for `import React from 'react'` and `import * as React`.
import * as React from './index'

export * from './react'
export default React as typeof import('./react')
