// How a bundle of the package is made and measured, and the programs that are measured against React. Used by
// scripts/size.mjs, and by the documentation site for the chart on its first page (site/scripts/sizes.mjs).
import { build } from 'esbuild'
import { gzipSync, brotliCompressSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))

/**
 * Bundles `contents` (with paths relative to the repository) as a production bundle, minified. `options` are more
 * options of esbuild, or other ones.
 */
export async function bundle(contents, options) {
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
    ...options,
  })
  const code = out.outputFiles[0].contents
  return {
    text: out.outputFiles[0].text,
    output: Object.values(out.metafile.outputs)[0],
    min: code.length,
    gzip: gzipSync(code).length,
    // Only measured when it is asked for: it takes longer than the bundle does.
    get brotli() {
      return brotliCompressSync(code).length
    },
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

/**
 * The bundles that have a budget, as `[name, gzip budget in bytes, program]`. Raise a budget deliberately, in the
 * same change that needs it. scripts/order-search.mjs makes the sum of these small.
 */
export const budgeted = [
  ['riakuto', 19700, "export * from './dist/index'"],
  // Without what only some applications use. Named exports, so that a regression in tree shaking shows up here: `names`
  // is given every export of riakuto.
  ['riakuto, no hydrateRoot or ViewTransition', 15970, (names) => `export { ${names.filter((n) => !['hydrateRoot', 'ViewTransition', 'addTransitionType'].includes(n)).join(', ')} } from './dist/index'`],
  // The ceiling for this one is a third of React's react + react-dom (all) (67.61 KiB / 3 = 22.54 KiB): never raise it past that.
  ['riakuto/compat (all)', 21890, compatAll],
  // What an application whose libraries bring a renderer of their own (React Three Fiber) aliases instead: `react` to
  // riakuto/compat/renderers, and `its-fine`. riakuto/compat (all) above has none of it.
  [
    'riakuto/compat/renderers + its-fine (all)',
    23800,
    `
  export * as react from './dist/compat/renderers'
  export * as reactDom from './dist/compat/dom'
  export * as reactDomClient from './dist/compat/client'
  export * as jsxRuntime from './dist/compat/jsx-runtime'
  export * as itsFine from './dist/compat/its-fine'
`,
  ],
  ['Counter', 10770, client(false)],
  ['Counter (compat)', 11080, client(true)],
  ['Counter (compat, external classes)', 12540, `import 'riakuto/compat/external-classes'; ${client(true)}`],
  // A looser guard against accidentally pulling the client renderer into server builds.
  [
    'Counter (compat SSR)',
    9230,
    `
  import { useState } from './dist/compat/index'
  import { jsx } from './dist/compat/jsx-runtime'
  import { renderToString } from './dist/compat/server'
  ${counter}
  export const render = () => renderToString(jsx(Counter, {}))
`,
  ],
]
