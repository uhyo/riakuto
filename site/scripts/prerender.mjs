// Writes every page of the site to out/ as HTML, rendered by riakuto's renderToString (build-ssr/ is
// src/entry-server.tsx, built by Vite), and copies the package from ../dist to out/riakuto/, where the
// playground's preview loads it from. Run after `vite build` and `vite build --ssr`.
// Every page has Open Graph and Twitter tags, with a picture (og.png) of the sizes that the first page charts.
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { buildPages } from './pages.mjs'
import { measureSizes, ogImage, ogImageAlt as ogImageAltOf, sizeChartHtml } from './sizes.mjs'

const base = process.env.SITE_BASE ?? '/'
// Where the site is published, for the absolute addresses that Open Graph needs.
const siteUrl = new URL(base, process.env.SITE_ORIGIN ?? 'https://uhyo.github.io').href
const out = new URL('../out/', import.meta.url)
const packagePath = `${base}riakuto/`

const { renderDoc, renderPlayground } = await import(new URL('../build-ssr/entry-server.js', import.meta.url).href)
const manifest = JSON.parse(await readFile(new URL('.vite/manifest.json', out), 'utf8'))
const playgroundEntry = manifest['src/entry-playground.tsx']

const sizes = await measureSizes()
const pages = await buildPages(base, sizeChartHtml(sizes, `${base}bundle-size/`))
const nav = pages.map(({ slug, title, href }) => ({ slug, title, href }))

const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')
const ogImageAlt = ogImageAltOf(sizes)
const documentOf = ({ path, title, description, body, head = '' }) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)}</title>
<meta name="description" content="${escape(description)}">
<link rel="canonical" href="${escape(siteUrl + path)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="riakuto">
<meta property="og:title" content="${escape(title)}">
<meta property="og:description" content="${escape(description)}">
<meta property="og:url" content="${escape(siteUrl + path)}">
<meta property="og:image" content="${escape(siteUrl)}og.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${escape(ogImageAlt)}">
<meta name="twitter:card" content="summary_large_image">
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

const description = 'riakuto runs applications and libraries written for React 19, in a fraction of the size, and a bundler cuts it down to what they use.'
for (const page of pages) {
  await write(page.slug ? `${page.slug}/` : './', documentOf({
    path: page.slug ? `${page.slug}/` : '',
    title: page.slug ? `${page.title} · riakuto` : 'riakuto: React, in a fraction of the size',
    description,
    body: renderDoc(page, nav, base),
  }))
}

const entryFailed = `document.querySelector('.playground-console')?.insertAdjacentHTML('beforeend', '<li class="error">The playground could not start, because its script could not be loaded. Reload the page to try again.</li>')`
await write('playground/', documentOf({
  path: 'playground/',
  title: 'Playground · riakuto',
  description: 'Write riakuto code and run it in the browser.',
  body: renderPlayground(nav, base, packagePath),
  // If the script of the page (or a module it imports) cannot be fetched, the console of the playground says so.
  head: `<script type="module" src="${base}${playgroundEntry.file}" onerror="${escape(entryFailed)}"></script>\n`,
}))

// The package as it is published: only its JavaScript, which browsers load as it is.
await cp(new URL('../../dist/', import.meta.url), new URL('riakuto/', out), {
  recursive: true,
  filter: (src) => !src.endsWith('.d.ts'),
})

await writeFile(new URL('og.png', out), ogImage(sizes))

console.log(`wrote ${pages.length + 1} pages to site/out (base ${base})`)
