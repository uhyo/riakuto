import type { ReactNode } from 'react'
import { Outlet } from 'react-router'
import './style.css'

/** The document around every route: a Server Component. */
export function ServerLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>riakuto × React Router</title>
      </head>
      <body>{children}</body>
    </html>
  )
}

export function ServerComponent() {
  return <Outlet />
}
