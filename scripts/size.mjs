// Measure the package after its build, including private field shortening. Each entry is
// bundled independently so we also catch code retained by a small set of named imports.
import { build } from 'esbuild'
import { gzipSync, brotliCompressSync } from 'node:zlib'

const check = process.argv.includes('--check')
const kb = (n) => (n / 1024).toFixed(2) + ' KiB'
let failed = false

// A budget of null measures without checking: for comparisons, which the docs quote.
async function measure(name, budget, contents) {
  const out = await build({
    stdin: { contents, resolveDir: process.cwd() },
    bundle: true,
    minify: true,
    format: 'esm',
    target: 'es2022',
    write: false,
    metafile: true,
    // React reads it to choose its production build; riakuto's development code is removed either way.
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  const [output] = Object.values(out.metafile.outputs)
  const code = out.outputFiles[0].contents
  const gzip = gzipSync(code).length
  const over = budget !== null && gzip > budget
  // Production bundles must contain no warnings or component stacks.
  const dev = output.inputs['dist/dev.js']?.bytesInOutput ?? 0
  failed ||= over || dev > 0
  console.log(
    `${name.padEnd(42)} min: ${kb(code.length)}  gzip: ${kb(gzip)}  brotli: ${kb(brotliCompressSync(code).length)}` +
      (check && budget !== null ? `  budget: ${kb(budget)} ${over ? 'EXCEEDED' : 'ok'}` : '') +
      (dev ? `  ${dev} bytes of dist/dev.js are in it` : ''),
  )
  return output.exports
}

const counter = `
  function Counter() {
    const [n, set] = useState(0)
    return jsx('button', { children: n, onClick: () => set(n + 1) })
  }
`
const client = (compat) => `
  import { useState } from './dist/${compat ? 'compat/index' : 'index'}'
  import { jsx } from './dist/${compat ? 'compat/' : ''}jsx-runtime'
  import { createRoot } from './dist/${compat ? 'compat/client' : 'index'}'
  ${counter}
  createRoot(document.body).render(jsx(Counter, {}))
`

// Gzip budgets in bytes. Raise one deliberately, in the same change that needs it.
const core = await measure('riakuto', 16620, "export * from './dist/index'")
// Use real named exports so a regression in tree shaking will show up here.
const names = core.filter((n) => !['hydrateRoot', 'ViewTransition', 'addTransitionType'].includes(n))
await measure('riakuto, no hydrateRoot or ViewTransition', 12870, `export { ${names.join(', ')} } from './dist/index'`)
await measure('riakuto/compat (all)', 18500, "export * from './scripts/compat-all'")
await measure('Counter', 9920, client(false))
await measure('Counter (compat)', 10250, client(true))
await measure('Counter (compat, external classes)', 11730, `import 'riakuto/compat/external-classes'; ${client(true)}`)

// A looser guard against accidentally pulling the client renderer into server builds.
await measure('Counter (compat SSR)', 8900, `
  import { useState } from './dist/compat/index'
  import { jsx } from './dist/compat/jsx-runtime'
  import { renderToString } from './dist/compat/server'
  ${counter}
  export const render = () => renderToString(jsx(Counter, {}))
`)

// For comparison, with no budget: React itself, and what each feature adds to the compat counter. The docs quote
// these (README.md, "Bundle size and tree shaking"); update them there when they move.
const react = `
  import { useState } from 'react'
  import { jsx } from 'react/jsx-runtime'
  import { createRoot } from 'react-dom/client'
  ${counter}
  createRoot(document.body).render(jsx(Counter, {}))
`
await measure('React: Counter', null, react)
await measure('React: react + react-dom (all)', null, `
  export * from 'react'
  export * from 'react-dom'
  export * from 'react-dom/client'
  export * from 'react/jsx-runtime'
`)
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
await measure('Counter (compat) + createPortal', null, withFeature('Fragment', `
  createRoot(document.body).render(createPortal(jsx(Counter, {}), document.body))
`))
await measure('Counter (compat) + a class component', null, withFeature('Component', `
  class App extends Component { render() { return jsx(Counter, {}) } }
  createRoot(document.body).render(jsx(App, {}))
`))
await measure('Counter (compat) + hydrateRoot', null, withFeature('Fragment', `
  hydrateRoot(document.body, jsx(Counter, {}))
`))
await measure('Counter (compat) + <ViewTransition>', null, withFeature('ViewTransition', `
  createRoot(document.body).render(jsx(ViewTransition, { children: jsx(Counter, {}) }))
`))

if (check && failed) process.exit(1)
