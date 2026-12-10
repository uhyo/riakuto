// StrictMode, where riakuto has something of its own to say. What it shares with React is in
// test/conformance/strict.test.tsx.
import { afterEach, expect, test, vi } from 'vitest'
import { StrictMode, useEffect, useLayoutEffect, useMemo, useState } from 'riakuto'
import { mount } from './util'

const log: string[] = []
const take = () => log.splice(0)

type Hooks = Pick<typeof import('riakuto'), 'useState' | 'useMemo' | 'useLayoutEffect' | 'useEffect'>

/** A component that logs everything a StrictMode repeats, with the hooks of one instance of riakuto. */
const logger = ({ useState, useMemo, useLayoutEffect, useEffect }: Hooks) =>
  function Logger({ name }: { name: string }) {
    useState(() => log.push(`${name} init`))
    useMemo(() => log.push(`${name} memo`), [])
    useLayoutEffect(() => {
      log.push(`${name} layout`)
      return () => void log.push(`${name} layout cleanup`)
    }, [])
    useEffect(() => {
      log.push(`${name} effect`)
      return () => void log.push(`${name} effect cleanup`)
    }, [])
    log.push(`${name} render`)
    return <p ref={(el) => void log.push(el ? `${name} ref` : `${name} ref null`)}>{name}</p>
  }
const Logger = logger({ useState, useMemo, useLayoutEffect, useEffect })

afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetModules()
})

test('a StrictMode inside of a component that is mounted with it works like any other', async () => {
  // React 19 only runs the effects again when the StrictMode is the top of what is mounted.
  take()
  const App = () => (
    <div>
      <StrictMode>
        <Logger name="a" />
      </StrictMode>
    </div>
  )
  await mount(<App />)
  expect(take()).toEqual([
    'a init', 'a init', 'a memo', 'a memo', 'a render', 'a render',
    'a ref', 'a layout', 'a effect',
    'a layout cleanup', 'a ref null', 'a effect cleanup',
    'a ref', 'a layout', 'a effect',
  ])
})

test('a production build calls everything once', async () => {
  take()
  vi.stubEnv('NODE_ENV', 'production')
  vi.resetModules()
  // Another instance of riakuto, which reads the environment when it is loaded.
  const production = await import('riakuto')
  const Logger = logger(production)
  const c = document.createElement('div')
  await production.act(() =>
    production.createRoot(c).render(
      <production.StrictMode>
        <Logger name="a" />
      </production.StrictMode>,
    ),
  )
  expect(take()).toEqual(['a init', 'a memo', 'a render', 'a ref', 'a layout', 'a effect'])
  expect(c.innerHTML).toBe('<p>a</p>')
})
