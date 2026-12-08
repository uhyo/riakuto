// Bundles the public entry point and reports its minified / gzipped / brotli size.
import { build } from 'esbuild'
import { gzipSync, brotliCompressSync } from 'node:zlib'

const out = await build({
  entryPoints: ['src/index.ts'],
  bundle: true,
  minify: true,
  format: 'esm',
  target: 'es2022',
  write: false,
})
const code = out.outputFiles[0].contents
const kb = (n) => (n / 1024).toFixed(2) + ' kB'
console.log(`min: ${kb(code.length)}  gzip: ${kb(gzipSync(code).length)}  brotli: ${kb(brotliCompressSync(code).length)}`)
