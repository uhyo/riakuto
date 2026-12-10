import { useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act, click, hover, mount } from './util'

// Events of a portal's content go on to the React parent of the portal, wherever its DOM is.
let target: HTMLElement
beforeEach(() => {
  target = document.createElement('div')
  document.body.append(target)
})
afterEach(() => target.remove())

const fire = (el: Element | null, event: Event) => act(async () => void el!.dispatchEvent(event))

describe('events of a portal', () => {
  it('bubble through the component tree, not the DOM tree', async () => {
    const log: string[] = []
    const { c } = await mount(<div onClick={() => log.push('parent')}>{createPortal(<button>x</button>, target)}</div>)
    expect(c.innerHTML).toBe('<div></div>')
    await click(target.querySelector('button'))
    expect(log).toEqual(['parent'])
  })

  it('run capture handlers from the root down and the others from the target up', async () => {
    const log: string[] = []
    const on = (name: string) => ({ onClick: () => log.push(name), onClickCapture: () => log.push(name + ' capture') })
    await mount(
      <section {...on('outer')}>
        <div {...on('parent')}>
          {createPortal(
            <p {...on('inside')}>
              <button {...on('button')}>x</button>
            </p>,
            target,
          )}
        </div>
      </section>,
    )
    await click(target.querySelector('button'))
    expect(log).toEqual(['outer capture', 'parent capture', 'inside capture', 'button capture', 'button', 'inside', 'parent', 'outer'])
  })

  it('have the handling element as currentTarget and the real target', async () => {
    const seen: [string, string][] = []
    const see = (e: { currentTarget: Element; target: EventTarget }) => seen.push([e.currentTarget.id, (e.target as Element).id])
    await mount(
      <div id="parent" onClick={see} onClickCapture={see}>
        {createPortal(<button id="button">x</button>, target)}
      </div>,
    )
    await click(target.querySelector('button'))
    expect(seen).toEqual([['parent', 'button'], ['parent', 'button']])
  })

  it('stop at stopPropagation, inside the portal or outside', async () => {
    const log: string[] = []
    const Case = ({ stopAt }: { stopAt: string }) => {
      const on = (name: string) => ({
        onClick: (e: { stopPropagation(): void }) => {
          log.push(name)
          if (name === stopAt) e.stopPropagation()
        },
      })
      return (
        <section {...on('outer')}>
          <div {...on('parent')}>{createPortal(<button {...on('button')}>x</button>, target)}</div>
        </section>
      )
    }
    const { render } = await mount(<Case stopAt="button" />)
    await click(target.querySelector('button'))
    expect(log).toEqual(['button'])
    log.length = 0
    await render(<Case stopAt="parent" />)
    await click(target.querySelector('button'))
    expect(log).toEqual(['button', 'parent'])
  })

  it('stop in the capture phase', async () => {
    const log: string[] = []
    await mount(
      <div
        onClickCapture={(e) => {
          log.push('parent capture')
          e.stopPropagation()
        }}
        onClick={() => log.push('parent')}
      >
        {createPortal(<button onClick={() => log.push('button')}>x</button>, target)}
      </div>,
    )
    await click(target.querySelector('button'))
    expect(log).toEqual(['parent capture'])
  })

  it('pass through nested portals', async () => {
    const second = document.createElement('div')
    document.body.append(second)
    const log: string[] = []
    const on = (name: string) => ({ onClick: () => log.push(name), onClickCapture: () => log.push(name + ' capture') })
    await mount(
      <div {...on('root')}>
        {createPortal(<p {...on('first')}>{createPortal(<button {...on('second')}>x</button>, second)}</p>, target)}
      </div>,
    )
    await click(second.querySelector('button'))
    expect(log).toEqual(['root capture', 'first capture', 'second capture', 'second', 'first', 'root'])
    log.length = 0
    await click(target.querySelector('p'))
    expect(log).toEqual(['root capture', 'first capture', 'first', 'root'])
    second.remove()
  })

  it('reach each handler once when the container is inside the parent', async () => {
    const log: string[] = []
    function App() {
      const [el, setEl] = useState<HTMLElement | null>(null)
      return (
        <div onClick={() => log.push('parent')}>
          <span onClick={() => log.push('sibling')} />
          <p ref={setEl} />
          {el && createPortal(<button onClick={() => log.push('button')}>x</button>, el)}
        </div>
      )
    }
    const { c } = await mount(<App />)
    await click(c.querySelector('button'))
    expect(log).toEqual(['button', 'parent'])
  })

  it('reach the ancestors when several portals share a container', async () => {
    const log: string[] = []
    const Box = ({ name, children }: { name: string; children?: ReactNode }) => (
      <div onClick={() => log.push(name)}>
        {createPortal(<button id={name}>x</button>, target)}
        {children}
      </div>
    )
    await mount(
      <>
        <Box name="a" />
        <Box name="b" />
      </>,
    )
    await click(target.querySelector('#b'))
    await click(target.querySelector('#a'))
    expect(log).toEqual(['b', 'a'])
  })

  it('reach handlers that are added after the portal', async () => {
    const log: string[] = []
    const App = ({ on }: { on: boolean }) => (
      <div onKeyDown={on ? () => log.push('parent') : undefined}>{createPortal(<button>x</button>, target)}</div>
    )
    const { render } = await mount(<App on={false} />)
    const key = () => fire(target.querySelector('button'), new KeyboardEvent('keydown', { bubbles: true }))
    await key()
    await render(<App on />)
    await key()
    await render(<App on={false} />)
    await key()
    expect(log).toEqual(['parent'])
  })

  it('reach content that is added to the portal later', async () => {
    const log: string[] = []
    const App = ({ items }: { items: string[] }) => (
      <div onClick={(e) => log.push((e.target as Element).id)}>{createPortal(items.map((i) => <button key={i} id={i} />), target)}</div>
    )
    const { render } = await mount(<App items={['a']} />)
    await render(<App items={['b', 'a']} />)
    await click(target.querySelector('#b'))
    await click(target.querySelector('#a'))
    expect(log).toEqual(['b', 'a'])
  })

  it('do not leave the portal when the event does not bubble', async () => {
    const log: string[] = []
    await mount(
      <div onScroll={() => log.push('parent')} onScrollCapture={() => log.push('parent capture')}>
        {createPortal(<p onScroll={() => log.push('inside')}>x</p>, target)}
      </div>,
    )
    await fire(target.querySelector('p'), new Event('scroll'))
    expect(log).toEqual(['parent capture', 'inside'])
  })

  it('include focus and change events', async () => {
    const log: string[] = []
    await mount(
      <div onFocus={() => log.push('focus')} onBlur={() => log.push('blur')} onChange={() => log.push('change')}>
        {createPortal(<input defaultValue="" />, target)}
      </div>,
    )
    const input = target.querySelector('input')!
    await act(async () => input.focus())
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'a')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => input.blur())
    expect(log).toEqual(['focus', 'change', 'blur'])
  })

  it('render once for the handlers on both sides of the portal', async () => {
    const seen: string[] = []
    let renders = 0
    function App() {
      const [a, setA] = useState(0)
      const [b, setB] = useState(0)
      const [k, setK] = useState(0)
      renders++
      const look = () => seen.push(target.textContent!)
      return (
        <div
          onClickCapture={() => setK(k + 1)}
          onClick={() => {
            look()
            setB(b + 1)
          }}
        >
          {createPortal(
            <button
              onClick={() => {
                look()
                setA(a + 1)
              }}
            >
              {a},{b},{k}
            </button>,
            target,
          )}
        </div>
      )
    }
    await mount(<App />)
    renders = 0
    await click(target.querySelector('button'))
    expect(seen).toEqual(['0,0,0', '0,0,0'])
    expect(target.textContent).toBe('1,1,1')
    expect(renders).toBe(1)
  })

  it('keep going when a handler throws', async () => {
    const log: string[] = []
    const errors: unknown[] = []
    const onError = (e: ErrorEvent) => {
      errors.push(e.error)
      e.preventDefault()
    }
    window.addEventListener('error', onError)
    await mount(
      <section onClick={() => log.push('outer')}>
        <div
          onClick={() => {
            log.push('parent')
            throw new Error('boom')
          }}
        >
          {createPortal(<button>x</button>, target)}
        </div>
      </section>,
    )
    await click(target.querySelector('button'))
    window.removeEventListener('error', onError)
    expect(log).toEqual(['parent', 'outer'])
    expect(errors.map((e: any) => e.message)).toEqual(['boom'])
  })

  it('stop when the portal is removed', async () => {
    const log: string[] = []
    const App = ({ show }: { show: boolean }) => <div onClick={() => log.push('parent')}>{show && createPortal(<button>x</button>, target)}</div>
    const { render } = await mount(<App show />)
    const button = target.querySelector('button')
    await render(<App show={false} />)
    target.append(button!)
    await click(button)
    expect(log).toEqual([])
  })

  it('count the portal as inside its parent for mouse enter and leave', async () => {
    const log: string[] = []
    const on = (name: string) => ({ onMouseEnter: () => log.push(name + ' enter'), onMouseLeave: () => log.push(name + ' leave') })
    const { c } = await mount(
      <section {...on('outer')}>
        <div {...on('parent')}>
          <span>x</span>
          {createPortal(
            <p {...on('inside')}>
              <button {...on('button')}>x</button>
            </p>,
            target,
          )}
        </div>
      </section>,
    )
    const button = target.querySelector('button')
    await hover(null, c.querySelector('span'))
    expect(log).toEqual(['outer enter', 'parent enter'])
    log.length = 0
    // Into the portal and back: the parent is neither left nor entered.
    await hover(c.querySelector('span'), button)
    expect(log).toEqual(['inside enter', 'button enter'])
    log.length = 0
    await hover(button, c.querySelector('span'))
    expect(log).toEqual(['button leave', 'inside leave'])
    log.length = 0
    await hover(c.querySelector('span'), null)
    expect(log).toEqual(['parent leave', 'outer leave'])
    log.length = 0
    // From the outside into the portal and out again: the React ancestors are entered and left with it.
    await hover(document.body, button)
    expect(log).toEqual(['outer enter', 'parent enter', 'inside enter', 'button enter'])
    log.length = 0
    await hover(button, document.body)
    expect(log).toEqual(['button leave', 'inside leave', 'parent leave', 'outer leave'])
  })

  it('give the element that is entered or left as currentTarget of mouse enter and leave', async () => {
    const seen: string[] = []
    const see = (e: { type: string; currentTarget: Element }) => seen.push(e.type + ' ' + e.currentTarget.id)
    await mount(
      <div id="parent" onMouseEnter={see} onMouseLeave={see}>
        {createPortal(<button id="button" onMouseEnter={see} onMouseLeave={see} />, target)}
      </div>,
    )
    await hover(document.body, target.querySelector('button'))
    await hover(target.querySelector('button'), document.body)
    expect(seen).toEqual(['mouseenter parent', 'mouseenter button', 'mouseleave button', 'mouseleave parent'])
  })
})
