// The conformance and ecosystem suites of vitest.config.ts, run in Chromium with Vitest's browser
// mode instead of jsdom: `npm run test:compat-browser`. Needs a browser: `npx playwright install chromium`.
import { defineConfig, type Plugin, type TestProjectInlineConfiguration } from 'vitest/config'
import { playwright } from '@vitest/browser-playwright'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import base from './vitest.config.ts'

const root = fileURLToPath(new URL('./', import.meta.url))

// Server rendering without a DOM, and Node streams: these stay in Node. So do React Server
// Components, whose test bundles the server and Flight's client with esbuild.
const serverOnly = ['test/conformance/server.test.tsx', 'test/conformance/server-stream.test.tsx', 'test/conformance/prerender.test.tsx', 'test/conformance/server-options.test.tsx', 'test/conformance/rsc.test.tsx']

// Vite pre-bundles the dependencies of the tests for the browser. Where a dependency imports
// `react`, the alias would put a copy of riakuto inside that bundle, apart from the one the tests
// import. Leaving the aliased modules out of the bundle makes both import the same module.
const keepAliasesOut = (aliases: { find: RegExp; replacement: string }[]) => ({
  name: 'keep-aliases-out-of-deps',
  resolveId(id: string) {
    const alias = aliases.find((a) => a.find.test(id))
    if (alias) return { id: '/' + alias.replacement.slice(root.length), external: true }
  },
})

// The stylesheets that the tests render, like `a.css` or `/s.css`, are not files, so each would fail
// to load. React (react-dom) makes a promise for each stylesheet it puts into the head and rejects it
// when the stylesheet fails to load, and nothing waits on that promise outside a commit that
// suspends: the failure became an unhandled rejection, which fails the run. It came only when the
// server's 404 arrived before the next test emptied the head (removing the link cancels the load),
// hence a failure in a run now and then. Here each of them is an empty stylesheet, as it would be a
// real one in an app, so none fails to load.
const emptyStylesheets = (): Plugin => ({
  name: 'empty-stylesheets',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      const path = (req.url ?? '').split('?')[0]
      if (!/^\/[\w.-]+\.css$/.test(path) || existsSync(root + path.slice(1))) return next()
      res.setHeader('Content-Type', 'text/css')
      res.end('')
    })
  },
})

const browser = () => ({
  enabled: true,
  headless: true,
  provider: playwright(),
  instances: [{ browser: 'chromium' as const }],
  screenshotFailures: false,
})

const projects = (base.test!.projects as TestProjectInlineConfiguration[])
  .filter((p) => p.test!.name !== 'unit')
  .map((p): TestProjectInlineConfiguration => {
    const aliases = (p.resolve?.alias ?? []) as { find: RegExp; replacement: string }[]
    return {
      ...p,
      plugins: [...(p.plugins ?? []), emptyStylesheets()],
      optimizeDeps: {
        rolldownOptions: {
          plugins: aliases.length ? [keepAliasesOut(aliases)] : [],
          // Vitest leaves `process.env.NODE_ENV` to run time here. React's CommonJS entries pick
          // a build by it, and the bundler then took what the production build exports for the
          // development one: emotion got `jsxDEV` from `react/jsx-dev-runtime` as undefined.
          transform: { define: { 'process.env.NODE_ENV': JSON.stringify(process.env.NODE_ENV || 'test') } },
        },
      },
      test: {
        ...p.test,
        name: `${p.test!.name}-browser`,
        exclude: serverOnly,
        setupFiles: [...((p.test!.setupFiles as string[] | undefined) ?? []).map((f) => f.replace(/guard\.ts$/, 'guard-browser.ts')), 'test/conformance/pointer-browser.ts'],
        server: undefined,
        browser: browser(),
      },
    }
  })

export default defineConfig({ test: { projects } })
