// `memo` of a type that is not a function component. React renders the element that the memo wraps as its child:
// a context (as Waku does with `memo(ChildrenContext)`), a host element, `forwardRef` or a class.
import { Component, createContext, type ComponentProps, type FC, forwardRef, memo, useContext, useState, type ReactNode } from 'react'
import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { act, mount } from './util'

const Ctx = createContext('outer')
const Read = () => <i>{useContext(Ctx)}</i>
const MemoCtx = memo(Ctx)
// React's types take only components, so the host element goes in as one.
const MemoDiv = memo('div' as unknown as FC<ComponentProps<'div'>>)
const MemoRef = memo(forwardRef<HTMLSpanElement, { children?: ReactNode }>((props, ref) => <span ref={ref}>{props.children}</span>))
class Hello extends Component<{ name: string }> {
  render() {
    return <b>hello {this.props.name}</b>
  }
}
const MemoClass = memo(Hello)

const page = (value: string) => (
  <>
    <MemoCtx value={value}>
      <Read />
    </MemoCtx>
    <MemoDiv className="d">div</MemoDiv>
    <MemoRef>ref</MemoRef>
    <MemoClass name="class" />
  </>
)
const html = (value: string) =>
  `<i>${value}</i><div class="d">div</div><span>ref</span><b>hello <!-- -->class</b>`

describe('memo of a type that is not a function component', () => {
  it('renders on the server', () => {
    expect(renderToString(page('inner'))).toBe(html('inner'))
  })

  it('renders on the client, and updates', async () => {
    let set!: (v: string) => void
    function App() {
      const [value, setValue] = useState('first')
      set = setValue
      return page(value)
    }
    const { c } = await mount(<App />)
    expect(c.innerHTML).toBe(html('first').replace('<!-- -->', ''))
    await act(async () => set('second'))
    expect(c.innerHTML).toBe(html('second').replace('<!-- -->', ''))
  })

  it('gives the wrapped host element its ref', async () => {
    let span: HTMLSpanElement | null = null
    let div: HTMLDivElement | null = null
    await mount(
      <>
        <MemoRef ref={(el: HTMLSpanElement | null) => void (span = el)}>x</MemoRef>
        <MemoDiv ref={(el: HTMLDivElement | null) => void (div = el)} />
      </>,
    )
    expect(span).toBeInstanceOf(HTMLSpanElement)
    expect(div).toBeInstanceOf(HTMLDivElement)
  })
})
