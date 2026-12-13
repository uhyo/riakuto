// `npm run test:react-suite`: React's own tests (fetched into .react-tests/ by
// scripts/fetch-react-tests.mjs), run once on the real React and once on riakuto/compat. The
// harness in test/react-suite/ runs each file; scripts/react-suite.mjs compares the two runs.
import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'

const src = (p: string) => fileURLToPath(new URL(`./src/${p}`, import.meta.url))
const harness = fileURLToPath(new URL('./test/react-suite/harness.ts', import.meta.url))

const include = ['.react-tests/packages/{react,react-dom,react-reconciler,use-sync-external-store}/src/__tests__/*-test{,.internal}.js']

// A test file of React is not loaded as a module: the harness reads it and runs it as Jest would.
const reactTests = {
  name: 'react-tests',
  enforce: 'pre' as const,
  load(id: string) {
    if (!/[\\/]\.react-tests[\\/].*-test(\.internal)?\.js$/.test(id)) return
    return `import { runFile } from ${JSON.stringify(harness)}\nawait runFile(${JSON.stringify(id)})\n`
  },
}

const test = {
  environment: 'jsdom',
  include,
  globals: true,
  testTimeout: 10_000,
  hookTimeout: 10_000,
  // React's test files expect a fresh window for each file.
  isolate: true,
}

export default defineConfig({
  test: {
    dangerouslyIgnoreUnhandledErrors: true,
    globalSetup: ['test/react-suite/global-setup.ts'],
    projects: [
      {
        define: { __RIAKUTO__: 'false' },
        plugins: [reactTests],
        test: { ...test, name: 'react' },
      },
      {
        define: { __RIAKUTO__: 'true' },
        plugins: [reactTests],
        resolve: {
          mainFields: ['module', 'main'],
          alias: [
            { find: /^react\/jsx-(dev-)?runtime$/, replacement: src('compat/jsx-runtime.ts') },
            { find: /^react\/compiler-runtime$/, replacement: src('compat/compiler-runtime.ts') },
            { find: /^react$/, replacement: src('compat/index.ts') },
            { find: /^react-dom\/client$/, replacement: src('compat/client.ts') },
            { find: /^react-dom\/server$/, replacement: src('compat/server.ts') },
            { find: /^react-dom\/static$/, replacement: src('compat/static.ts') },
            { find: /^react-dom\/test-utils$/, replacement: src('compat/test-utils.ts') },
            { find: /^react-dom$/, replacement: src('compat/dom.ts') },
            {
              find: /^use-sync-external-store(\/.*)?$/,
              replacement: fileURLToPath(new URL('./test/ecosystem/shims/use-sync-external-store.ts', import.meta.url)),
            },
          ],
        },
        test: { ...test, name: 'riakuto', server: { deps: { inline: true } } },
      },
    ],
  },
})
