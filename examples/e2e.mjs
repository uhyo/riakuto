// Tries an example in Chromium, as a person would: `node examples/e2e.mjs http://localhost:4173/`.
// Every example shows the same page, so one script checks them all:
// - the page streams: the fallback of <Suspense> comes first, and what the slow Server Component renders a second later;
// - riakuto hydrates it, and the Client Component counts;
// - a Server Action called from the page updates the list without a reload, and the counter keeps its count;
// - `useActionState` shows what the action returned;
// - without JavaScript, both forms still work: the browser posts them, and the server sends the new page.
// Needs the repository's own dependencies (`npm ci` at the root) and Chromium: `npx playwright install chromium`.
import { strictEqual, ok } from 'node:assert'
import { chromium } from 'playwright'

const url = process.argv[2]
if (!url) throw new Error('Usage: node examples/e2e.mjs <url>')

/** Waits until `check` returns true, or fails with `what`. */
async function until(what, check, timeout = 15000) {
  const end = Date.now() + timeout
  while (!(await check())) {
    if (Date.now() > end) throw new Error(`Timed out: ${what}`)
    await new Promise((r) => setTimeout(r, 100))
  }
}

// The page streams: the fallback is in the first part of the response, the slow part a second later.
{
  const response = await fetch(url)
  strictEqual(response.status, 200)
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  const start = Date.now()
  let html = ''
  let fallbackAt
  let slowAt
  for (let r; !(r = await reader.read()).done; ) {
    html += r.value
    if (fallbackAt === undefined && html.includes('data-testid="fallback"')) fallbackAt = Date.now() - start
    if (slowAt === undefined && html.includes('data-testid="slow"')) slowAt = Date.now() - start
  }
  ok(fallbackAt !== undefined && slowAt !== undefined, 'the page has the fallback and the slow part')
  ok(slowAt - fallbackAt >= 500, `the slow part came after the fallback (${fallbackAt} ms, ${slowAt} ms)`)
  console.log(`streaming: fallback at ${fallbackAt} ms, slow part at ${slowAt} ms`)
}

const browser = await chromium.launch()
try {
  // With JavaScript.
  {
    const page = await browser.newPage()
    const errors = []
    page.on('pageerror', (e) => errors.push(e))
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
    await page.goto(url)
    const counter = page.getByTestId('counter')
    await page.getByTestId('slow').waitFor()

    // Before hydration a click does nothing, so click until it counts.
    await until('the counter counts', async () => {
      await counter.click()
      return (await counter.textContent()) !== 'Count: 0'
    })
    const count = Number((await counter.textContent()).replace('Count: ', ''))

    const text = `from JavaScript ${Date.now()}`
    await page.getByLabel('Message').fill(text)
    await page.getByRole('button', { name: 'Post' }).click()
    await page.getByTestId('messages').getByText(text).waitFor()
    strictEqual(await counter.textContent(), `Count: ${count}`, 'the counter kept its count')

    await page.getByLabel('Name').fill('riakuto')
    await page.getByRole('button', { name: 'Greet' }).click()
    await until('the greeting', async () => (await page.getByTestId('greeting').textContent()) === 'Hello, riakuto!')

    await counter.click()
    strictEqual(await counter.textContent(), `Count: ${count + 1}`)
    strictEqual(errors.length, 0, `no errors on the page: ${errors.join('\n')}`)
    await page.close()
    console.log('with JavaScript: ok')
  }

  // Without JavaScript.
  {
    const context = await browser.newContext({ javaScriptEnabled: false })
    const page = await context.newPage()
    await page.goto(url)
    await page.getByTestId('slow').waitFor()
    strictEqual(await page.getByTestId('fallback').count(), 0, 'the slow part took the place of the fallback')

    const text = `without JavaScript ${Date.now()}`
    await page.getByLabel('Message').fill(text)
    await Promise.all([page.waitForNavigation(), page.getByRole('button', { name: 'Post' }).click()])
    await page.getByTestId('messages').getByText(text).waitFor()

    await page.getByLabel('Name').fill('no script')
    await Promise.all([page.waitForNavigation(), page.getByRole('button', { name: 'Greet' }).click()])
    strictEqual(await page.getByTestId('greeting').textContent(), 'Hello, no script!')
    await context.close()
    console.log('without JavaScript: ok')
  }
} finally {
  await browser.close()
}
