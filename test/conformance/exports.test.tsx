// What `react` and `react-dom/client` export besides the hooks and components that the other tests use.
import * as React from 'react'
import { cacheSignal } from 'react'
import * as ReactDOMClient from 'react-dom/client'

// @types/react 19.3 has neither of these, though React exports both.
const { unstable_useCacheRefresh } = React as unknown as { unstable_useCacheRefresh: () => () => void }
const { version } = ReactDOMClient as unknown as { version: string }
import { describe, expect, it } from 'vitest'
import { mount } from './util'

describe('exports', () => {
  it('has no cache signal outside of Server Components', () => {
    expect(cacheSignal()).toBe(null)
  })

  it('gives the same refresh function on every render, which does nothing to the page', async () => {
    const seen: unknown[] = []
    const App = ({ n }: { n: number }) => {
      seen.push(unstable_useCacheRefresh())
      return <p>{n}</p>
    }
    const { c, render } = await mount(<App n={1} />)
    await render(<App n={2} />)
    expect(seen.length).toBeGreaterThanOrEqual(2)
    expect(new Set(seen).size).toBe(1)
    expect(typeof seen[0]).toBe('function')
    expect(c.innerHTML).toBe('<p>2</p>')
  })

  it('has the version of react in react-dom/client', () => {
    expect(version).toBe(React.version)
  })
})
