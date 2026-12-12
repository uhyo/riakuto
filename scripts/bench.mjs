// The js-framework-benchmark operations, run in Chromium on bench/keyed/riakuto built three times:
// on riakuto, on riakuto/compat and on React. Each is timed from the click until the DOM shows its
// result and the page has been laid out (painting is left out), and the median of several runs is
// reported with its ratio to React.
// `--check` fails when riakuto's ratio to React for an operation has grown past bench/baseline.json.
// Needs `npm run build` first and a browser: `npx playwright install chromium`.
import { build } from 'esbuild'
import { chromium } from 'playwright'
import { appendFileSync, readFileSync, existsSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const path = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url))
const check = process.argv.includes('--check')
const runs = Number(process.env.BENCH_RUNS ?? 10)

const variants = {
  riakuto: { riakuto: path('dist/index.js'), 'riakuto/jsx-runtime': path('dist/jsx-runtime.js') },
  'riakuto/compat': { riakuto: path('bench/compat.js'), 'riakuto/jsx-runtime': path('dist/compat/jsx-runtime.js') },
  react: { riakuto: path('bench/react.js'), 'riakuto/jsx-runtime': 'react/jsx-runtime' },
}

// Each operation is a list of clicks. Every click waits until the DOM shows what it did; the last one is
// timed. The clicks before it set the table up and warm the code up, as js-framework-benchmark does.
const row = (n, col) => `tbody>tr:nth-of-type(${n})>td:nth-of-type(${col})>a`
const run = ['#run', 'created']
const ops = {
  'create rows': [...Array(5).fill([run, ['#clear', 'cleared']]).flat(), run],
  'replace all rows': [...Array(5).fill(run), run],
  'partial update': [run, ...Array(3).fill(['#update', 'updated']), ['#update', 'updated']],
  'select row': [run, [row(2, 2), 'selected']],
  'swap rows': [run, ...Array(5).fill(['#swaprows', 'swapped']), ['#swaprows', 'swapped']],
  'remove row': [run, ...Array(5).fill([row(4, 3), 'removed']), [row(4, 3), 'removed']],
  'create many rows': [['#runlots', 'createdMany']],
  'append rows to large table': [run, ['#add', 'appended']],
  'clear rows': [run, ['#clear', 'cleared']],
}

// Runs in the page. `before` is what the table showed before the click.
const inPage = `
  const rows = () => document.querySelectorAll('tbody>tr')
  const cell = (n, col) => document.querySelector('tbody>tr:nth-of-type(' + n + ')>td:nth-of-type(' + col + ')')?.textContent
  const snapshot = () => ({ rows: rows().length, id1: cell(1, 1), id2: cell(2, 1), label1: cell(1, 2) })
  const done = {
    created: (b, a) => a.rows === 1000 && a.id1 !== b.id1,
    createdMany: (b, a) => a.rows === 10000,
    appended: (b, a) => a.rows === b.rows + 1000,
    cleared: (b, a) => a.rows === 0,
    updated: (b, a) => a.label1 !== b.label1,
    selected: () => document.querySelector('tbody>tr:nth-of-type(2)').className === 'danger',
    swapped: (b, a) => a.id2 !== b.id2,
    removed: (b, a) => a.rows === b.rows - 1,
  }
  // A message posted to itself arrives after any task already queued, such as a scheduler's next slice of rendering.
  const nextTask = () => new Promise((resolve) => {
    const channel = new MessageChannel()
    channel.port1.onmessage = () => resolve()
    channel.port2.postMessage(null)
  })
  window.benchClick = async (selector, expected) => {
    const before = snapshot()
    const target = document.querySelector(selector)
    if (!target) throw new Error('nothing to click at ' + selector)
    globalThis.gc?.()
    const start = performance.now()
    target.click()
    const deadline = start + 10000
    for (;;) {
      // Reading a size makes the browser lay the page out, so the time includes style and layout.
      document.body.offsetHeight
      if (done[expected](before, snapshot())) return performance.now() - start
      if (performance.now() > deadline) throw new Error(selector + ' did not lead to ' + expected)
      await nextTask()
    }
  }
`

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2
}

const browser = await chromium.launch({ args: ['--js-flags=--expose-gc'] })
const results = {}
try {
  for (const [name, alias] of Object.entries(variants)) {
    const out = await build({
      entryPoints: [path('bench/keyed/riakuto/src/main.jsx')],
      bundle: true,
      minify: true,
      write: false,
      format: 'iife',
      jsx: 'automatic',
      jsxImportSource: 'riakuto',
      alias,
      define: { 'process.env.NODE_ENV': '"production"' },
    })
    const app = out.outputFiles[0].text
    results[name] = {}
    for (const [op, clicks] of Object.entries(ops)) {
      const times = []
      for (let i = 0; i < runs; i++) {
        const page = await browser.newPage()
        const errors = []
        page.on('pageerror', (e) => errors.push(String(e)))
        await page.setContent('<!DOCTYPE html><div id="main"></div>')
        await page.addScriptTag({ content: inPage })
        await page.addScriptTag({ content: app })
        await page.waitForSelector('#run')
        let time
        for (const [selector, expected] of clicks) {
          time = await page.evaluate(([s, e]) => window.benchClick(s, e), [selector, expected])
        }
        if (errors.length) throw new Error(`${name}, ${op}: ${errors.join('\n')}`)
        times.push(time)
        await page.close()
      }
      results[name][op] = median(times)
    }
    console.error(`measured ${name}`)
  }
} finally {
  await browser.close()
}

const ratios = Object.fromEntries(Object.keys(ops).map((op) => [op, results.riakuto[op] / results.react[op]]))
const geomean = (xs) => Math.exp(xs.reduce((s, x) => s + Math.log(x), 0) / xs.length)
const baselinePath = path('bench/baseline.json')
const baseline = existsSync(baselinePath) ? JSON.parse(readFileSync(baselinePath, 'utf8')) : null
// A ratio may grow this much over its baseline before --check fails; a CI runner's timings move about.
// An operation that takes a few milliseconds also gets this much time on top, or its noise alone would fail it.
const tolerance = 1.3
const slack = 1

const ms = (t) => t.toFixed(1)
const lines = [
  `Median of ${runs} runs in Chromium, in milliseconds from the click until the DOM shows the result and is laid out.`,
  '',
  '| Operation | riakuto | riakuto/compat | React | riakuto ÷ React | Baseline |',
  '| --- | ---: | ---: | ---: | ---: | ---: |',
]
let failed = false
for (const op of Object.keys(ops)) {
  const base = baseline?.ratios[op]
  const over = base !== undefined && results.riakuto[op] > results.react[op] * base * tolerance + slack
  failed ||= over
  lines.push(
    `| ${op} | ${ms(results.riakuto[op])} | ${ms(results['riakuto/compat'][op])} | ${ms(results.react[op])} | ` +
      `${ratios[op].toFixed(2)} | ${base === undefined ? '' : base.toFixed(2)}${over ? ' **slower**' : ''} |`,
  )
}
lines.push(`| geometric mean | | | | ${geomean(Object.values(ratios)).toFixed(2)} | |`)
const table = lines.join('\n')
console.log(table)
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Benchmark\n\n${table}\n`)
if (process.env.BENCH_OUT) writeFileSync(process.env.BENCH_OUT, JSON.stringify({ runs, results, ratios }, null, 2) + '\n')

if (check) {
  if (!baseline) {
    console.error('no bench/baseline.json to check against')
    process.exitCode = 1
  } else if (failed) {
    console.error(`riakuto took more than ${tolerance}x its baseline ratio to React, plus ${slack} ms, in an operation above`)
    process.exitCode = 1
  }
}
