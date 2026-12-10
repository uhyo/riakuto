// Streams test/fixtures/stream-page.tsx to Chromium over HTTP, one Suspense boundary at a time, and looks
// at the document in between. The page has no script: the browser's HTML parser puts the content
// of a boundary in place of its fallback (`<template for>`, Declarative Partial Updates).
// Needs a browser that has them (Chromium 150 or later): `npx playwright install chromium`.
import { build } from 'esbuild'
import { chromium } from 'playwright'
import { deepStrictEqual, strictEqual } from 'node:assert'
import { createServer } from 'node:http'
import { Readable } from 'node:stream'
import { fileURLToPath } from 'node:url'

const path = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url))
const out = await build({
  entryPoints: [path('test/fixtures/stream-page.tsx')],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  jsx: 'automatic',
  jsxImportSource: 'riakuto',
  alias: { 'riakuto/jsx-runtime': path('src/jsx-runtime.ts'), 'riakuto/server': path('src/server.ts'), riakuto: path('src/index.ts') },
})
const { render, makeGates } = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))

const values = { profile: 'Ada', posts: 'one,two', rows: 'r1,r2', meta: 'done' }
/** The gates of the page that is being streamed. */
let gates
const server = createServer(async (req, res) => {
  res.setHeader('content-type', 'text/html; charset=utf-8')
  res.write('<!doctype html>')
  if (req.url === '/ready') {
    // The same page with nothing left to wait for: one chunk, no fallbacks, nothing to patch.
    const g = makeGates()
    for (const k in g) g[k].open(values[k])
    const stream = await render(g)
    await stream.allReady
    Readable.fromWeb(stream).pipe(res)
  } else {
    gates = makeGates()
    Readable.fromWeb(await render(gates)).pipe(res)
  }
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const origin = `http://127.0.0.1:${server.address().port}`

const state = () => ({
  profile: document.getElementById('profile').textContent,
  rows: [...document.querySelectorAll('#rows td')].map((e) => e.textContent),
  meta: document.querySelector('meta[name=state]').content,
  loading: document.readyState === 'loading',
})

const browser = await chromium.launch()
let failed = false
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto(origin + '/', { waitUntil: 'commit' })
  await page.waitForSelector('footer')
  const step = async (name, expected) => {
    if (name) gates[name].open(values[name])
    await page.waitForFunction(([name, value]) => !name || document.documentElement.textContent.includes(value.split(',')[0]) || document.querySelector(`meta[content=${value}]`), [name, values[name]])
    deepStrictEqual(await page.evaluate(state), expected, `after ${name || 'the shell'}`)
  }

  await step(null, { profile: 'before Loading profile… after', rows: ['first', 'Loading rows…'], meta: 'waiting', loading: true })
  // A boundary with another one inside, which is then still waiting.
  await step('profile', { profile: 'before AdaLoading posts… after', rows: ['first', 'Loading rows…'], meta: 'waiting', loading: true })
  // Table rows, which a parser only accepts inside of a table.
  await step('rows', { profile: 'before AdaLoading posts… after', rows: ['first', 'r1', 'r2'], meta: 'waiting', loading: true })
  // In the head, from a template in the body.
  await step('meta', { profile: 'before AdaLoading posts… after', rows: ['first', 'r1', 'r2'], meta: 'done', loading: true })
  gates.posts.open(values.posts)
  // That was the last one, so the response ends.
  await page.waitForLoadState('load')
  await step(null, { profile: 'before Adaonetwo after', rows: ['first', 'r1', 'r2'], meta: 'done', loading: false })

  const dom = () => {
    let instructions = 0
    const walker = document.createTreeWalker(document, NodeFilter.SHOW_PROCESSING_INSTRUCTION)
    while (walker.nextNode()) instructions++
    return { html: document.documentElement.innerHTML, instructions, templates: document.querySelectorAll('template').length, scripts: document.scripts.length }
  }
  const streamed = await page.evaluate(dom)
  await page.goto(origin + '/ready')
  const ready = await page.evaluate(dom)
  // Nothing of the patching is left, and the document is the one that the browser builds from the
  // page that was complete when it was sent.
  deepStrictEqual({ ...streamed, html: '' }, { html: '', instructions: 0, templates: 0, scripts: 0 })
  strictEqual(streamed.html, ready.html)
  strictEqual(ready.html.includes('<!--$--><b>Ada</b><div id="posts"><!--$--><p>one</p><p>two</p><!--/$--></div><!--/$-->'), true)
  deepStrictEqual(errors, [])
  console.log('browser stream test passed')
} catch (e) {
  failed = true
  console.error(`browser stream test FAILED\n${e.message}`)
} finally {
  await browser.close()
  server.closeAllConnections()
  server.close()
}
if (failed) process.exit(1)
