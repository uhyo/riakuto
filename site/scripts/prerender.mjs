// Writes every page of the site to out/ as HTML, rendered by riakuto's renderToString (build-ssr/ is
// src/entry-server.tsx, built by Vite), and copies the package from ../dist to out/riakuto/, where the
// playground's preview loads it from. Run after `vite build` and `vite build --ssr`.
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { buildPages } from './pages.mjs'

const base = process.env.SITE_BASE ?? '/'
const out = new URL('../out/', import.meta.url)
const packagePath = `${base}riakuto/`

const { renderDoc, renderPlayground } = await import(new URL('../build-ssr/entry-server.js', import.meta.url).href)
const manifest = JSON.parse(await readFile(new URL('.vite/manifest.json', out), 'utf8'))
const playgroundEntry = manifest['src/entry-playground.tsx']

const pages = await buildPages(base)
const nav = pages.map(({ slug, title, href }) => ({ slug, title, href }))

const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')
const documentOf = ({ title, description, body, head = '' }) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)}</title>
<meta name="description" content="${escape(description)}">
<link rel="stylesheet" href="${base}style.css">
${head}</head>
<body>
${body}
</body>
</html>
`

async function write(path, html) {
  const dir = new URL(path, out)
  await mkdir(dir, { recursive: true })
  await writeFile(new URL('index.html', dir), html)
}

const description = 'React, in a fraction of the size: riakuto runs applications and libraries written for React 19, and a bundler cuts it down to what they use.'
for (const page of pages) {
  await write(page.slug ? `${page.slug}/` : './', documentOf({
    title: page.slug ? `${page.title} · riakuto` : 'riakuto: a small React alternative',
    description,
    body: renderDoc(page, nav, base),
  }))
}

// Pages that have moved: their old addresses lead to where their content is now.
const moved = {
  activity: 'differences/#activity',
  'view-transitions': 'differences/#view-transitions',
  head: 'differences/#the-head',
  'development-build': 'differences/',
  'react-compiler': '#getting-started',
  typescript: 'core-api/#typescript',
  compat: '#getting-started',
}
for (const [slug, to] of Object.entries(moved)) {
  const href = base + to
  await write(`${slug}/`, documentOf({
    title: 'riakuto',
    description,
    head: `<meta http-equiv="refresh" content="0; url=${escape(href)}">\n<link rel="canonical" href="${escape(href)}">\n`,
    body: `<p>This page has moved to <a href="${escape(href)}">${escape(href)}</a>.</p>`,
  }))
}

await write('playground/', documentOf({
  title: 'Playground · riakuto',
  description: 'Write riakuto code and run it in the browser.',
  body: renderPlayground(nav, base, packagePath),
  head: `<script type="module" src="${base}${playgroundEntry.file}"></script>\n`,
}))

// The package as it is published: only its JavaScript, which browsers load as it is.
await cp(new URL('../../dist/', import.meta.url), new URL('riakuto/', out), {
  recursive: true,
  filter: (src) => !src.endsWith('.d.ts'),
})

console.log(`wrote ${pages.length + 1} pages and ${Object.keys(moved).length} redirects to site/out (base ${base})`)
