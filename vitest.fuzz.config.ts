// The differential fuzzer of test/fuzz: React and riakuto/compat in one process, so nothing is aliased.
// Kept out of `npm test` because it is random and slow by design: `npm run test:fuzz`.
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: { name: 'fuzz', environment: 'jsdom', include: ['test/fuzz/**/*.test.ts'] },
})
