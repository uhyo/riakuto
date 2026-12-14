import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'
import { transformAsync } from '@babel/core'

const src = (p: string) => fileURLToPath(new URL(`./src/${p}`, import.meta.url))
const test = (p: string) => fileURLToPath(new URL(`./test/${p}`, import.meta.url))

// Tests written against the React API (test/conformance, test/ecosystem) run twice: once on real
// React, which proves the test itself is right, and once with `react` aliased to riakuto/compat.
const shared = ['test/conformance/**/*.test.tsx', 'test/ecosystem/**/*.test.tsx']
// Libraries that bring a renderer of their own (React Three Fiber): these run on React and on riakuto/compat/renderers,
// the entry point for such an application, which runs all of the tests above as well.
const renderers = ['test/renderers/**/*.test.tsx']

// Vitest resolves dependencies as Node would (the `node` export condition, no `module` one), which
// often selects a CommonJS build. Vite merges condition lists, so `node` can only be taken out by
// a plugin that runs after Vitest's own.
const browserConditions = {
  name: 'browser-conditions',
  configEnvironment: {
    order: 'post' as const,
    handler(_name: string, config: { resolve?: { conditions?: string[] } }) {
      ;(config.resolve ??= {}).conditions = ['module', 'browser', 'development|production']
    },
  },
}
// test/conformance/compiler.test.tsx is compiled by React Compiler first, as an application's code would
// be: its components and hooks import their memo cache from `react/compiler-runtime`. A component that
// the compiler cannot compile fails the test file instead of being left as it is.
const reactCompiler = {
  name: 'react-compiler',
  enforce: 'pre' as const,
  async transform(code: string, id: string) {
    if (!/[\\/]test[\\/]conformance[\\/]compiler\.test\.tsx$/.test(id)) return
    const out = await transformAsync(code, {
      filename: id,
      babelrc: false,
      configFile: false,
      parserOpts: { plugins: ['jsx', 'typescript'] },
      plugins: [['babel-plugin-react-compiler', { target: '19', panicThreshold: 'all_errors' }]],
      sourceMaps: true,
    })
    return { code: out!.code!, map: out!.map }
  },
}
const reactJsx = { jsx: { runtime: 'automatic' as const, importSource: 'react' } }

/** A project that runs `include` with `react` aliased to `entry`, and the rest of React to riakuto's compat. */
const compat = (name: string, entry: string, include: string[]) => ({
  oxc: reactJsx,
  define: { __RIAKUTO__: 'true' },
  resolve: {
    // Prefer ES module builds, as a bundler for the browser would: only those can be aliased.
    mainFields: ['module', 'main'],
    alias: [
      { find: /^react\/jsx-(dev-)?runtime$/, replacement: src('compat/jsx-runtime.ts') },
      { find: /^react\/compiler-runtime$/, replacement: src('compat/compiler-runtime.ts') },
      { find: /^react$/, replacement: src(entry) },
      { find: /^react-dom\/client$/, replacement: src('compat/client.ts') },
      { find: /^react-dom\/server$/, replacement: src('compat/server.ts') },
      { find: /^react-dom\/static$/, replacement: src('compat/static.ts') },
      { find: /^react-dom\/test-utils$/, replacement: src('compat/test-utils.ts') },
      { find: /^react-dom$/, replacement: src('compat/dom.ts') },
      { find: /^its-fine$/, replacement: src('compat/its-fine.ts') },
      { find: /^use-sync-external-store(\/.*)?$/, replacement: test('ecosystem/shims/use-sync-external-store.ts') },
    ],
  },
  plugins: [reactCompiler, browserConditions],
  test: {
    name,
    environment: 'jsdom',
    include,
    setupFiles: ['test/conformance/setup.ts', 'test/conformance/guard.ts'],
    // Dependencies must go through Vite so that their `react` imports are aliased too.
    server: { deps: { inline: true } },
  },
  })

export default defineConfig({
  test: {
    projects: [
      {
        oxc: { jsx: { runtime: 'automatic', importSource: 'riakuto' } },
        resolve: {
          alias: [
            { find: /^riakuto\/jsx-(dev-)?runtime$/, replacement: src('jsx-runtime.ts') },
            { find: /^riakuto\/compiler-runtime$/, replacement: src('compiler-runtime.ts') },
            { find: /^riakuto\/server$/, replacement: src('server.ts') },
            { find: /^riakuto$/, replacement: src('index.ts') },
          ],
        },
        test: { name: 'unit', environment: 'jsdom', include: ['test/*.test.tsx'] },
      },
      compat('compat', 'compat/index.ts', shared),
      compat('compat-renderers', 'compat/renderers.ts', [...shared, ...renderers]),
      {
        oxc: reactJsx,
        define: { __RIAKUTO__: 'false' },
        plugins: [reactCompiler],
        test: { name: 'react', environment: 'jsdom', include: [...shared, ...renderers], setupFiles: ['test/conformance/setup.ts'] },
      },
    ],
  },
})
