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
      {
        title: 'Everything included',
        stat: 'with everything included',
        detail: 'every export of <code>react</code>, <code>react-dom</code> and <code>react-dom/client</code>, so nothing is left out of either',
        react: await gzip(reactAll),
        riakuto: await gzip(compatAll),
      },
      {
        title: 'A counter',
        stat: 'for a counter',
        detail: 'only <code>createRoot</code>, <code>useState</code> and the JSX runtime: riakuto leaves out what goes unused, React cannot',
        react: await gzip(reactCounter),
        riakuto: await gzip(client(true)),
      },
    ],
  }
}

const kib = (bytes) => `${(bytes / 1024).toFixed(1)} KiB`
const percent = (n) => `${Math.round(n * 1000) / 10}%`
const times = (group) => (group.react / group.riakuto).toFixed(1)

/** The chart on the first page, in place of the table of sizes in docs/README.md. */
export function sizeChartHtml({ react, groups }) {
  const max = Math.max(...groups.flatMap((g) => [g.react, g.riakuto]))
  const row = (kind, name, bytes, extra = '') => `<div class="size-row ${kind}">
<span class="size-name">${name}</span>
<span class="size-track"><span class="size-bar" style="width: ${percent(bytes / max)}"></span></span>
<span class="size-value">${kib(bytes)}${extra}</span>
</div>`
  return `<figure class="size-chart">
<figcaption><span class="size-headline">${groups.map((g) => `<span class="size-stat"><strong>${times(g)}×</strong> smaller ${g.stat}</span>`).join('\n')}</span> <span>Bundle size compared with ${react}, min+gzip</span></figcaption>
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
  const left = 96
  const right = 1104
  const trackLeft = 300
  const trackWidth = 640
  const max = Math.max(...groups.flatMap((g) => [g.react, g.riakuto]))
  const bar = (y, name, bytes, fill, nameFill) => `
  <text x="${left}" y="${y + 29}" font-size="28" font-weight="600" fill="${nameFill}">${name}</text>
  <rect x="${trackLeft}" y="${y}" width="${trackWidth}" height="40" rx="8" fill="#151b23"/>
  <rect x="${trackLeft}" y="${y}" width="${Math.max((bytes / max) * trackWidth, 16)}" height="40" rx="8" fill="${fill}"/>
  <text x="${right}" y="${y + 29}" font-size="28" font-weight="700" text-anchor="end" fill="${nameFill}">${kib(bytes)}</text>`
  const group = (y, g) => `
  <text x="${left}" y="${y}" font-size="30" font-weight="700" fill="#e6edf3">${g.title}</text>
  <text x="${right}" y="${y}" font-size="30" font-weight="700" text-anchor="end" fill="#4ac08f">${times(g)}× smaller</text>
  ${bar(y + 22, react, g.react, '#3d444d', '#9198a1')}
  ${bar(y + 74, 'riakuto', g.riakuto, '#4ac08f', '#4ac08f')}`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <rect width="1200" height="630" fill="#0d1117"/>
  <rect width="1200" height="8" fill="#4ac08f"/>
  <text x="${left}" y="128" font-size="88" font-weight="700" fill="#e6edf3">riakuto</text>
  <text x="${left}" y="186" font-size="36" fill="#9198a1">React, in a fraction of the size.</text>
  ${group(268, groups[0])}
  ${group(440, groups[1])}
  <text x="${left}" y="598" font-size="24" fill="#9198a1">Bundle size, min+gzip, production bundles</text>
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
