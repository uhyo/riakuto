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
