// Turns the files of docs/ into the pages of the site, one file to a page, so that the two never disagree.
// A file that no page lists fails the build. A heading of a file is one level lower on the site (`#` is an `<h2>`),
// under the page's own title. A link to another file of docs/ goes to the page that has it, and a link to any
// other file of the repository goes to that file on GitHub.
import { readdir, readFile } from 'node:fs/promises'
import { posix } from 'node:path'
import { Marked } from 'marked'
import GithubSlugger from 'github-slugger'
import { createHighlighter } from 'shiki'

const repo = 'https://github.com/uhyo/riakuto'
const docs = new URL('../../docs/', import.meta.url)

/** The pages, in the order of the sidebar. `file` is in docs/. */
export const layout = [
  { slug: '', title: 'Introduction', file: 'README.md' },
  { slug: 'bundle-size', title: 'Bundle size', file: 'bundle-size.md' },
  { slug: 'differences', title: 'Differences from React', file: 'differences.md' },
  { slug: 'server-rendering', title: 'Server rendering', file: 'server-rendering.md' },
  { slug: 'server-components', title: 'Server Components', file: 'server-components.md' },
  { slug: 'react-three-fiber', title: 'React Three Fiber', file: 'react-three-fiber.md' },
  { slug: 'core-api', title: 'The core API', file: 'core-api.md' },
  { slug: 'contributing', title: 'Contributing', file: 'contributing.md' },
]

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
 * @param {string} sizeChart HTML that takes the place of the table of sizes in docs/README.md (between
 *   `<!-- size-chart` and `<!-- /size-chart -->`).
 */
export async function buildPages(base, sizeChart) {
  const files = (await readdir(docs)).filter((f) => f.endsWith('.md'))
  const unplaced = files.filter((f) => !layout.some((p) => p.file === f))
  if (unplaced.length) throw new Error(`Files of docs/ on no page (see site/scripts/pages.mjs): ${unplaced.join(', ')}`)

  const pages = await Promise.all(layout.map(async (p) => ({ ...p, markdown: await readFile(new URL(p.file, docs), 'utf8') })))
  if (!/<!-- size-chart[\s\S]*?<!-- \/size-chart -->/.test(pages[0].markdown)) throw new Error('docs/README.md has no size-chart comments around its table of sizes')
  const pageOfFile = new Map(pages.map((p) => [p.file, p]))
  const idsOf = new Map(pages.map((p) => [p.file, new Set(headingIds(p.markdown))]))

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
        heading({ tokens, depth: fileDepth, text }) {
          const id = slugger.slug(text.replace(/`/g, ''))
          const depth = Math.min(fileDepth + 1, 6)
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
          const doc = /^(?:\.\/)?([\w.-]*\.md)?(#.*)?$/.exec(target)
          if (doc && (doc[1] || doc[2])) {
            const [, file = page.file, hash = ''] = doc
            const to = pageOfFile.get(file)
            if (!to) throw new Error(`docs/${page.file}: link to a file that is not a page: ${target}`)
            if (hash && !idsOf.get(file).has(hash.slice(1))) throw new Error(`docs/${page.file}: link to a heading that docs/${file} does not have: ${target}`)
            url = to === page ? hash || href(to.slug) : href(to.slug, hash)
          } else if (!/^[a-z]+:/.test(target)) {
            url = `${repo}/blob/master/${posix.normalize(`docs/${target}`)}`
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
