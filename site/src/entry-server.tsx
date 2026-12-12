// Renders each page to HTML at build time, with riakuto's own server renderer (scripts/prerender.mjs).
import { renderToString } from 'riakuto/server'
import { Layout } from './Layout.tsx'
import { Playground } from './Playground.tsx'
import type { DocPage, NavItem } from './site.ts'

export function renderDoc(page: DocPage, nav: NavItem[], base: string) {
  return renderToString(
    <Layout base={base} nav={nav} current={page.slug}>
      <article className="doc" dangerouslySetInnerHTML={{ __html: page.html }} />
    </Layout>,
  )
}

export function renderPlayground(nav: NavItem[], base: string, packageUrl: string) {
  return renderToString(
    <Layout base={base} nav={nav} current="playground">
      <div id="playground" data-package={packageUrl}>
        <Playground packageUrl={packageUrl} />
      </div>
    </Layout>,
  )
}
