import { createElement, useState } from 'react'
import { describe, expect, it } from 'vitest'
import { act, click, hover, mount } from './util'

describe('mouse enter and leave', () => {
  const setup = async () => {
    const log: string[] = []
    const on = (name: string) => ({
      onMouseEnter: () => log.push(`enter ${name}`),
      onMouseLeave: () => log.push(`leave ${name}`),
    })
    const { c } = await mount(
      <div id="outer" {...on('outer')}>
        <p id="a" {...on('a')}>
          <b id="deep" {...on('deep')} />
        </p>
        <p id="b" {...on('b')} />
      </div>,
    )
    const $ = (id: string) => c.querySelector('#' + id)
    return { log, $, take: () => log.splice(0) }
  }

  it('enters from the outside in and leaves from the inside out', async () => {
    const { $, take } = await setup()
    await hover(null, $('deep'))
    expect(take()).toEqual(['enter outer', 'enter a', 'enter deep'])
    await hover($('deep'), null)
    expect(take()).toEqual(['leave deep', 'leave a', 'leave outer'])
  })

  it('does not tell a parent about moves between its children', async () => {
    const { $, take } = await setup()
    await hover(null, $('a'))
    take()
    await hover($('a'), $('b'))
    expect(take()).toEqual(['leave a', 'enter b'])
    await hover($('b'), $('deep'))
    expect(take()).toEqual(['leave b', 'enter a', 'enter deep'])
    await hover($('deep'), $('a'))
    expect(take()).toEqual(['leave deep'])
    await hover($('a'), $('outer'))
    expect(take()).toEqual(['leave a'])
  })

  it('renders updates made in the handlers', async () => {
    function App() {
      const [over, set] = useState(false)
      return (
        <div onMouseEnter={() => set(true)} onMouseLeave={() => set(false)}>
          {over ? 'over' : 'out'}
        </div>
      )
    }
    const { c } = await mount(<App />)
    await hover(null, c.firstElementChild)
    expect(c.textContent).toBe('over')
    await hover(c.firstElementChild, null)
    expect(c.textContent).toBe('out')
  })
})

describe('event edge cases', () => {
  it('keeps running other handlers when one throws', async () => {
    const log: string[] = []
    const errors: unknown[] = []
    const onError = (e: ErrorEvent) => {
      errors.push(e.error)
      e.preventDefault()
    }
    window.addEventListener('error', onError)
    const { c } = await mount(
      <div onClick={() => log.push('outer')}>
        <button
          onClick={() => {
            throw new Error('boom')
          }}
        >
          x
        </button>
      </div>,
    )
    await click(c.querySelector('button'))
    window.removeEventListener('error', onError)
    expect(log).toEqual(['outer'])
    expect(errors.map((e: any) => e.message)).toEqual(['boom'])
  })

  it('ignores what a handler returns', async () => {
    let prevented: boolean | undefined
    const { c } = await mount(
      <div onClick={(e) => (prevented = e.defaultPrevented)}>
        <a href="#x" onClick={(() => false) as any}>
          x
        </a>
      </div>,
    )
    await click(c.querySelector('a'))
    expect(prevented).toBe(false)
  })

  it('does not call handlers of a disabled button', async () => {
    const log: string[] = []
    const { c } = await mount(
      <button disabled onClick={() => log.push('click')}>
        x
      </button>,
    )
    await act(async () => c.querySelector('button')!.click())
    expect(log).toEqual([])
  })

  it('supports capture handlers whose event name ends in "capture"', async () => {
    const log: string[] = []
    const { c } = await mount(
      <div onGotPointerCapture={() => log.push('got')} onLostPointerCaptureCapture={() => log.push('lost capture')}>
        <i onLostPointerCapture={() => log.push('lost')} />
      </div>,
    )
    const i = c.querySelector('i')!
    await act(async () => void i.dispatchEvent(new Event('gotpointercapture', { bubbles: true })))
    await act(async () => void i.dispatchEvent(new Event('lostpointercapture', { bubbles: true })))
    expect(log).toEqual(['got', 'lost capture', 'lost'])
  })

  it('handles events that do not bubble on the element itself', async () => {
    const log: string[] = []
    const { c } = await mount(
      <div onScroll={() => log.push('outer scroll')}>
        <img onLoad={() => log.push('load')} onError={() => log.push('error')} />
        <p onScroll={() => log.push('scroll')} />
      </div>,
    )
    const img = c.querySelector('img')!
    await act(async () => void img.dispatchEvent(new Event('load')))
    await act(async () => void img.dispatchEvent(new Event('error')))
    await act(async () => void c.querySelector('p')!.dispatchEvent(new Event('scroll')))
    expect(log).toEqual(['load', 'error', 'scroll'])
  })

  it('lets a handler assign currentTarget, also once the event is over', async () => {
    // Ariakit keeps an event and assigns its currentTarget later, from a timer.
    const seen: string[] = []
    let kept: any
    let docSaw = ''
    const onDoc = (e: Event) => (docSaw = (e.currentTarget as any).nodeName)
    document.addEventListener('click', onDoc)
    const { c } = await mount(
      <div
        id="outer"
        onClick={(e) => {
          seen.push(e.currentTarget.id)
          kept = e
        }}
      >
        <button
          id="inner"
          onClick={(e: any) => {
            e.currentTarget = c
            seen.push(e.currentTarget === c ? 'assigned' : 'not assigned')
          }}
        />
      </div>,
    )
    await click(c.querySelector('button'))
    document.removeEventListener('click', onDoc)
    const span = document.createElement('span')
    kept.currentTarget = span
    expect([...seen, kept.currentTarget === span, docSaw]).toEqual(['assigned', 'outer', true, '#document'])
  })
})

class XWidget extends HTMLElement {
  _data: unknown
  sets = 0
  get data() {
    return this._data
  }
  set data(v) {
    this.sets++
    this._data = v
  }
  callback: unknown = null
}
customElements.define('x-widget', XWidget)

describe('custom elements', () => {
  // Typed loosely: the JSX types of the two libraries declare custom elements differently.
  const h = createElement as (type: string, props?: any, ...children: any[]) => any
  const widget = (c: Element) => c.querySelector('x-widget') as XWidget

  it('sets a prop as a property when the element has one, otherwise as an attribute', async () => {
    const data = { a: 1 }
    const fn = () => {}
    const { c, render } = await mount(h('x-widget', { data, callback: fn, label: 'l', count: 3, on: true, off: false, 'aria-label': 'w' }))
    const el = widget(c)
    expect(el).toBeInstanceOf(XWidget)
    expect([el.data, el.callback]).toEqual([data, fn])
    expect(el.hasAttribute('data')).toBe(false)
    expect([el.getAttribute('label'), el.getAttribute('count'), el.getAttribute('on'), el.hasAttribute('off'), el.getAttribute('aria-label')]).toEqual(['l', '3', '', false, 'w'])
    const next = { a: 2 }
    await render(h('x-widget', { data: next, count: 4 }))
    expect(widget(c)).toBe(el)
    expect(el.data).toBe(next)
    expect([el.hasAttribute('label'), el.getAttribute('count'), el.hasAttribute('on')]).toEqual([false, '4', false])
  })

  it('does not set a property again when the prop is unchanged', async () => {
    const data = { a: 1 }
    const { c, render } = await mount(h('x-widget', { data, title: 'a' }))
    await render(h('x-widget', { data, title: 'b' }))
    expect(widget(c).sets).toBe(1)
  })

  it('uses class and style like any element, and renders children', async () => {
    const { c } = await mount(h('x-widget', { className: 'a b', style: { color: 'red' } }, h('i', null, 'child')))
    const el = widget(c)
    expect([el.getAttribute('class'), el.style.color, el.innerHTML]).toEqual(['a b', 'red', '<i>child</i>'])
  })

  it('listens to custom events under the exact name that follows "on"', async () => {
    const log: string[] = []
    const on = (name: string) => () => log.push(name)
    const { c } = await mount(
      h('x-widget', {
        onMyEvent: on('MyEvent'),
        'onmy-event': on('my-event'),
        onlower: on('lower'),
        onClick: on('click'),
        onMyEventCapture: on('MyEvent capture'),
      }),
    )
    const el = widget(c)
    for (const name of ['MyEvent', 'my-event', 'lower', 'myevent', 'Lower']) await act(async () => void el.dispatchEvent(new CustomEvent(name)))
    await click(el)
    expect(log).toEqual(['MyEvent capture', 'MyEvent', 'my-event', 'lower', 'click'])
  })

  it('replaces and removes custom event handlers', async () => {
    const log: string[] = []
    const { c, render } = await mount(h('x-widget', { onPing: () => log.push('a') }))
    const el = widget(c)
    const ping = () => act(async () => void el.dispatchEvent(new CustomEvent('Ping')))
    await ping()
    await render(h('x-widget', { onPing: () => log.push('b') }))
    await ping()
    await render(h('x-widget'))
    await ping()
    expect(log).toEqual(['a', 'b'])
  })

  it('creates customized built-in elements with is', async () => {
    const { c } = await mount(h('button', { is: 'x-button' }, 'b'))
    expect(c.innerHTML).toBe('<button is="x-button">b</button>')
  })
})

// What makes these interesting is the microtasks a browser runs between the listeners of an event.
// jsdom does not do that for a scripted click, so the real check is `npm run test:browser`.
describe('one event, one render', () => {
  it('renders once for all the handlers of an event, after the last one', async () => {
    const seen: string[] = []
    let renders = 0
    function App() {
      const [a, setA] = useState(0)
      const [b, setB] = useState(0)
      const [k, setK] = useState(0)
      renders++
      const look = () => seen.push(document.querySelector('button')!.textContent!)
      return (
        <div
          onClickCapture={() => setK(k + 1)}
          onClick={() => {
            look()
            setB(b + 1)
          }}
        >
          <button
            onClick={() => {
              look()
              setA(a + 1)
            }}
          >
            {a},{b},{k}
          </button>
        </div>
      )
    }
    const { c } = await mount(<App />)
    renders = 0
    await click(c.querySelector('button'))
    expect(seen).toEqual(['0,0,0', '0,0,0'])
    expect(c.textContent).toBe('1,1,1')
    expect(renders).toBe(1)
  })

  it('renders when a handler stops the event', async () => {
    function App() {
      const [n, set] = useState(0)
      return (
        <div onClick={() => set(100)}>
          <button
            onClick={(e) => {
              e.stopPropagation()
              set(n + 1)
            }}
          >
            {n}
          </button>
        </div>
      )
    }
    const { c } = await mount(<App />)
    await click(c.querySelector('button'))
    expect(c.textContent).toBe('1')
  })

  it('counts an event dispatched from inside a handler as part of the outer one', async () => {
    const seen: string[] = []
    let renders = 0
    function App() {
      const [a, setA] = useState(0)
      const [b, setB] = useState(0)
      renders++
      return (
        <>
          <button
            id="outer"
            onClick={() => {
              document.getElementById('inner')!.click()
              seen.push(document.getElementById('outer')!.parentElement!.textContent!)
              setB(b + 1)
            }}
          >
            {b}
          </button>
          <button id="inner" onClick={() => setA(a + 1)}>
            {a}
          </button>
        </>
      )
    }
    const { c } = await mount(<App />)
    renders = 0
    await click(c.querySelector('#outer'))
    expect(seen).toEqual(['00'])
    expect(c.textContent).toBe('11')
    expect(renders).toBe(1)
  })
})
