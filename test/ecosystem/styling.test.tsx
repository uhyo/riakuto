/** @jsxImportSource @emotion/react */
// Emotion: style injection in useInsertionEffect, a JSX runtime of its own on top of React's
// (the `css` prop), context for themes and caches, and forwardRef components made by `styled`.
import createCache from '@emotion/cache'
import { CacheProvider, ClassNames, Global, ThemeProvider, css, keyframes, useTheme } from '@emotion/react'
import styled from '@emotion/styled'
import { useLayoutEffect, useRef, useState } from 'react'
import { describe, expect, it } from 'vitest'
import { click, mount } from '../conformance/util'

declare module '@emotion/react' {
  export interface Theme {
    main: string
  }
}

/** Every rule Emotion has inserted into the document, as text. */
const rules = (root: ParentNode = document) =>
  [...root.querySelectorAll('style')].flatMap((s) => [...s.sheet!.cssRules].map((r) => r.cssText.replace(/\s+/g, ' ')))
const ruleFor = (el: Element, root?: ParentNode) => rules(root).filter((r) => [...el.classList].some((c) => r.startsWith('.' + c)))

describe('emotion', () => {
  it('styled: styles from props, updated on re-render, with refs and `as`', async () => {
    const Button = styled.button<{ primary?: boolean }>`
      color: ${(p) => (p.primary ? 'red' : 'blue')};
      padding: 4px;
    `
    const Big = styled(Button)({ fontSize: 20 })
    let node: HTMLElement | null = null
    function App() {
      const [primary, setPrimary] = useState(false)
      return (
        <>
          <Button ref={(el) => void (node = el)} primary={primary} onClick={() => setPrimary(!primary)} className="mine">
            press
          </Button>
          <Big as="a" title="t" primary>
            link
          </Big>
        </>
      )
    }
    const { c } = await mount(<App />)
    const button = c.querySelector('button')!
    expect(node).toBe(button)
    expect(button.classList.contains('mine')).toBe(true)
    // `primary` is not a DOM attribute, so it is not forwarded.
    expect(button.hasAttribute('primary')).toBe(false)
    expect(getComputedStyle(button).color).toBe('rgb(0, 0, 255)')
    expect(ruleFor(button).join()).toContain('padding: 4px')
    const before = button.className
    await click(button)
    expect(button.className).not.toBe(before)
    expect(getComputedStyle(button).color).toBe('rgb(255, 0, 0)')

    const link = c.querySelector('a')!
    expect(link.getAttribute('title')).toBe('t')
    expect(getComputedStyle(link).color).toBe('rgb(255, 0, 0)')
    expect(getComputedStyle(link).fontSize).toBe('20px')
  })

  it('inserts the styles before layout effects run', async () => {
    const Box = styled.div({ color: 'green' })
    let seen = ''
    function App() {
      const ref = useRef<HTMLDivElement>(null)
      useLayoutEffect(() => void (seen = getComputedStyle(ref.current!).color), [])
      return <Box ref={ref} />
    }
    await mount(<App />)
    expect(seen).toBe('rgb(0, 128, 0)')
  })

  it('css prop: object and string styles, composition, nested selectors', async () => {
    const base = css`
      margin: 2px;
      &:hover {
        color: red;
      }
    `
    const { c } = await mount(
      <p css={[base, { color: 'purple' }]} className="own">
        <span css={{ display: 'block' }}>text</span>
      </p>,
    )
    const p = c.querySelector('p')!
    expect(p.classList.contains('own')).toBe(true)
    expect(p.hasAttribute('css')).toBe(false)
    expect(getComputedStyle(p).color).toBe('rgb(128, 0, 128)')
    expect(ruleFor(p).some((r) => /:hover ?\{ ?color: red/.test(r))).toBe(true)
    expect(getComputedStyle(c.querySelector('span')!).display).toBe('block')
  })

  it('ThemeProvider: themes nest and reach styled components, the css prop and useTheme', async () => {
    const Title = styled.h1((p) => ({ color: p.theme.main }))
    const Name = () => <i>{useTheme().main}</i>
    function App() {
      const [main, setMain] = useState('red')
      return (
        <ThemeProvider theme={{ main }}>
          <Title onClick={() => setMain('blue')}>outer</Title>
          <b css={(theme) => ({ color: theme.main })} />
          <ThemeProvider theme={(outer) => ({ main: outer.main === 'red' ? 'green' : 'black' })}>
            <Title>inner</Title>
            <Name />
          </ThemeProvider>
        </ThemeProvider>
      )
    }
    const { c } = await mount(<App />)
    const [outer, inner] = c.querySelectorAll('h1')
    const colors = () => [outer, c.querySelector('b')!, inner].map((el) => getComputedStyle(el).color)
    expect(colors()).toEqual(['rgb(255, 0, 0)', 'rgb(255, 0, 0)', 'rgb(0, 128, 0)'])
    expect(c.querySelector('i')!.textContent).toBe('green')
    await click(outer)
    expect(colors()).toEqual(['rgb(0, 0, 255)', 'rgb(0, 0, 255)', 'rgb(0, 0, 0)'])
    expect(c.querySelector('i')!.textContent).toBe('black')
  })

  it('Global and keyframes: global rules follow their props and are removed on unmount', async () => {
    const spin = keyframes`
      from { opacity: 0; }
      to { opacity: 1; }
    `
    const Spinner = styled.div`
      animation: ${spin} 1s linear;
    `
    function App({ color, on }: { color: string; on: boolean }) {
      return (
        <>
          {on && <Global styles={{ '.global-target': { color } }} />}
          <em className="global-target" />
          <Spinner />
        </>
      )
    }
    const { c, render } = await mount(<App color="red" on />)
    const em = c.querySelector('em')!
    expect(getComputedStyle(em).color).toBe('rgb(255, 0, 0)')
    expect(rules().some((r) => r.startsWith('@keyframes ' + spin.name))).toBe(true)
    expect(ruleFor(c.querySelector('div')!).join()).toContain(spin.name)
    await render(<App color="blue" on />)
    expect(getComputedStyle(em).color).toBe('rgb(0, 0, 255)')
    await render(<App color="blue" on={false} />)
    expect(rules().some((r) => r.startsWith('.global-target'))).toBe(false)
  })

  it('CacheProvider and ClassNames: a cache with its own key and container', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const cache = createCache({ key: 'mine', container })
    const { c } = await mount(
      <CacheProvider value={cache}>
        <div css={{ color: 'teal' }} />
        <ClassNames>{({ css, cx }) => <section className={cx('plain', css({ color: 'navy' }))} />}</ClassNames>
      </CacheProvider>,
    )
    const div = c.querySelector('div')!
    const section = c.querySelector('section')!
    expect(div.className).toMatch(/^mine-/)
    expect(section.className).toMatch(/^plain mine-/)
    expect(ruleFor(div, container).join()).toContain('color: teal')
    expect(ruleFor(section, container).join()).toContain('color: navy')
    container.remove()
  })
})
