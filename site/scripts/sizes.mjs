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
    // The comparison with React: every export of both, so that nothing is left out of either.
    everything: { react: await gzip(reactAll), riakuto: await gzip(compatAll) },
    // What tree shaking does: an application that uses little of riakuto gets little of it, and all of React's
    // react-dom whatever it uses.
    minimal: { react: await gzip(reactCounter), riakuto: await gzip(client(true)) },
  }
}

const kib = (bytes) => `${(bytes / 1024).toFixed(1)} KiB`
const percent = (n) => `${Math.round(n * 1000) / 10}%`
const times = ({ react, riakuto }) => (react / riakuto).toFixed(1)
export const minimalTitle = 'Minimal application (counter)'

/**
 * The chart on the first page, in place of the table of sizes in docs/README.md. Its headline is the comparison of
 * everything with everything; the minimal application is there to show what tree shaking leaves out.
 * @param {string} treeShakingHref The page that explains tree shaking.
 */
export function sizeChartHtml({ react, everything, minimal }, treeShakingHref) {
  const max = Math.max(everything.react, everything.riakuto, minimal.react, minimal.riakuto)
  const row = (kind, name, bytes, extra = '') => `<div class="size-row ${kind}">
<span class="size-name">${name}</span>
<span class="size-track"><span class="size-bar" style="width: ${percent(bytes / max)}"></span></span>
<span class="size-value">${kib(bytes)}${extra}</span>
</div>`
  return `<figure class="size-chart">
<figcaption><span class="size-stat"><strong>${times(everything)}×</strong> smaller than ${react}, with everything included</span> <span>Bundle size, min+gzip</span></figcaption>
<div class="size-group">
<p class="size-group-title">Everything included <span>every export of <code>react</code>, <code>react-dom</code> and <code>react-dom/client</code>, so nothing is left out of either</span></p>
${row('is-react', react, everything.react)}
${row('is-riakuto', 'riakuto', everything.riakuto, ` <span class="size-saving">−${Math.round((1 - everything.riakuto / everything.react) * 100)}%</span>`)}
</div>
<div class="size-group is-tree-shaking">
<p class="size-group-kicker">With tree shaking</p>
<p class="size-group-title">${minimalTitle} <span>only <code>createRoot</code>, <code>useState</code> and the JSX runtime</span></p>
<p class="size-group-lead">A bundler leaves out the parts of riakuto that an application does not use, so an application that uses less gets a smaller riakuto. React's <code>react-dom</code> is the same size whatever the application uses. <a href="${treeShakingHref}">How tree shaking works</a></p>
${row('is-react', react, minimal.react)}
${row('is-riakuto', 'riakuto', minimal.riakuto)}
</div>
<p class="size-note">Measured when this site was built: production bundles made by esbuild, with riakuto through <code>riakuto/compat</code> as an application written for React uses it.</p>
</figure>
`
}

/** What og.png shows, in words. */
export function ogImageAlt({ react, everything, minimal }) {
  return `riakuto is ${times(everything)}× smaller than ${react} with everything included: ${kib(everything.riakuto)} against ${kib(everything.react)}, min+gzip. With tree shaking, a ${minimalTitle.toLowerCase()} is ${kib(minimal.riakuto)} on riakuto and ${kib(minimal.react)} on ${react}.`
}

const font = (weight) => siteRequire.resolve(`@expo-google-fonts/inter/${weight}/Inter_${weight}.ttf`)

/** The picture of a link to the site, 1200 × 630, as PNG. Its headline is the same as the chart's. */
export function ogImage({ react, everything, minimal }) {
  const left = 96
  const right = 1104
  const trackLeft = 300
  const trackWidth = 640
  const max = Math.max(everything.react, everything.riakuto, minimal.react, minimal.riakuto)
  const bar = (y, name, bytes, fill, nameFill, height = 40, size = 28) => `
  <text x="${left}" y="${y + height / 2 + size * 0.36}" font-size="${size}" font-weight="600" fill="${nameFill}">${name}</text>
  <rect x="${trackLeft}" y="${y}" width="${trackWidth}" height="${height}" rx="8" fill="#151b23"/>
  <rect x="${trackLeft}" y="${y}" width="${Math.max((bytes / max) * trackWidth, 16)}" height="${height}" rx="8" fill="${fill}"/>
  <text x="${right}" y="${y + height / 2 + size * 0.36}" font-size="${size}" font-weight="700" text-anchor="end" fill="${nameFill}">${kib(bytes)}</text>`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <rect width="1200" height="630" fill="#0d1117"/>
  <rect width="1200" height="8" fill="#4ac08f"/>
  <text x="${left}" y="120" font-size="80" font-weight="700" fill="#e6edf3">riakuto</text>
  <text x="${left}" y="176" font-size="34" fill="#9198a1">React, in a fraction of the size.</text>
  <text x="${left}" y="262" font-size="56" font-weight="700" fill="#4ac08f">${times(everything)}× smaller<tspan font-size="30" font-weight="600" fill="#e6edf3" dx="16">than ${react}, with everything included</tspan></text>
  ${bar(290, react, everything.react, '#3d444d', '#9198a1')}
  ${bar(342, 'riakuto', everything.riakuto, '#4ac08f', '#4ac08f')}
  <text x="${left}" y="448" font-size="26" font-weight="600" fill="#e6edf3">With tree shaking: ${minimalTitle.toLowerCase()}</text>
  ${bar(468, react, minimal.react, '#2d333b', '#768390', 30, 24)}
  ${bar(508, 'riakuto', minimal.riakuto, '#2f8a66', '#4ac08f', 30, 24)}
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
