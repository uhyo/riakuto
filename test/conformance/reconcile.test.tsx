import { Fragment, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { describe, expect, it } from 'vitest'
import { click, knownGap, mount } from './util'

function Item({ id }: { id: string }) {
  const [n, set] = useState(0)
  return (
    <li data-id={id} onClick={() => set(n + 1)}>
      {id}:{n}
    </li>
  )
}
const list = (ids: string[]) => (
  <ul>
    {ids.map((id) => (
      <Item key={id} id={id} />
    ))}
  </ul>
)
const text = (c: Element) => [...c.querySelectorAll('li')].map((li) => li.textContent).join(' ')

describe('keyed children', () => {
  it('keeps DOM nodes and state when items are reordered', async () => {
    const { c, render } = await mount(list(['a', 'b', 'c']))
    await click(c.querySelector('[data-id=b]'))
    const before = [...c.querySelectorAll('li')]
    await render(list(['c', 'b', 'a']))
    const after = [...c.querySelectorAll('li')]
    expect(text(c)).toBe('c:0 b:1 a:0')
    expect(after).toEqual([before[2], before[1], before[0]])
  })

  it('inserts, removes and moves in one update', async () => {
    const { c, render } = await mount(list(['a', 'b', 'c', 'd']))
    for (const id of ['a', 'd']) await click(c.querySelector(`[data-id=${id}]`))
    const d = c.querySelector('[data-id=d]')
    await render(list(['d', 'x', 'a', 'y']))
    expect(text(c)).toBe('d:1 x:0 a:1 y:0')
    expect(c.querySelector('[data-id=d]')).toBe(d)
    await render(list([]))
    expect(c.innerHTML).toBe('<ul></ul>')
  })

  it('resets state when the key changes and keeps it when it does not', async () => {
    const { c, render } = await mount(<ul><Item key="1" id="a" /></ul>)
    await click(c.querySelector('li'))
    await render(<ul><Item key="1" id="b" /></ul>)
    expect(text(c)).toBe('b:1')
    await render(<ul><Item key="2" id="b" /></ul>)
    expect(text(c)).toBe('b:0')
  })

  it('moves keyed fragments with all their children', async () => {
    const frag = (k: string) => (
      <Fragment key={k}>
        <li>{k}1</li>
        <li>{k}2</li>
      </Fragment>
    )
    const { c, render } = await mount(<ul>{[frag('a'), frag('b')]}</ul>)
    const a1 = c.querySelector('li')
    await render(<ul>{[frag('b'), frag('a')]}</ul>)
    expect(text(c)).toBe('b1 b2 a1 a2')
    expect(c.querySelectorAll('li')[2]).toBe(a1)
  })
})

describe('unkeyed children', () => {
  it('keeps the state of a sibling when a conditional child before it appears', async () => {
    const App = ({ show }: { show: boolean }) => (
      <ul>
        {show && <li>extra</li>}
        <Item id="a" />
      </ul>
    )
    const { c, render } = await mount(<App show={false} />)
    await click(c.querySelector('[data-id=a]'))
    await render(<App show />)
    expect(text(c)).toBe('extra a:1')
    await render(<App show={false} />)
    expect(text(c)).toBe('a:1')
  })

  it('remounts when the element type at a position changes', async () => {
    const A = () => <Item id="a" />
    const B = () => <Item id="a" />
    const { c, render } = await mount(<ul><A /></ul>)
    await click(c.querySelector('li'))
    await render(<ul><B /></ul>)
    expect(text(c)).toBe('a:0')
  })

  it('renders nothing for null, undefined, booleans and empty strings, but renders 0', async () => {
    const { c } = await mount(
      <p>
        {null}
        {undefined}
        {true}
        {false}
        {''}
        {0}
      </p>,
    )
    expect(c.innerHTML).toBe('<p>0</p>')
  })

  it('flattens nested arrays and updates text in place', async () => {
    const App = ({ n }: { n: number }) => <p>{[['a', [n]], 'b']}</p>
    const { c, render } = await mount(<App n={1} />)
    expect(c.textContent).toBe('a1b')
    const p = c.querySelector('p')!
    const node = p.childNodes[1]
    await render(<App n={2} />)
    expect(c.textContent).toBe('a2b')
    expect(p.childNodes[1]).toBe(node)
  })

  it('switches between a single child, an array and nothing', async () => {
    const App = ({ children }: { children?: ReactNode }) => <div>{children}</div>
    const { c, render } = await mount(<App>one</App>)
    await render(<App>{[<i key="a">a</i>, <b key="b">b</b>]}</App>)
    expect(c.innerHTML).toBe('<div><i>a</i><b>b</b></div>')
    await render(<App />)
    expect(c.innerHTML).toBe('<div></div>')
    await render(<App><i>x</i></App>)
    expect(c.innerHTML).toBe('<div><i>x</i></div>')
  })

  it('inserts a component with several host children at the right place', async () => {
    const Pair = () => (
      <>
        <b>1</b>
        <b>2</b>
      </>
    )
    const App = ({ show }: { show: boolean }) => (
      <div>
        <i>start</i>
        {show ? <Pair /> : null}
        <i>end</i>
      </div>
    )
    const { c, render } = await mount(<App show={false} />)
    await render(<App show />)
    expect(c.innerHTML).toBe('<div><i>start</i><b>1</b><b>2</b><i>end</i></div>')
    await render(<App show={false} />)
    expect(c.innerHTML).toBe('<div><i>start</i><i>end</i></div>')
  })
})

describe('portals', () => {
  it('renders into another container and cleans up', async () => {
    const target = document.createElement('div')
    document.body.append(target)
    const App = ({ show }: { show: boolean }) => <div>in{show && createPortal(<b>out</b>, target)}</div>
    const { c, render } = await mount(<App show />)
    expect(c.innerHTML).toBe('<div>in</div>')
    expect(target.innerHTML).toBe('<b>out</b>')
    await render(<App show={false} />)
    expect(target.innerHTML).toBe('')
    target.remove()
  })

  // riakuto uses native listeners, so events follow the DOM tree.
  knownGap('bubbles events through the component tree, not the DOM tree', async () => {
    const target = document.createElement('div')
    document.body.append(target)
    const log: string[] = []
    const { c } = await mount(<div onClick={() => log.push('parent')}>{createPortal(<button>x</button>, target)}</div>)
    expect(c.innerHTML).toBe('<div></div>')
    await click(target.querySelector('button'))
    expect(log).toEqual(['parent'])
    target.remove()
  })
})
