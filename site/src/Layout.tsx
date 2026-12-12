import type { ReactNode } from 'riakuto'
import { repoUrl, type NavItem } from './site.ts'

interface Props {
  base: string
  nav: NavItem[]
  /** The slug of the page shown, or 'playground'. */
  current: string
  children: ReactNode
}

/** The frame of every page: the header, the list of pages and the content. */
export function Layout({ base, nav, current, children }: Props) {
  const isPlayground = current === 'playground'
  return (
    <div className={isPlayground ? 'site wide' : 'site'}>
      <header className="header">
        <a className="logo" href={base}>
          riakuto
        </a>
        <nav className="header-links">
          <a href={base} aria-current={isPlayground ? undefined : 'page'}>
            Docs
          </a>
          <a href={`${base}playground/`} aria-current={isPlayground ? 'page' : undefined}>
            Playground
          </a>
          <a href={repoUrl}>GitHub</a>
        </nav>
      </header>
      {!isPlayground && (
        <details className="sidebar" open>
          <summary>Pages</summary>
          <ul>
            {nav.map((item) => (
              <li key={item.slug}>
                <a href={item.href} aria-current={item.slug === current ? 'page' : undefined}>
                  {item.title}
                </a>
              </li>
            ))}
          </ul>
        </details>
      )}
      <main className="main">{children}</main>
    </div>
  )
}
