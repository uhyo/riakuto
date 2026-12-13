// Fetches React's own test files for `npm run test:react-suite` into .react-tests/ (not committed).
// It takes the tag of the React version that is installed, so that the tests describe the React that
// they are compared with. Only the tests and the few files that the harness reads are checked out.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const dir = `${root}.react-tests`
const { version } = createRequire(import.meta.url)('react/package.json')
const tag = `v${version}`
const stamp = `${dir}/.tag`

if (existsSync(stamp) && readFileSync(stamp, 'utf8').trim() === tag && !process.argv.includes('--force')) {
  console.log(`React tests for ${tag} are already in .react-tests/`)
  process.exit(0)
}
rmSync(dir, { recursive: true, force: true })
const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'inherit' })
execFileSync('git', ['clone', '--depth=1', '--filter=blob:none', '--sparse', '--branch', tag, 'https://github.com/facebook/react.git', dir], { stdio: 'inherit' })
git('sparse-checkout', 'set', '--no-cone',
  '/packages/react/src/__tests__/',
  '/packages/react-dom/src/__tests__/',
  '/packages/react-reconciler/src/__tests__/',
  '/packages/use-sync-external-store/src/__tests__/',
  '/packages/react-dom/src/test-utils/',
  '/packages/shared/ReactFeatureFlags.js',
  '/LICENSE',
)
execFileSync('sh', ['-c', `echo ${tag} > .tag`], { cwd: dir })
console.log(`Fetched React's tests for ${tag} into .react-tests/`)
