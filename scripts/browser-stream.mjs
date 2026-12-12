// Streams test/fixtures/stream-page.tsx to Chromium over HTTP, one Suspense boundary at a time, and looks
// at the document in between. The page has no script: the browser's HTML parser puts the content
// of a boundary in place of its fallback (`<template for>`, Declarative Partial Updates).
// Then the same page with a script that hydrates it, first while it is streaming and then once it is complete:
// the client must take over every node that the server sent, and build none.
// Needs a browser that has them (Chromium 150 or later): `npx playwright install chromium`.
import { build } from 'esbuild'
import { chromium } from 'playwright'
import { deepStrictEqual, strictEqual } from 'node:assert'
import { createServer } from 'node:http'
import { Readable } from 'node:stream'
import { fileURLToPath } from 'node:url'

const path = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url))
const alias = { 'riakuto/jsx-runtime': path('src/jsx-runtime.ts'), 'riakuto/server': path('src/server.ts'), riakuto: path('src/index.ts') }
const out = await build({
  entryPoints: [path('test/fixtures/stream-page.tsx')],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  jsx: 'automatic',
  jsxImportSource: 'riakuto',
  alias,
})
const client = await build({
  entryPoints: [path('test/fixtures/stream-client.tsx')],
  bundle: true,
  write: false,
  format: 'esm',
  jsx: 'automatic',
  jsxImportSource: 'riakuto',
  alias,
})
const { render, makeGates, prerendered, resumed } = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))

const values = { profile: 'Ada', posts: 'one,two', rows: 'r1,r2', meta: 'done' }
/** The gates of the page that is being streamed. */
let gates
/** Resolved when the script of the client may be sent. */
let script
const server = createServer(async (req, res) => {
  if (req.url === '/client.js') {
    await script
    res.setHeader('content-type', 'text/javascript')
    return res.end(client.outputFiles[0].text)
  }
  const hydrated = req.url.startsWith('/hydrate') ? '/client.js' : undefined
  res.setHeader('content-type', 'text/html; charset=utf-8')
  res.write('<!doctype html>')
  if (req.url === '/prerendered') {
    // The prelude of a prerender that was aborted before anything was ready, then what resume sends
    // in another request once everything is: the prelude is a whole document, so its templates come
    // after `</html>`, and the profile is finished from what the prerender had of it.
    const ctrl = new AbortController()
    const done = prerendered(makeGates(), ctrl.signal)
    setTimeout(() => ctrl.abort())
    const { prelude, postponed } = await done
    let html = ''
    for await (const chunk of prelude) html += new TextDecoder().decode(chunk)
    const g = makeGates()
    for (const k in g) g[k].open(values[k])
    res.write(html)
    Readable.fromWeb(await resumed(g, JSON.parse(JSON.stringify(postponed)))).pipe(res)
  } else if (req.url.endsWith('ready')) {
    // The same page with nothing left to wait for: one chunk, no fallbacks, nothing to patch.
    const g = makeGates()
    for (const k in g) g[k].open(values[k])
    const stream = await render(g, hydrated)
    await stream.allReady
    Readable.fromWeb(stream).pipe(res)
  } else {
    gates = makeGates()
    Readable.fromWeb(await render(gates, hydrated)).pipe(res)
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
    await page.waitForFunction(([name, value]) => !name || document.documentElement.textContent.includes(value.split(',')[0]) || document.querySelector(`meta[content="${value}"]`), [name, values[name]])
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

  // --- Prerender and resume ----------------------------------------------------------------------
  await page.goto(origin + '/prerendered')
  const resumedDom = await page.evaluate(dom)
  deepStrictEqual({ ...resumedDom, html: '' }, { html: '', instructions: 0, templates: 0, scripts: 0 })
  strictEqual(resumedDom.html, ready.html)
  deepStrictEqual(errors, [])
  console.log('browser prerender test passed')

  // --- Hydration ---------------------------------------------------------------------------------
  // Every node that a script makes is recorded: hydration makes none (but a comment, to keep its place).
  await page.addInitScript(() => {
    window.created = []
    for (const m of ['createElement', 'createElementNS', 'createTextNode']) {
      const make = Document.prototype[m]
      Document.prototype[m] = function (...args) {
        // Not what a development build makes in a document of its own, to compare attributes with.
        if (this === document) window.created.push(args.at(-1))
        return make.apply(this, args)
      }
    }
  })
  const open = (name) => page.evaluate(([name, value]) => window.gates[name].open(value), [name, values[name]])
  /** Clicks what `selector` finds until the handlers of the client are there, and tells whether the nodes are still `window[keep]`. */
  const heard = (selector, keep) =>
    page
      .waitForFunction(
        ([selector, keep]) => {
          const all = [...document.querySelectorAll(selector)]
          for (const el of all) el.click()
          return all.length && all.every((el) => el.dataset.heard) && (!keep || all.every((el, i) => el === window[keep][i]))
        },
        [selector, keep],
      )
      .then(() => true)
  const remember = (selector, as) => page.evaluate(([selector, as]) => void (window[as] = [...document.querySelectorAll(selector)]), [selector, as])
  const same = (selector, as) => page.evaluate(([selector, as]) => [...document.querySelectorAll(selector)].every((el, i) => el === window[as][i]), [selector, as])
  const settled = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 50))))
  const leftovers = () => {
    let n = 0
    const walker = document.createTreeWalker(document, NodeFilter.SHOW_PROCESSING_INSTRUCTION | NodeFilter.SHOW_COMMENT)
    while (walker.nextNode()) n++
    return { markers: n, templates: document.querySelectorAll('template').length, created: window.created }
  }

  // While the page is streaming: the script arrives after the shell.
  let send
  script = new Promise((r) => (send = r))
  await page.goto(origin + '/hydrate', { waitUntil: 'commit' })
  await page.waitForSelector('footer')
  await remember('h1, #count, #profile i, #rows td, footer', 'shell')
  send()
  await page.waitForFunction(() => window.hydrated)
  await page.click('#count')
  deepStrictEqual(
    await page.evaluate(() => [document.readyState, document.getElementById('count').textContent]),
    ['loading', '1'],
    'the shell is hydrated while the page is loading',
  )
  // The fallbacks are still the ones that the server sent.
  strictEqual(await same('h1, #count, #profile i, #rows td, footer', 'shell'), true)

  // The data of the client is there first: the content is hydrated as soon as the server's arrives.
  await open('profile')
  gates.profile.open(values.profile)
  strictEqual(await heard('#profile b'), true)
  await step(null, { profile: 'before AdaLoading posts… after', rows: ['first', 'Loading rows…'], meta: 'waiting', loading: true })

  // The content of the server is there first: it stays as it is until the client has its data.
  gates.rows.open(values.rows)
  await page.waitForFunction(() => document.querySelectorAll('#rows td').length === 3)
  await remember('#rows td:not(:first-child), #rows tr:not(:first-child) td', 'rows')
  await settled()
  await page.click('#rows tr:nth-child(2) td')
  strictEqual(await page.evaluate(() => document.querySelector('#rows tr:nth-child(2) td').dataset.heard), undefined)
  await open('rows')
  strictEqual(await heard('#rows tr:not(:first-child) td', 'rows'), true)

  // In the head.
  await open('meta')
  gates.meta.open(values.meta)
  await page.waitForFunction(() => document.querySelector('meta[name=state]').content === 'done')

  // The last one: the response ends, and the boundary is hydrated after that.
  gates.posts.open(values.posts)
  await page.waitForLoadState('load')
  await remember('#posts p', 'posts')
  await open('posts')
  strictEqual(await heard('#posts p', 'posts'), true)
  await page.click('#count')
  await step(null, { profile: 'before Adaonetwo after', rows: ['first', 'r1', 'r2'], meta: 'done', loading: false })
  strictEqual(await page.evaluate(() => document.getElementById('count').textContent), '2')
  deepStrictEqual(await page.evaluate(leftovers), { markers: 0, templates: 0, created: [] }, 'after hydrating the stream')

  // A page that is complete when the script runs.
  script = undefined
  await page.goto(origin + '/hydrate-ready')
  await remember('body *', 'all')
  await page.waitForFunction(() => window.hydrated)
  for (const name in values) await open(name)
  strictEqual(await heard('#profile b, #posts p, #rows tr:not(:first-child) td'), true)
  await page.click('#count')
  strictEqual(await page.evaluate(() => document.getElementById('count').textContent), '1')
  strictEqual(await same('body *', 'all'), true)
  deepStrictEqual(await page.evaluate(leftovers), { markers: 0, templates: 0, created: [] }, 'after hydrating the complete page')
  deepStrictEqual(errors, [])
  console.log('browser hydration test passed')
} catch (e) {
  failed = true
  console.error(`browser stream test FAILED\n${e.message}`)
} finally {
  await browser.close()
  server.closeAllConnections()
  server.close()
}
if (failed) process.exit(1)
