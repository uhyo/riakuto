// `npm run test:react-suite`: runs React's own tests on the real React and on riakuto/compat, and
// lists the tests that pass on React but not on riakuto.
//
//   node scripts/react-suite.mjs            fetch the tests if needed, run both, compare
//   node scripts/react-suite.mjs --compare  compare the results of the last run again
//   node scripts/react-suite.mjs -- <file filter>   run only the files that match
//
// A test that fails on the real React is left out: what the harness offers it is not enough (the
// noop renderer, React's internals, its mock Scheduler, an API of another build), so its result
// on riakuto would say nothing. Results go to .react-tests-results/: react.json, riakuto.json and
// report.md.
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const out = `${root}.react-tests-results`
const args = process.argv.slice(2)
const filter = args.includes('--') ? args.slice(args.indexOf('--') + 1) : []

if (!args.includes('--compare')) {
  execFileSync('node', ['scripts/fetch-react-tests.mjs'], { cwd: root, stdio: 'inherit' })
  mkdirSync(out, { recursive: true })
  for (const project of ['react', 'riakuto']) {
    console.log(`Running React's tests on ${project}…`)
    spawnSync(
      'npx',
      ['vitest', 'run', '--config', 'vitest.react-suite.config.ts', '--project', project, '--reporter=json', `--outputFile=${out}/${project}.json`, ...filter],
      { cwd: root, stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, CI: '1' } },
    )
  }
}

const read = (project) => {
  const json = JSON.parse(readFileSync(`${out}/${project}.json`, 'utf8'))
  const tests = new Map()
  for (const file of json.testResults) {
    const name = file.name.replace(/^.*[\\/]packages[\\/]/, '')
    for (const t of file.assertionResults) {
      const messages = t.failureMessages ?? []
      tests.set(`${name} > ${t.fullName}`, {
        file: name,
        name: t.fullName,
        status: t.status,
        hard: messages.filter((m) => !m.startsWith('Error: [SOFT]')),
        soft: messages.filter((m) => m.startsWith('Error: [SOFT]')),
      })
    }
  }
  return tests
}

const react = read('react')
const riakuto = read('riakuto')
const kinds = (t) => new Set(t.soft.flatMap((m) => [...m.matchAll(/(?:^Error: \[SOFT\] |\n---\n)(LOG|CONSOLE):/g)].map((x) => x[1])))

const result = { total: react.size, compared: 0, pass: 0, differ: [], log: [], console: [], harness: [], missing: [] }
for (const [key, r] of react) {
  // Compared: the test passed on React, or failed there only on a soft check.
  if (r.status !== 'passed' && !(r.status === 'failed' && r.hard.length === 0)) continue
  result.compared++
  const k = riakuto.get(key)
  if (!k) {
    result.missing.push({ key })
    continue
  }
  if (k.hard.some((m) => m.includes('react-suite: '))) {
    // What the harness cannot give riakuto, such as React's internals.
    result.harness.push({ key, message: k.hard[0] })
    continue
  }
  if (k.hard.length) {
    result.differ.push({ key, file: k.file, name: k.name, message: k.hard[0] })
    continue
  }
  const reactKinds = kinds(r)
  const extra = [...kinds(k)].filter((x) => !reactKinds.has(x))
  if (extra.includes('LOG')) result.log.push({ key, message: k.soft[0] })
  else if (extra.includes('CONSOLE')) result.console.push({ key, message: k.soft[0] })
  else result.pass++
}

const first = (m) => m.split('\n').slice(0, 3).join(' ').replace(/\s+/g, ' ').slice(0, 300)
const lines = [
  `# React's tests on riakuto/compat`,
  '',
  `React's tests: ${result.total}. Passing on React (compared): ${result.compared}.`,
  `On riakuto: ${result.pass} pass, ${result.differ.length} fail, ${result.log.length} differ only in what they log (render order or count), ${result.console.length} differ only in console warnings, ${result.harness.length} use React's internals.`,
  '',
  '## Failing on riakuto',
  '',
]
const byFile = Map.groupBy(result.differ, (d) => d.file)
for (const [file, tests] of [...byFile].sort((a, b) => b[1].length - a[1].length)) {
  lines.push(`### ${file} (${tests.length})`, '')
  for (const t of tests) lines.push(`- ${t.name}: ${first(t.message)}`)
  lines.push('')
}
lines.push('## Only what is logged differs', '')
for (const t of result.log) lines.push(`- ${t.key}: ${first(t.message)}`)
lines.push('', '## Only console warnings differ', '')
for (const t of result.console) lines.push(`- ${t.key}: ${first(t.message)}`)
lines.push('', "## Using React's internals", '')
for (const t of result.harness) lines.push(`- ${t.key}: ${first(t.message)}`)
if (result.missing.length) lines.push('', '## Not run on riakuto', '', ...result.missing.map((t) => `- ${t.key}`))
writeFileSync(`${out}/report.md`, lines.join('\n') + '\n')
console.log(lines.slice(2, 4).join('\n'))
console.log(`Report: .react-tests-results/report.md`)
