// Measure the package after its build, including private field shortening. Each entry is
// bundled independently so we also catch code retained by a small set of named imports.
import { bundle, client, compatAll, counter, reactAll, reactCounter } from './bundles.mjs'

const check = process.argv.includes('--check')
const kb = (n) => (n / 1024).toFixed(2) + ' KiB'
let failed = false

// A budget of null measures without checking: for comparisons, which the docs quote.
async function measure(name, budget, contents) {
  const { output, min, gzip, brotli } = await bundle(contents)
  const over = budget !== null && gzip > budget
  // Production bundles must contain no warnings or component stacks.
  const dev = output.inputs['dist/dev.js']?.bytesInOutput ?? 0
  failed ||= over || dev > 0
  console.log(
    `${name.padEnd(42)} min: ${kb(min)}  gzip: ${kb(gzip)}  brotli: ${kb(brotli)}` +
      (check && budget !== null ? `  budget: ${kb(budget)} ${over ? 'EXCEEDED' : 'ok'}` : '') +
      (dev ? `  ${dev} bytes of dist/dev.js are in it` : ''),
  )
  return output.exports
}

// Gzip budgets in bytes. Raise one deliberately, in the same change that needs it.
const core = await measure('riakuto', 20260, "export * from './dist/index'")
// Use real named exports so a regression in tree shaking will show up here.
const names = core.filter((n) => !['hydrateRoot', 'ViewTransition', 'addTransitionType'].includes(n))
await measure('riakuto, no hydrateRoot or ViewTransition', 16470, `export { ${names.join(', ')} } from './dist/index'`)
// The ceiling for this one is a third of React's react + react-dom (all) below (67.61 KiB / 3 = 22.54 KiB): never raise it past that.
await measure('riakuto/compat (all)', 22450, compatAll)
// What an application whose libraries bring a renderer of their own (React Three Fiber) aliases instead: `react` to
// riakuto/compat/renderers, and `its-fine`. riakuto/compat (all) above has none of it.
await measure('riakuto/compat/renderers + its-fine (all)', 24450, `
  export * as react from './dist/compat/renderers'
  export * as reactDom from './dist/compat/dom'
  export * as reactDomClient from './dist/compat/client'
  export * as jsxRuntime from './dist/compat/jsx-runtime'
  export * as itsFine from './dist/compat/its-fine'
`)
await measure('Counter', 11180, client(false))
await measure('Counter (compat)', 11500, client(true))
await measure('Counter (compat, external classes)', 12960, `import 'riakuto/compat/external-classes'; ${client(true)}`)

// A looser guard against accidentally pulling the client renderer into server builds.
await measure('Counter (compat SSR)', 9550, `
  import { useState } from './dist/compat/index'
  import { jsx } from './dist/compat/jsx-runtime'
  import { renderToString } from './dist/compat/server'
  ${counter}
  export const render = () => renderToString(jsx(Counter, {}))
`)

// For comparison, with no budget: React itself, and what each feature adds to the compat counter. docs/bundle-size.md
// quotes these ("Bundle size and tree shaking"); update them there when they move. The site measures its chart itself.
await measure('React: Counter', null, reactCounter)
await measure('React: react + react-dom (all)', null, reactAll)
const withFeature = (imports, render) => `
  import { useState, ${imports} } from './dist/compat/index'
  import { jsx } from './dist/compat/jsx-runtime'
  import { createRoot, hydrateRoot } from './dist/compat/client'
  import { createPortal } from './dist/compat/dom'
  ${counter}
  ${render}
`
await measure('Counter (compat) + Suspense and use', null, withFeature('Suspense, use', `
  globalThis.use = use
  createRoot(document.body).render(jsx(Suspense, { children: jsx(Counter, {}) }))
`))
await measure('Counter (compat) + createPortal', null, withFeature('', `
  createRoot(document.body).render(createPortal(jsx(Counter, {}), document.body))
`))
await measure('Counter (compat) + a class component', null, withFeature('Component', `
  class App extends Component { render() { return jsx(Counter, {}) } }
  createRoot(document.body).render(jsx(App, {}))
`))
await measure('Counter (compat) + hydrateRoot', null, withFeature('', `
  hydrateRoot(document.body, jsx(Counter, {}))
`))
await measure('Counter (compat) + a ref on a Fragment', null, withFeature('Fragment', `
  createRoot(document.body).render(jsx(Fragment, { ref: () => {}, children: jsx(Counter, {}) }))
`))
await measure('Counter (compat) + <ViewTransition>', null, withFeature('ViewTransition', `
  createRoot(document.body).render(jsx(ViewTransition, { children: jsx(Counter, {}) }))
`))

if (check && failed) process.exit(1)
