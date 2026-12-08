import { Children, Fragment, cloneElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { describe, expect, it } from 'vitest'
import { mount, quiet } from './util'

const keys = (nodes: ReactNode[] | null | undefined) => nodes!.map((n) => (isValidElement(n) ? n.key : n))

describe('Children', () => {
  it('toArray flattens, drops empty children and gives every element a key', () => {
    const out = Children.toArray([<a />, null, 'text', [<b />, false, [<i />, 7]], undefined, true])
    expect(out.map((n) => (isValidElement(n) ? n.type : n))).toEqual(['a', 'text', 'b', 'i', 7])
    expect(keys(out)).toEqual(['.0', 'text', '.3:0', '.3:2:0', 7])
  })

  it('toArray prefixes explicit keys and keeps them unique across nested arrays', () => {
    const out = Children.toArray([<a key="x" />, [<a key="x" />, <a key="y" />], [<a key="x" />]])
    expect(keys(out)).toEqual(['.$x', '.1:$x', '.1:$y', '.2:$x'])
  })

  it('toArray escapes the characters it uses as separators', () => {
    expect(keys(Children.toArray([<a key="a:b" />, <a key="a=b" />, <a key="a/b" />, <a key={1} />]))).toEqual(['.$a=2b', '.$a=0b', '.$a/b', '.$1'])
  })

  it('toArray of a single child, of nothing, and of a fragment', () => {
    expect(keys(Children.toArray(<a />))).toEqual(['.0'])
    expect(keys(Children.toArray(<a key="k" />))).toEqual(['.$k'])
    expect(Children.toArray(null)).toEqual([])
    expect(Children.toArray(undefined)).toEqual([])
    expect(Children.toArray('s')).toEqual(['s'])
    // A fragment is one child: it is not looked into.
    const out = Children.toArray(
      <>
        <a />
        <b />
      </>,
    )
    expect(out).toHaveLength(1)
    expect((out[0] as ReactElement).type).toBe(Fragment)
  })

  it('toArray keeps the props, including ref', () => {
    const ref = { current: null }
    const [el] = Children.toArray(<a ref={ref} href="/x" />) as ReactElement<any>[]
    expect(el.props.href).toBe('/x')
    expect(el.props.ref).toBe(ref)
  })

  it('toArray accepts iterables', () => {
    expect(keys(Children.toArray(new Set([<a />, <b key="k" />])))).toEqual(['.0', '.$k'])
  })

  it('map calls back for every child, empty ones included, and drops empty results', () => {
    const calls: [unknown, number][] = []
    const out = Children.map([<a />, null, 'text', [<b />, false], 5], (child, i) => {
      calls.push([isValidElement(child) ? child.type : child, i])
      return i === 2 ? null : <li>{child}</li>
    })
    expect(calls).toEqual([
      ['a', 0],
      [null, 1],
      ['text', 2],
      ['b', 3],
      [null, 4],
      [5, 5],
    ])
    expect(keys(out)).toEqual(['.0', '.1', '.3:0', '.3:1', '.4'])
  })

  it('map combines the key of the result with the key of the child', () => {
    const kids = [<a key="x" />, <a />]
    expect(keys(Children.map(kids, (c) => c))).toEqual(['.$x', '.1'])
    expect(keys(Children.map(kids, (c) => cloneElement(c, { key: 'new' })))).toEqual(['new/.$x', 'new/.1'])
    expect(keys(Children.map(kids, () => <b key="a/b" />))).toEqual(['a//b/.$x', 'a//b/.1'])
    expect(keys(Children.map(kids, () => <b />))).toEqual(['.$x', '.1'])
  })

  it('map flattens arrays returned by the callback', () => {
    const out = Children.map([<a key="x" />, <a />], (c) => [c, <b key="k" />, <i />, null, 'text'])
    expect(keys(out)).toEqual(['.$x/.$x', '.$x/.$k', '.$x/.2', 'text', '.1/.0', '.1/.$k', '.1/.2', 'text'])
  })

  it('map returns null and undefined as they are, and passes a this argument', () => {
    expect(Children.map(null, (c) => c)).toBe(null)
    expect(Children.map(undefined, (c) => c)).toBe(undefined)
    const self = {}
    let seen: unknown
    // The types do not declare the third argument, but React takes one.
    ;(Children.map as (...args: unknown[]) => unknown)(
      'a',
      function (this: unknown) {
        seen = this
      },
      self,
    )
    expect(seen).toBe(self)
  })

  it('count and forEach see every child, empty ones included', () => {
    const kids = [<a />, null, 'text', [<b />, false, []], 0]
    expect(Children.count(kids)).toBe(6)
    expect(Children.count(null)).toBe(0)
    expect(Children.count(undefined)).toBe(0)
    expect(Children.count('s')).toBe(1)
    const seen: number[] = []
    Children.forEach(kids, (_, i) => seen.push(i))
    expect(seen).toEqual([0, 1, 2, 3, 4, 5])
  })

  it('only returns a single element and throws otherwise', () => {
    const el = <a />
    expect(Children.only(el)).toBe(el)
    expect(() => Children.only([el])).toThrow()
    expect(() => Children.only('text')).toThrow()
    expect(() => Children.only(null)).toThrow()
  })

  it('rejects plain objects', () => {
    const restore = quiet()
    expect(() => Children.toArray({ a: 1 } as any)).toThrow()
    restore()
  })

  it('keeps state when a wrapper reorders the children it maps', async () => {
    const List = ({ children }: { children: ReactNode }) => <ul>{Children.map(children, (c) => <li>{c}</li>)}</ul>
    const App = ({ order }: { order: string[] }) => (
      <List>
        {order.map((k) => (
          <input key={k} defaultValue={k} />
        ))}
      </List>
    )
    const { c, render } = await mount(<App order={['a', 'b', 'c']} />)
    const [a, b, d] = [...c.querySelectorAll('li')]
    await render(<App order={['c', 'a', 'b']} />)
    expect([...c.querySelectorAll('li')]).toEqual([d, a, b])
    expect([...c.querySelectorAll('input')].map((i) => i.value)).toEqual(['c', 'a', 'b'])
  })
})
