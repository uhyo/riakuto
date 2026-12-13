// Checks the built site in out/ (run `npm run build` first).
// 1. Every link from one page of the site to another, and to a heading on it, leads somewhere.
// 2. Unless SKIP_BROWSER is set, in Chromium (from the repository's Playwright): the playground hydrates,
//    each example compiles and runs in the preview without an error, and the counter counts.
import { readdir, readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const base = process.env.SITE_BASE ?? '/'
const out = fileURLToPath(new URL('../out/', import.meta.url))

const htmlFiles = (await readdir(out, { recursive: true })).filter((f) => f.endsWith('.html'))
const ids = new Map()
for (const f of htmlFiles) {
  const html = await readFile(out + f, 'utf8')
  ids.set(f, new Set([...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1])))
}
let links = 0
for (const f of htmlFiles) {
  const html = await readFile(out + f, 'utf8')
  for (const [, href] of html.matchAll(/ href="([^"]+)"/g)) {
    if (/^[a-z]+:/.test(href)) continue
    const [path, hash] = href.split('#')
    let target = f
    if (path) {
      assert.ok(path.startsWith(base), `${f}: link outside the site's base: ${href}`)
      const rel = path.slice(base.length)
      target = rel === '' || rel.endsWith('/') ? `${rel}index.html` : rel
      assert.ok(existsSync(out + target), `${f}: broken link ${href}`)
    }
    if (hash) assert.ok(ids.get(target)?.has(hash), `${f}: link to a missing heading ${href}`)
    links++
  }
}
console.log(`links: ${links} links in ${htmlFiles.length} pages lead somewhere`)

// 3. Every page has the Open Graph tags, with the picture that out/ has; the first page has the chart of sizes.
const png = await readFile(out + 'og.png')
assert.equal(png.subarray(1, 4).toString(), 'PNG', 'og.png is a PNG')
assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1200, 630], 'og.png is 1200 × 630')
for (const f of htmlFiles.filter((f) => !f.startsWith('riakuto/'))) {
  const html = await readFile(out + f, 'utf8')
  for (const tag of ['og:title', 'og:description', 'og:url', 'og:image', 'twitter:card']) {
    assert.match(html, new RegExp(`<meta (property|name)="${tag}" content="[^"]+">`), `${f}: no ${tag}`)
  }
  assert.match(html, /<meta property="og:image" content="https?:\/\/[^"]+\/og\.png">/, `${f}: og:image is not the address of og.png`)
}
assert.match(await readFile(out + 'index.html', 'utf8'), /<figure class="size-chart">/, 'the first page has no chart of sizes')
console.log('open graph: every page has its tags, and og.png is 1200 × 630')

if (!process.env.SKIP_BROWSER) {
  const { chromium } = await import('playwright')
  const { preview } = await import('vite')
  const server = await preview({ root: fileURLToPath(new URL('..', import.meta.url)), preview: { port: 4179, strictPort: true } })
  const origin = 'http://localhost:4179'
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    const problems = []
    page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && problems.push(m.text()))
    page.on('pageerror', (e) => problems.push(String(e)))

    await page.goto(origin + base)
    // Pictures of the chart of sizes, for a person to look at (CI keeps site/screenshots/).
    const shots = fileURLToPath(new URL('../screenshots/', import.meta.url))
    for (const [name, viewport, colorScheme] of [['desktop-light', { width: 1280, height: 800 }, 'light'], ['desktop-dark', { width: 1280, height: 800 }, 'dark'], ['mobile', { width: 390, height: 844 }, 'light']]) {
      await page.setViewportSize(viewport)
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
      await page.locator('.size-chart').screenshot({ path: `${shots}${name}.png` })
    }
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.emulateMedia({ colorScheme: null, reducedMotion: null })
    await page.getByRole('link', { name: 'Server rendering' }).first().click()
    await page.waitForURL(origin + base + 'server-rendering/')

    await page.goto(origin + base + 'playground/')
    const preview = page.frameLocator('iframe[title="Preview"]')
    await preview.getByRole('button', { name: 'Clicked 0 times' }).click()
    await preview.getByRole('button', { name: 'Clicked 1 times' }).waitFor()

    const consoleLines = page.getByRole('list', { name: 'Console' }).locator('li')
    const expected = {
      Transitions: () => preview.getByPlaceholder('Type here').waitFor(),
      'Suspense and use': () => preview.getByText('User #1').waitFor(),
      'Form actions': () => preview.getByPlaceholder('New todo').waitFor(),
      'Class components': () => preview.getByText(/^It is /).waitFor(),
      "riakuto's own API": () => preview.getByRole('button', { name: 'Break me' }).waitFor(),
    }
    for (const [name, shown] of Object.entries(expected)) {
      await page.getByLabel('Example').selectOption({ label: name })
      await shown()
      assert.equal(await consoleLines.count(), 0, `${name}: ${await consoleLines.allTextContents()}`)
    }

    assert.deepEqual(problems, [], 'errors or warnings in the console of the site')

    // A program in the address is what the playground shows; an error in it is in the console.
    // The preview's own errors also reach the browser's console, so from here on only those are expected.
    await page.getByRole('textbox', { name: 'Code' }).fill("throw new Error('boom')")
    await page.getByRole('list', { name: 'Console' }).getByText(/boom/).waitFor()
    const url = page.url()
    await page.goto(origin + base)
    await page.goto(url)
    await page.getByRole('list', { name: 'Console' }).getByText(/boom/).waitFor()

    assert.deepEqual(problems.filter((p) => !/boom/.test(p)), [], 'errors or warnings in the console of the site')
    console.log('browser: the playground hydrates, and runs every example and a program from the address')
  } finally {
    await browser.close()
    await new Promise((resolve) => server.httpServer.close(resolve))
  }
}
