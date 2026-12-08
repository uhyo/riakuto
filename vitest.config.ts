import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'

const src = (p: string) => fileURLToPath(new URL(`./src/${p}`, import.meta.url))

export default defineConfig({
  oxc: { jsx: { runtime: 'automatic', importSource: 'riakuto' } },
  resolve: {
    alias: [
      { find: /^riakuto\/jsx-(dev-)?runtime$/, replacement: src('jsx-runtime.ts') },
      { find: /^riakuto$/, replacement: src('index.ts') },
    ],
  },
  test: { environment: 'jsdom' },
})
