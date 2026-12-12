// Measure the package after its build, including private field shortening. Each entry is
// bundled independently so we also catch code retained by a small set of named imports.
import { build } from 'esbuild'
import { gzipSync, brotliCompressSync } from 'node:zlib'

const check = process.argv.includes('--check')
const kb = (n) => (n / 1024).toFixed(2) + ' KiB'
let failed = false

async function measure(name, budget, contents) {
  const out = await build({
    stdin: { contents, resolveDir: process.cwd() },
    bundle: true,
    minify: true,
    format: 'esm',
    target: 'es2022',
    write: false,
    metafile: true,
  })
  const [output] = Object.values(out.metafile.outputs)
  const code = out.outputFiles[0].contents
  const gzip = gzipSync(code).length
  const over = gzip > budget
  // Production bundles must contain no warnings or component stacks.
  const dev = output.inputs['dist/dev.js']?.bytesInOutput ?? 0
  failed ||= over || dev > 0
  console.log(
    `${name.padEnd(42)} min: ${kb(code.length)}  gzip: ${kb(gzip)}  brotli: ${kb(brotliCompressSync(code).length)}` +
      (check ? `  budget: ${kb(budget)} ${over ? 'EXCEEDED' : 'ok'}` : '') +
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
const core = await measure('riakuto', 16700, "export * from './dist/index'")
// Use real named exports so a regression in tree shaking will show up here.
const names = core.filter((n) => !['hydrateRoot', 'ViewTransition', 'addTransitionType'].includes(n))
await measure('riakuto, no hydrateRoot or ViewTransition', 12880, `export { ${names.join(', ')} } from './dist/index'`)
await measure('riakuto/compat (all)', 18600, "export * from './scripts/compat-all'")
await measure('Counter', 10620, client(false))
await measure('Counter (compat)', 10960, client(true))
await measure('Counter (compat, external classes)', 12420, `import 'riakuto/compat/external-classes'; ${client(true)}`)

// A looser guard against accidentally pulling the client renderer into server builds.
await measure('Counter (compat SSR)', 9000, `
  import { useState } from './dist/compat/index'
  import { jsx } from './dist/compat/jsx-runtime'
  import { renderToString } from './dist/compat/server'
  ${counter}
  export const render = () => renderToString(jsx(Counter, {}))
`)

if (check && failed) process.exit(1)
