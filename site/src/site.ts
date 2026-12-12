/** What the server entry needs to know of each page, to draw the sidebar. */
export interface NavItem {
  slug: string
  title: string
  href: string
}

export interface DocPage extends NavItem {
  html: string
  toc: { id: string; text: string }[]
}

export const repoUrl = 'https://github.com/uhyo/riakuto'
