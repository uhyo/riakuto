// How a bundle of the package is made and measured, and the programs that are measured against React. Used by
// scripts/size.mjs, and by the documentation site for the chart on its first page (site/scripts/sizes.mjs).
import { build } from 'esbuild'
import { gzipSync, brotliCompressSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))

/** Bundles `contents` (with paths relative to the repository) as a production bundle, minified. */
export async function bundle(contents) {
  const out = await build({
    stdin: { contents, resolveDir: root },
    bundle: true,
    minify: true,
    format: 'esm',
    target: 'es2022',
    write: false,
    metafile: true,
    // React reads it to choose its production build; riakuto's development code is removed either way.
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  const code = out.outputFiles[0].contents
  return {
    output: Object.values(out.metafile.outputs)[0],
    min: code.length,
    gzip: gzipSync(code).length,
    brotli: brotliCompressSync(code).length,
  }
}

export const counter = `
  function Counter() {
    const [n, set] = useState(0)
    return jsx('button', { children: n, onClick: () => set(n + 1) })
  }
`
/** A counter with `createRoot`, `useState` and the JSX runtime, on riakuto's own API or on compat. */
export const client = (compat) => `
  import { useState } from './dist/${compat ? 'compat/index' : 'index'}'
  import { jsx } from './dist/${compat ? 'compat/' : ''}jsx-runtime'
  import { createRoot } from './dist/${compat ? 'compat/client' : 'index'}'
  ${counter}
  createRoot(document.body).render(jsx(Counter, {}))
`
/** Everything that riakuto/compat has. */
export const compatAll = "export * from './scripts/compat-all'"

/** The same counter on React. */
export const reactCounter = `
  import { useState } from 'react'
  import { jsx } from 'react/jsx-runtime'
  import { createRoot } from 'react-dom/client'
  ${counter}
  createRoot(document.body).render(jsx(Counter, {}))
`
/** Everything that React has for the browser. */
export const reactAll = `
  export * from 'react'
  export * from 'react-dom'
  export * from 'react-dom/client'
  export * from 'react/jsx-runtime'
`
