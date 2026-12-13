// The warnings of a development build. The wording is React's, so the same expectations hold on both.
import { Fragment, createElement, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
// @ts-expect-error: @types/react declares nothing here, since only code compiled by React Compiler imports it.
import { c as useMemoCache } from 'react/compiler-runtime'
import { format } from './format'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from './util'

/** What was written with `console.error`, as text. React passes a format string and its arguments. */
let errors: string[] = []
beforeEach(() => {
  errors = []
  vi.spyOn(console, 'error').mockImplementation((...args: any[]) => void errors.push(format(...args)))
})
afterEach(() => void vi.restoreAllMocks())

const matching = (re: RegExp) => errors.filter((e) => re.test(e))

describe('warnings: keys', () => {
  const KEY = /Each child in a list should have a unique "key" prop/

  it('warns about an element without a key in an array, naming the component', async () => {
    const NoKeys = () => (
      <ul>
        {[1, 2].map((n) => (
          <li>{n}</li>
        ))}
      </ul>
    )
    const { c } = await mount(<NoKeys />)
    expect(c.innerHTML).toBe('<ul><li>1</li><li>2</li></ul>')
    expect(matching(KEY)).toHaveLength(1)
    expect(matching(KEY)[0]).toContain('Check the render method of `NoKeys`.')
  })

  it('warns about an array next to other children, and about what a component returns', async () => {
    const Mixed = () => (
      <ul>
        <li>first</li>
        {[<li>a</li>, <li>b</li>]}
      </ul>
    )
    await mount(<Mixed />)
    expect(matching(KEY)).toHaveLength(1)
    errors = []
    const Returned = () => [<p>a</p>, <p>b</p>]
    await mount(<Returned />)
    expect(matching(KEY)).toHaveLength(1)
  })

  it('does not warn about children that are written one by one, keyed elements, or what is not an element', async () => {
    const Wrapper = ({ children }: { children?: ReactNode }) => <div>{children}</div>
    const Fine = () => (
      <Wrapper>
        <p>a</p>
        <p>b</p>
        {['text', 1, null, false]}
        {[1, 2].map((n) => (
          <i key={n}>{n}</i>
        ))}
        <>
          <b>c</b>
          <b>d</b>
        </>
        {createElement('span', null, <u>e</u>, <u>f</u>)}
        {[1, 2].map((n) => (
          <Fragment key={n}>
            <s>{n}</s>
            <s>{n}</s>
          </Fragment>
        ))}
      </Wrapper>
    )
    const { c } = await mount(<Fine />)
    expect(c.textContent).toBe('abtext112cdef1122')
    expect(errors).toEqual([])
  })

  it('warns about two children with the same key', async () => {
    const Twins = () => (
      <ul>
        {['x', 'x'].map((k) => (
          <li key={k}>{k}</li>
        ))}
      </ul>
    )
    await mount(<Twins />)
    expect(matching(/Encountered two children with the same key, `x`/)).toHaveLength(1)
  })
})

describe('warnings: hooks', () => {
  it('warns when the order of the hooks of a component changes', async () => {
    const fn = () => {}
    function Flip({ flip }: { flip?: boolean }) {
      useState(0)
      // eslint-disable-next-line react-hooks/rules-of-hooks
      if (flip) useCallback(fn, [])
      // eslint-disable-next-line react-hooks/rules-of-hooks
      else useMemo(() => 1, [])
      return null
    }
    const { render } = await mount(<Flip />)
    expect(errors).toEqual([])
    await render(<Flip flip />)
    const [message] = matching(/has detected a change in the order of Hooks called by Flip/)
    expect(message).toMatch(/1\. useState\s+useState\n2\. useMemo\s+useCallback\n/)
  })

  it('does not warn about a component whose hooks stay as they are', async () => {
    function Steady({ n }: { n: number }) {
      const [s] = useState(n)
      const ref = useRef(0)
      useEffect(() => void ref.current++)
      return useMemo(() => s + n, [s, n])
    }
    const { c, render } = await mount(<Steady n={1} />)
    await render(<Steady n={2} />)
    expect(c.textContent).toBe('3')
    expect(errors).toEqual([])
  })
})

describe('warnings: updates', () => {
  it('warns when a component updates another one while it renders', async () => {
    let done = false
    function Child({ set }: { set: (n: number) => void }) {
      if (!done) {
        done = true
        set(1)
      }
      return null
    }
    function Parent() {
      const [n, set] = useState(0)
      return (
        <p>
          {n}
          <Child set={set} />
        </p>
      )
    }
    const { c } = await mount(<Parent />)
    expect(c.textContent).toBe('1')
    expect(matching(/Cannot update a component \(`Parent`\) while rendering a different component \(`Child`\)/)).toHaveLength(1)
  })

  it('does not warn about a component that updates itself while it renders', async () => {
    function Self() {
      const [n, set] = useState(0)
      if (n < 2) set(n + 1)
      return <p>{n}</p>
    }
    const { c } = await mount(<Self />)
    expect(c.textContent).toBe('2')
    expect(errors).toEqual([])
  })
})

describe('warnings: contentEditable', () => {
  const EDITABLE = /^A component is `contentEditable` and contains `children` managed by /

  it('warns about children in an element that can be edited', async () => {
    const { c } = await mount(
      <div contentEditable>
        <b>x</b>
      </div>,
    )
    expect(c.innerHTML).toBe('<div contenteditable="true"><b>x</b></div>')
    expect(matching(EDITABLE).length).toBe(1)
  })

  it('does not warn with suppressContentEditableWarning, or without children', async () => {
    const { c } = await mount(
      <>
        <div contentEditable suppressContentEditableWarning>
          <b>x</b>
        </div>
        <div contentEditable />
      </>,
    )
    expect(c.innerHTML).toBe('<div contenteditable="true"><b>x</b></div><div contenteditable="true"></div>')
    expect(errors).toEqual([])
  })
})

describe('warnings: DOM nesting', () => {
  const NESTING = /^In HTML, (.*) cannot be a (child|descendant) of (<\w+>)/
  const nesting = () => matching(NESTING).map((e) => e.match(NESTING)!.slice(1).join(' '))

  const invalid: [name: string, element: ReactNode, expected: string][] = [
    ['a block in a paragraph', <p><div /></p>, '<div> descendant <p>'],
    ['a list deep in a paragraph', <p><span><ul /></span></p>, '<ul> descendant <p>'],
    ['a link in a link', <a><span><a /></span></a>, '<a> descendant <a>'],
    ['a button in a button', <button><i><button /></i></button>, '<button> descendant <button>'],
    ['a form in a form', <form><div><form /></div></form>, '<form> descendant <form>'],
    ['a form in a paragraph', <p><form /></p>, '<form> descendant <p>'],
    ['a list item in a list item', <ul><li><div><li /></div></li></ul>, '<li> descendant <li>'],
    ['a description in a term', <dl><dt><dd /></dt></dl>, '<dd> descendant <dt>'],
    ['a heading in a heading', <h1><h2 /></h1>, '<h2> child <h1>'],
    ['a row outside of a table', <div><tr /></div>, '<tr> child <div>'],
    ['a row without a body', <table><tr /></table>, '<tr> child <table>'],
    ['a cell outside of a row', <table><tbody><td /></tbody></table>, '<td> child <tbody>'],
    ['something else in a row', <table><tbody><tr><span /></tr></tbody></table>, '<span> child <tr>'],
    ['a text in a row', <table><tbody><tr>text</tr></tbody></table>, 'text nodes child <tr>'],
    ['white space in a table', <table>{' '}<thead /></table>, 'whitespace text nodes child <table>'],
    ['a column outside of a group', <table><col /></table>, '<col> child <table>'],
  ]
  for (const [name, element, expected] of invalid)
    it(`warns about ${name}`, async () => {
      await mount(element)
      expect(nesting()).toEqual([expected])
      expect(matching(NESTING)[0]).toContain('This will cause a hydration error.')
    })

  const valid: [name: string, element: ReactNode][] = [
    ['a block in a button in a paragraph', <p><button><div /></button></p>],
    ['a list in a list item', <ul><li><ul><li /></ul></li></ul>],
    ['a link in a cell of a table in a link', <a><table><tbody><tr><td><a /></td></tr></tbody></table></a>],
    ['a whole table', <table><caption>c</caption><colgroup><col /></colgroup><thead><tr><th>h</th></tr></thead><tbody><tr><td><p>x</p></td></tr></tbody></table>],
    ['HTML in an svg in a paragraph', <p><svg><foreignObject><div /></foreignObject></svg></p>],
    ['inline content in a paragraph', <div><p>text<span><b>b</b></span></p><h1><span /></h1></div>],
    ['terms and descriptions', <dl><dt>t</dt><dd>d</dd><div><dt>t</dt><dd>d</dd></div></dl>],
  ]
  for (const [name, element] of valid)
    it(`does not warn about ${name}`, async () => {
      await mount(element)
      expect(errors).toEqual([])
    })

  it('does not look beyond the container of a portal', async () => {
    const container = document.createElement('div')
    await mount(<p>{createPortal(<section />, container)}</p>)
    expect(container.innerHTML).toBe('<section></section>')
    expect(errors).toEqual([])
  })

  it('looks at the container of the root', async () => {
    const { createRoot } = await import('react-dom/client')
    const { act } = await import('react')
    const container = document.createElement('p')
    const root = createRoot(container)
    await act(async () => root.render(<address />))
    expect(nesting()).toEqual(['<address> descendant <p>'])
    await act(async () => root.unmount())
  })
})

describe('warnings: the memo cache of compiled code', () => {
  it('warns when the size of the cache changes, and keeps the cache it had', async () => {
    const sizes: number[] = []
    function Compiled({ size }: { size: number }) {
      const $ = useMemoCache(size)
      sizes.push($.length)
      return null
    }
    const { render } = await mount(<Compiled size={2} />)
    expect(errors).toEqual([])
    await render(<Compiled size={3} />)
    expect(sizes).toEqual([2, 2])
    expect(errors).toEqual([
      'Expected a constant size argument for each invocation of useMemoCache. The previous cache was allocated with size 2 but size 3 was requested.',
    ])
  })
})

describe('warnings: props that are a mistake', () => {
  it('warns about a boolean className, which is not written', async () => {
    const { c } = await mount(<div className={true as any} />)
    expect(matching(/Received `true` for a non-boolean attribute `className`/)).toHaveLength(1)
    expect(c.innerHTML).toBe('<div></div>')
  })

  it('warns about children of a textarea', async () => {
    await mount(<textarea>{'a'}</textarea>)
    expect(matching(/Use the `defaultValue` or `value` props instead of setting children on <textarea>/)).toHaveLength(1)
  })

  it('warns about an empty src or href, which is not written', async () => {
    const { c } = await mount(
      <>
        <img src="" />
        <link href="" />
        <a href="">a</a>
      </>,
    )
    expect(c.innerHTML).toBe('<img><link><a href="">a</a>')
    expect(matching(/An empty string \(""\) was passed to the src attribute/)).toHaveLength(1)
    expect(matching(/An empty string \(""\) was passed to the href attribute/)).toHaveLength(1)
  })
})
