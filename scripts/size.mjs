// Bundles the public entry points and reports their minified / gzipped / brotli size.
// With --check, fails when an entry point exceeds its gzip budget, or has development-only code in it.
import { build } from 'esbuild'
import { gzipSync, brotliCompressSync } from 'node:zlib'

/** Gzip budgets in bytes. Raise one deliberately, in the same change that needs it. */
const entries = [
  { name: 'riakuto', file: 'src/index.ts', budget: 16780 },
  // What an application gets that does not call hydrateRoot and has no <ViewTransition>: a bundler
  // leaves src/hydrate.ts and src/transition.ts out.
  { name: 'riakuto, no hydrateRoot or ViewTransition', file: 'src/index.ts', budget: 12950, without: /[\\/]src[\\/](hydrate|transition)\.ts$/ },
  // Everything an app aliased to riakuto/compat loads: react + react-dom + react-dom/client + jsx-runtime.
  { name: 'riakuto/compat (all)', file: 'scripts/compat-all.ts', budget: 18850 },
]

/** Leaves a module out, as tree shaking does when nothing of it is used. */
const leaveOut = (filter) => ({
  name: 'leave-out',
  setup(build) {
    build.onLoad({ filter }, () => ({ contents: 'export {}' }))
  },
})

const check = process.argv.includes('--check')
const kb = (n) => (n / 1024).toFixed(2) + ' kB'
let failed = false
for (const { name, file, budget, without } of entries) {
  const out = await build({
    entryPoints: [file],
    bundle: true,
    minify: true,
    format: 'esm',
    target: 'es2022',
    write: false,
    metafile: true,
    logLevel: 'silent',
    plugins: without ? [leaveOut(without)] : [],
  })
  const code = out.outputFiles[0].contents
  const gzip = gzipSync(code).length
  const over = gzip > budget
  // The bundles are production builds (esbuild sets NODE_ENV when it minifies): the warnings must be gone.
  const dev = Object.values(out.metafile.outputs).reduce((n, o) => n + (o.inputs['src/dev.ts']?.bytesInOutput ?? 0), 0)
  failed ||= over || dev > 0
  console.log(
    `${name.padEnd(42)} min: ${kb(code.length)}  gzip: ${kb(gzip)}  brotli: ${kb(brotliCompressSync(code).length)}` +
      (check ? `  budget: ${kb(budget)} ${over ? 'EXCEEDED' : 'ok'}` : '') +
      (dev ? `  ${dev} bytes of src/dev.ts are in it` : ''),
  )
}
if (check && failed) process.exit(1)
