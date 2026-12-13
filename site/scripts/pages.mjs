// Turns the README of the repository into the pages of the site, so that the two never disagree.
// Each `##` section of the README goes to the page that lists its heading below; a heading that no page
// lists fails the build. Links to a heading of the README go to the page that now has it, and links to
// a file of the repository go to that file on GitHub.
import { readFile } from 'node:fs/promises'
import { Marked } from 'marked'
import GithubSlugger from 'github-slugger'
import { createHighlighter } from 'shiki'

const repo = 'https://github.com/uhyo/riakuto'

/** The pages, in the order of the sidebar. `sections` are `##` headings of the README. */
export const layout = [
  { slug: '', title: 'Introduction', sections: ['', 'Getting started', 'Not implemented yet'] },
  { slug: 'bundle-size', title: 'Bundle size', sections: ['Bundle size and tree shaking'] },
  { slug: 'differences', title: 'Differences from React', sections: ['Differences from React'] },
  { slug: 'server-rendering', title: 'Server rendering', sections: ['Server rendering'] },
  { slug: 'core-api', title: 'The core API', sections: ['The core API: `riakuto`'] },
  { slug: 'contributing', title: 'Contributing', sections: ['Development'] },
]

/** Splits markdown at its `##` headings, outside fenced code. The part before the first one has the heading ''. */
function splitSections(markdown) {
  const sections = [{ heading: '', lines: [] }]
  let fenced = false
  for (const line of markdown.split('\n')) {
    if (/^```/.test(line)) fenced = !fenced
    const m = !fenced && /^## (.*)$/.exec(line)
    if (m) sections.push({ heading: m[1].trim(), lines: [line] })
    else sections.at(-1).lines.push(line)
  }
  return sections.map((s) => ({ heading: s.heading, markdown: s.lines.join('\n') }))
}

/** The ids GitHub gives the headings of a markdown file, in order. */
function headingIds(markdown) {
  const slugger = new GithubSlugger()
  const ids = []
  let fenced = false
  for (const line of markdown.split('\n')) {
    if (/^```/.test(line)) fenced = !fenced
    const m = !fenced && /^#{1,6} (.*)$/.exec(line)
    if (m) ids.push(slugger.slug(m[1].replace(/`/g, '')))
  }
  return ids
}

/**
 * @param {string} base The path the site is served under, ending in '/'.
 * @param {string} sizeChart HTML that takes the place of the README's table of sizes (between `<!-- size-chart` and
 *   `<!-- /size-chart -->`).
 */
export async function buildPages(base, sizeChart) {
  const readme = await readFile(new URL('../../README.md', import.meta.url), 'utf8')
  const sections = splitSections(readme)

  if (!/<!-- size-chart[\s\S]*?<!-- \/size-chart -->/.test(readme)) throw new Error('The README has no size-chart comments around its table of sizes')
  const unplaced = sections.filter((s) => !layout.some((p) => p.sections.includes(s.heading)))
  if (unplaced.length) throw new Error(`README sections on no page (see site/scripts/pages.mjs): ${unplaced.map((s) => s.heading).join(', ')}`)

  const pages = layout.map((p) => ({
    ...p,
    markdown: p.sections.map((h) => sections.find((s) => s.heading === h)?.markdown ?? '').join('\n'),
  }))
  // Where each heading of the README is now: its id is kept, on the page that has it.
  const pageOfId = new Map()
  for (const page of pages) for (const id of headingIds(page.markdown)) pageOfId.set(id, page.slug)

  const highlighter = await createHighlighter({
    themes: ['github-light', 'github-dark'],
    langs: ['tsx', 'ts', 'sh', 'html', 'json'],
  })
  const href = (slug, hash = '') => `${base}${slug ? slug + '/' : ''}${hash}`

  return pages.map((page) => {
    const slugger = new GithubSlugger()
    const toc = []
    const marked = new Marked({
      gfm: true,
      renderer: {
        heading({ tokens, depth, text }) {
          const id = slugger.slug(text.replace(/`/g, ''))
          // The README's title stays out of the pages: the site has its own.
          if (depth === 1) return ''
          if (depth === 3) toc.push({ id, text: text.replace(/`/g, '') })
          return `<h${depth} id="${id}"><a class="anchor" href="#${id}" aria-hidden="true">#</a>${this.parser.parseInline(tokens)}</h${depth}>\n`
        },
        code({ text, lang }) {
          const known = ['tsx', 'ts', 'sh', 'html', 'json'].includes(lang ?? '')
          return highlighter.codeToHtml(text, {
            lang: known ? lang : 'text',
            themes: { light: 'github-light', dark: 'github-dark' },
          })
        },
        link({ href: target, title, tokens }) {
          let url = target
          if (target.startsWith('#')) {
            const slug = pageOfId.get(target.slice(1))
            if (slug === undefined) throw new Error(`Link to a heading that is not in the README: ${target}`)
            url = slug === page.slug ? target : href(slug, target)
          } else if (!/^[a-z]+:/.test(target)) {
            url = `${repo}/blob/master/${target.replace(/^\.\//, '')}`
          }
          const t = title ? ` title="${title}"` : ''
          return `<a href="${url}"${t}>${this.parser.parseInline(tokens)}</a>`
        },
      },
    })
    const html = marked.parse(page.markdown).replace(/<!-- size-chart[\s\S]*?<!-- \/size-chart -->\n?/, () => sizeChart)
    return { slug: page.slug, title: page.title, html, toc, href: href(page.slug) }
  })
}
