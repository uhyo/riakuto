// The compat projects of vitest.config.ts again, on the package as built in dist/: `npm run test:dist`.
// The build shortens the private Fiber fields (scripts/mangle.mjs), which the run on src/ cannot see.
import { defineConfig, type TestProjectInlineConfiguration } from 'vitest/config'
import { fileURLToPath } from 'node:url'
import base from './vitest.config.ts'

const src = fileURLToPath(new URL('./src/', import.meta.url))
const dist = fileURLToPath(new URL('./dist/', import.meta.url))

const projects = (base.test!.projects as TestProjectInlineConfiguration[])
  .filter((p) => p.test!.name!.startsWith('compat'))
  .map((p): TestProjectInlineConfiguration => {
    const aliases = (p.resolve?.alias ?? []) as { find: RegExp; replacement: string }[]
    return {
      ...p,
      resolve: {
        ...p.resolve,
        alias: aliases.map((a) =>
          a.replacement.startsWith(src) ? { ...a, replacement: dist + a.replacement.slice(src.length).replace(/\.ts$/, '.js') } : a,
        ),
      },
      test: { ...p.test, name: `${p.test!.name}-dist` },
    }
  })

export default defineConfig({ test: { projects } })
