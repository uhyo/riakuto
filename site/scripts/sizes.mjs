// The bundle sizes that the first page compares with React, measured when the site is built (from ../dist, with
// the programs of scripts/size.mjs), and what shows them: the chart on the first page, and the picture that a link
// to the site is shown with (Open Graph).
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { Resvg } from '@resvg/resvg-js'
import { bundle, client, compatAll, reactAll, reactCounter } from '../../scripts/bundles.mjs'

const require = createRequire(new URL('../../package.json', import.meta.url))
const siteRequire = createRequire(new URL('../package.json', import.meta.url))

export async function measureSizes() {
  const { version } = JSON.parse(await readFile(require.resolve('react/package.json'), 'utf8'))
  const gzip = async (program) => (await bundle(program)).gzip
  return {
    react: `React ${version.split('.').slice(0, 2).join('.')}`,
    groups: [
      { title: 'A counter', detail: '<code>createRoot</code>, <code>useState</code> and the JSX runtime', react: await gzip(reactCounter), riakuto: await gzip(client(true)) },
      { title: 'Everything there is', detail: 'all of <code>react</code>, <code>react-dom</code> and <code>react-dom/client</code>', react: await gzip(reactAll), riakuto: await gzip(compatAll) },
    ],
  }
}

const kib = (bytes) => `${(bytes / 1024).toFixed(1)} KiB`
const percent = (n) => `${Math.round(n * 1000) / 10}%`
const times = (group) => (group.react / group.riakuto).toFixed(1)

/** The chart on the first page, in place of the table of sizes in the README. */
export function sizeChartHtml({ react, groups }) {
  const max = Math.max(...groups.flatMap((g) => [g.react, g.riakuto]))
  const row = (kind, name, bytes, extra = '') => `<div class="size-row ${kind}">
<span class="size-name">${name}</span>
<span class="size-track"><span class="size-bar" style="width: ${percent(bytes / max)}"></span></span>
<span class="size-value">${kib(bytes)}${extra}</span>
</div>`
  return `<figure class="size-chart">
<figcaption><span class="size-headline">${times(groups[0])}× smaller than React</span> Bundle size, min+gzip</figcaption>
${groups
  .map(
    (g) => `<div class="size-group">
<p class="size-group-title">${g.title} <span>${g.detail}</span></p>
${row('is-react', react, g.react)}
${row('is-riakuto', 'riakuto', g.riakuto, ` <span class="size-saving">−${Math.round((1 - g.riakuto / g.react) * 100)}%</span>`)}
</div>`,
  )
  .join('\n')}
<p class="size-note">Measured when this site was built: production bundles made by esbuild, with riakuto through <code>riakuto/compat</code> as an application written for React uses it.</p>
</figure>
`
}

const font = (weight) => siteRequire.resolve(`@expo-google-fonts/inter/${weight}/Inter_${weight}.ttf`)

/** The picture of a link to the site, 1200 × 630, as PNG. */
export function ogImage({ react, groups }) {
  const [g] = groups
  const left = 96
  const width = 1008
  const scale = width / g.react
  const bar = (y, label, bytes, fill, valueFill) => `
  <text x="${left}" y="${y - 18}" font-size="30" font-weight="600" fill="#9198a1">${label}</text>
  <rect x="${left}" y="${y}" width="${width}" height="64" rx="12" fill="#151b23"/>
  <rect x="${left}" y="${y}" width="${Math.max(bytes * scale, 24)}" height="64" rx="12" fill="${fill}"/>
  <text x="${left + width}" y="${y - 18}" font-size="30" font-weight="700" text-anchor="end" fill="${valueFill}">${kib(bytes)}</text>`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <rect width="1200" height="630" fill="#0d1117"/>
  <rect width="1200" height="8" fill="#4ac08f"/>
  <text x="${left}" y="150" font-size="96" font-weight="700" fill="#e6edf3">riakuto</text>
  <text x="${left}" y="214" font-size="38" fill="#9198a1">React, in a fraction of the size.</text>
  <text x="${left + width}" y="150" font-size="44" font-weight="700" text-anchor="end" fill="#4ac08f">${times(g)}× smaller</text>
  ${bar(330, `A counter on ${react}`, g.react, '#3d444d', '#e6edf3')}
  ${bar(480, 'The same counter on riakuto', g.riakuto, '#4ac08f', '#4ac08f')}
  <text x="${left}" y="590" font-size="26" fill="#9198a1">min+gzip, production bundles</text>
</svg>`
  return new Resvg(svg, {
    font: {
      fontFiles: ['400Regular', '600SemiBold', '700Bold'].map(font),
      loadSystemFonts: false,
      defaultFontFamily: 'Inter',
    },
  })
    .render()
    .asPng()
}
