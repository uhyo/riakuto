// Runs test/browser/app.tsx in Chromium with real clicks and key presses, once on React and once
// with `react` aliased to riakuto/compat, and expects the same results from both.
// Needs a browser: `npx playwright install chromium`.
import { build } from 'esbuild'
import { chromium } from 'playwright'
import { deepStrictEqual } from 'node:assert'
import { fileURLToPath } from 'node:url'

const path = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url))
const targets = {
  react: {},
  riakuto: {
    'react/jsx-runtime': path('src/compat/jsx-runtime.ts'),
    'react-dom/client': path('src/compat/client.ts'),
    'react-dom': path('src/compat/dom.ts'),
    react: path('src/compat/index.ts'),
  },
}

async function run(page, name) {
  const value = (id) => page.$eval('#' + id, (e) => e.value)
  const caret = (id) => page.$eval('#' + id, (e) => e.selectionStart)
  const text = (id) => page.textContent('#' + id)
  const got = {}

  // One click, three handlers that each set state. React renders after the capture handlers and
  // again after the others, never between a child's handler and its parent's.
  const before = await page.evaluate(() => window.report.renders())
  await page.click('#batch')
  got.batching = await page.evaluate((before) => {
    const r = window.report
    return { parentSaw: r.parentSaw, rendersInBetween: r.rendersInBetween - before, renders: r.renders() - before }
  }, before)
  got.batchingResult = await text('batch')

  // The same when the handlers are on both sides of a portal. The click also focuses the button,
  // which its React parent hears about as well.
  const beforePortal = await page.evaluate(() => window.report.renders())
  await page.click('#portal')
  got.portal = await page.evaluate((before) => {
    const r = window.report
    return {
      parentSaw: r.portalParentSaw,
      rendersInBetween: r.portalRendersInBetween - before,
      renders: r.renders() - before,
      currentTarget: r.portalCurrentTarget,
    }
  }, beforePortal)
  got.portalResult = await text('portal')

  // React never sees an event that is stopped below its root; riakuto must still render what its handler did.
  await page.click('#stopped')
  if (name === 'riakuto') {
    await page.waitForFunction(() => document.getElementById('stopped').textContent === '1')
    got.stopped = await text('stopped')
  }

  // Typing in the middle of a controlled input keeps the caret there.
  await page.focus('#caret')
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.type('XY')
  got.caret = [await value('caret'), await caret('caret')]

  await page.focus('#locked')
  await page.keyboard.type('zz')
  got.locked = await value('locked')

  // "1." and "1.0" are on the way to "1.05" and must not be rewritten to "1".
  await page.focus('#number')
  await page.keyboard.press('End')
  await page.keyboard.type('.05')
  got.number = await value('number')

  await page.focus('#delegated')
  await page.keyboard.type('hey')
  got.delegated = await value('delegated')

  await page.click('#radio-b')
  got.radios = await page.$$eval('#radios input', (els) => els.map((e) => e.checked))

  await page.selectOption('#select-locked', 'b')
  got.selectLocked = await value('select-locked')
  await page.selectOption('#select-delegated', 'b')
  got.selectDelegated = await value('select-delegated')
  got.state = JSON.parse(await text('state'))

  // A transition is animated by a view transition of the browser: one <ViewTransition> changes,
  // one stays as it is, one is new. When the animations have finished, no element has a name left.
  const settled = () =>
    page.waitForFunction(() => !document.querySelector('[style*=view-transition-name]') && !document.getAnimations().length)
  await page.click('#vt-go')
  await page.waitForFunction(() => window.report.vtEntered)
  got.transition = await page.evaluate(() => window.report.vt)
  await settled()
  await page.click('#vt-go')
  await page.waitForFunction(() => window.report.vtExited)
  got.transitionBack = await page.evaluate(() => window.report.vt)
  await settled()
  got.transitionResult = [await text('vt-count'), await page.$('#vt-new')]
  return got
}

const expected = {
  batching: { parentSaw: '0,0,1', rendersInBetween: 1, renders: 2 },
  batchingResult: '1,1,1',
  portal: { parentSaw: '0,0,1,1', rendersInBetween: 2, renders: 3, currentTarget: 'DIV' },
  portalResult: '1,1,1,1',
  caret: ['aXYbcd', 3],
  locked: 'fixed',
  number: '1.05',
  delegated: 'hey',
  radios: [true, false],
  selectLocked: 'a',
  selectDelegated: 'b',
  state: { text: 'aXYbcd', n: 1.05, delegated: 'hey', choice: 'b' },
  transition: {
    // The one that stays as it is has no new picture, and its old one is hidden.
    pictures: ['::view-transition-new(vt-count)', '::view-transition-new(vt-new)', '::view-transition-old(vt-count)', '::view-transition-old(vt-same)'],
    names: ['vt-count', ''],
    page: 'none',
    text: '1',
  },
  transitionBack: {
    pictures: ['::view-transition-new(vt-count)', '::view-transition-old(vt-count)', '::view-transition-old(vt-new)', '::view-transition-old(vt-same)'],
    names: ['vt-count', ''],
    page: 'none',
    text: '2',
  },
  transitionResult: ['2', null],
}

const browser = await chromium.launch()
let failed = false
try {
  for (const [name, alias] of Object.entries(targets)) {
    const out = await build({
      entryPoints: [path('test/browser/app.tsx')],
      bundle: true,
      write: false,
      format: 'iife',
      jsx: 'automatic',
      alias,
      define: { 'process.env.NODE_ENV': '"production"' },
    })
    const page = await browser.newPage()
    const errors = []
    page.on('pageerror', (e) => errors.push(String(e)))
    await page.setContent('<div id="root"></div>')
    await page.addScriptTag({ content: out.outputFiles[0].text })
    await page.waitForSelector('#state')
    try {
      const got = await run(page, name)
      deepStrictEqual(got, name === 'riakuto' ? { ...expected, stopped: '1' } : expected)
      deepStrictEqual(errors, [])
      console.log(`browser test passed on ${name}`)
    } catch (e) {
      failed = true
      console.error(`browser test FAILED on ${name}\n${e.message}`)
    }
    await page.close()
  }
} finally {
  await browser.close()
}
if (failed) process.exit(1)
