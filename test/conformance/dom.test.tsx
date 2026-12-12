import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import { act, click, mount, type } from './util'

describe('host props', () => {
  it('sets, updates and removes attributes', async () => {
    const { c, render } = await mount(<div className="a" id="x" title="t" data-n={1} aria-hidden={false} hidden tabIndex={-1} />)
    const div = c.firstElementChild!
    expect(div.outerHTML).toBe('<div class="a" id="x" title="t" data-n="1" aria-hidden="false" hidden="" tabindex="-1"></div>')
    await render(<div className="b" data-n={2} aria-hidden />)
    expect(c.firstElementChild).toBe(div)
    expect(div.className).toBe('b')
    expect(div.hasAttribute('id')).toBe(false)
    expect(div.hasAttribute('title')).toBe(false)
    expect(div.hasAttribute('hidden')).toBe(false)
    expect(div.hasAttribute('tabindex')).toBe(false)
    expect(div.getAttribute('data-n')).toBe('2')
    expect(div.getAttribute('aria-hidden')).toBe('true')
  })

  it('writes true and false for the attributes that are keywords, not booleans', async () => {
    const { c, render } = await mount(
      <div>
        <p spellCheck={false} draggable={false} />
        <svg focusable={false} />
      </div>,
    )
    const [p, svg] = c.firstElementChild!.children
    const read = () => ['spellcheck', 'draggable'].map((k) => p.getAttribute(k)).concat(svg.getAttribute('focusable'))
    expect(read()).toEqual(['false', 'false', 'false'])
    await render(
      <div>
        <p spellCheck draggable />
        <svg focusable />
      </div>,
    )
    expect(read()).toEqual(['true', 'true', 'true'])
  })

  it('applies and diffs style objects', async () => {
    const { c, render } = await mount(<div style={{ color: 'red', width: 10, opacity: 0.5, '--x': 1 } as any} />)
    const s = (c.firstElementChild as HTMLElement).style
    expect([s.color, s.width, s.opacity, s.getPropertyValue('--x')]).toEqual(['red', '10px', '0.5', '1'])
    await render(<div style={{ width: 20 }} />)
    expect([s.color, s.width, s.opacity]).toEqual(['', '20px', ''])
    await render(<div />)
    expect(s.width).toBe('')
  })

  it('writes numbers as they are for unitless style properties', async () => {
    const unitless = { aspectRatio: 2, tabSize: 4, scale: 2, strokeWidth: 3, strokeDasharray: 5, strokeDashoffset: 6, strokeMiterlimit: 7, borderImageSlice: 8, borderImageWidth: 9, borderImageOutset: 10, columns: 2, order: 1, zIndex: 3, lineHeight: 1.5, flex: 1, gridRow: 2, gridColumnEnd: 3, WebkitLineClamp: 2 }
    // Grid tracks and gaps are lengths, although their names look like the unitless grid lines.
    const lengths = { gridAutoRows: 10, gridTemplateColumns: 20, gridRowGap: 5, columnGap: 6, flexBasis: 7, columnWidth: 8, outlineOffset: 9, strokeLinecap: 1 }
    const { c } = await mount(<div style={{ ...unitless, ...lengths } as any} />)
    const set = (c.firstElementChild as HTMLElement).style
    // What the DOM keeps of a value depends on the DOM; what matters is that both libraries hand it the same one.
    const seen: Record<string, string> = {}
    for (const k in { ...unitless, ...lengths }) seen[k] = (set as any)[k]
    const expected = document.createElement('div').style as any
    for (const k in unitless) expected[k] = '' + (unitless as any)[k]
    for (const k in lengths) expected[k] = (lengths as any)[k] + 'px'
    for (const k in seen) expect([k, seen[k]]).toEqual([k, expected[k]])
    expect(set.aspectRatio).not.toBe('')
  })

  it('writes 0 without a unit, and a boolean as no value', async () => {
    // These take a number but not a length: `0px` would not be a valid value for them.
    const { c, render } = await mount(<div style={{ fontSizeAdjust: 0, shapeImageThreshold: 0, color: 'red', '--x': 'a' } as any} />)
    const s = (c.firstElementChild as HTMLElement).style as any
    expect([s.fontSizeAdjust, s.shapeImageThreshold]).toEqual(['0', '0'])
    await render(<div style={{ fontSizeAdjust: 0, shapeImageThreshold: 0, color: true, '--x': false } as any} />)
    expect([s.color, s.getPropertyValue('--x')]).toEqual(['', ''])
  })

  it('handles label, input and boolean attributes', async () => {
    const { c } = await mount(
      <form>
        <label htmlFor="i">l</label>
        <input id="i" type="checkbox" disabled readOnly maxLength={3} defaultChecked />
        <button disabled={false}>b</button>
      </form>,
    )
    const input = c.querySelector('input')!
    expect(c.querySelector('label')!.getAttribute('for')).toBe('i')
    expect([input.disabled, input.readOnly, input.maxLength, input.checked]).toEqual([true, true, 3, true])
    expect(c.querySelector('button')!.disabled).toBe(false)
  })

  it('renders SVG with the right namespace and attribute names', async () => {
    const { c } = await mount(
      <svg viewBox="0 0 10 10" className="icon">
        <circle cx={5} cy={5} r={4} strokeWidth={2} fillOpacity={0.5} />
        <foreignObject>
          <div className="html" />
        </foreignObject>
      </svg>,
    )
    const svg = c.querySelector('svg')!
    const circle = c.querySelector('circle')!
    expect(svg.namespaceURI).toBe('http://www.w3.org/2000/svg')
    expect(svg.getAttribute('viewBox')).toBe('0 0 10 10')
    expect(svg.getAttribute('class')).toBe('icon')
    expect(circle.namespaceURI).toBe('http://www.w3.org/2000/svg')
    expect(circle.getAttribute('stroke-width')).toBe('2')
    expect(circle.getAttribute('fill-opacity')).toBe('0.5')
    expect(c.querySelector('.html')!.namespaceURI).toBe('http://www.w3.org/1999/xhtml')
  })

  it('writes nonce as an attribute, which the nonce property of a browser does not', async () => {
    // A browser keeps the value of the `nonce` property to itself and leaves the attribute alone.
    // jsdom's property writes the attribute, so here it does what a browser's does.
    const proto = HTMLElement.prototype as any
    const original = Object.getOwnPropertyDescriptor(proto, 'nonce')
    const values = new WeakMap<object, string>()
    Object.defineProperty(proto, 'nonce', { configurable: true, get() { return values.get(this) ?? '' }, set(v) { values.set(this, String(v)) } })
    try {
      const { c, render } = await mount(<script nonce="n" />)
      expect(c.innerHTML).toBe('<script nonce="n"></script>')
      await render(<script nonce="m" />)
      expect(c.innerHTML).toBe('<script nonce="m"></script>')
      await render(<script />)
      expect(c.innerHTML).toBe('<script></script>')
    } finally {
      if (original) Object.defineProperty(proto, 'nonce', original)
      else delete proto.nonce
    }
  })

  it('supports dangerouslySetInnerHTML', async () => {
    const { c, render } = await mount(<div dangerouslySetInnerHTML={{ __html: '<b>a</b>' }} />)
    expect(c.innerHTML).toBe('<div><b>a</b></div>')
    await render(<div dangerouslySetInnerHTML={{ __html: '<i>b</i>' }} />)
    expect(c.innerHTML).toBe('<div><i>b</i></div>')
  })
})

describe('events', () => {
  it('runs capture handlers down, then bubble handlers up', async () => {
    const log: string[] = []
    const on = (s: string) => () => void log.push(s)
    const { c } = await mount(
      <div onClick={on('outer')} onClickCapture={on('outer capture')}>
        <p onClick={on('middle')} onClickCapture={on('middle capture')}>
          <button onClick={on('inner')}>x</button>
        </p>
      </div>,
    )
    await click(c.querySelector('button'))
    expect(log).toEqual(['outer capture', 'middle capture', 'inner', 'middle', 'outer'])
  })

  it('stops propagation between handlers', async () => {
    const log: string[] = []
    const { c } = await mount(
      <div onClick={() => log.push('outer')}>
        <button
          onClick={(e) => {
            e.stopPropagation()
            log.push('inner')
          }}
        >
          x
        </button>
      </div>,
    )
    await click(c.querySelector('button'))
    expect(log).toEqual(['inner'])
  })

  it('passes an event with the usual fields and React extras', async () => {
    let seen: any
    const { c } = await mount(
      <div
        onClick={(e) => {
          seen = {
            type: e.type,
            target: (e.target as Element).tagName,
            currentTarget: e.currentTarget.tagName,
            native: e.nativeEvent instanceof MouseEvent,
            prevented: e.isDefaultPrevented(),
            stopped: e.isPropagationStopped(),
          }
          e.persist()
          e.preventDefault()
          seen.after = e.isDefaultPrevented()
        }}
      >
        <button>x</button>
      </div>,
    )
    await click(c.querySelector('button'))
    expect(seen).toEqual({ type: 'click', target: 'BUTTON', currentTarget: 'DIV', native: true, prevented: false, stopped: false, after: true })
  })

  it('always calls the latest handler, and none once it is removed', async () => {
    const log: string[] = []
    const App = ({ tag }: { tag?: string }) => <button onClick={tag ? () => log.push(tag) : undefined}>x</button>
    const { c, render } = await mount(<App tag="a" />)
    await click(c.querySelector('button'))
    await render(<App tag="b" />)
    await click(c.querySelector('button'))
    await render(<App />)
    await click(c.querySelector('button'))
    expect(log).toEqual(['a', 'b'])
  })

  it('batches the updates of one event into one render', async () => {
    let renders = 0
    function App() {
      const [a, setA] = useState(0)
      const [b, setB] = useState(0)
      renders++
      return (
        <button
          onClick={() => {
            setA((x) => x + 1)
            setB((x) => x + 1)
            setA((x) => x + 1)
          }}
        >
          {a},{b}
        </button>
      )
    }
    const { c } = await mount(<App />)
    renders = 0
    await click(c.querySelector('button'))
    expect(c.textContent).toBe('2,1')
    expect(renders).toBe(1)
  })

  it('maps onDoubleClick, and bubbles onFocus and onBlur', async () => {
    const log: string[] = []
    const { c } = await mount(
      <div onFocus={() => log.push('focus')} onBlur={() => log.push('blur')} onDoubleClick={() => log.push('dbl')}>
        <input />
      </div>,
    )
    const input = c.querySelector('input')!
    await act(async () => input.focus())
    await act(async () => input.blur())
    await act(async () => void input.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })))
    expect(log).toEqual(['focus', 'blur', 'dbl'])
  })
})

describe('form controls', () => {
  it('updates a controlled input on every edit', async () => {
    function App() {
      const [v, set] = useState('a')
      return (
        <>
          <input value={v} onChange={(e) => set(e.target.value.toUpperCase())} />
          <p>{v}</p>
        </>
      )
    }
    const { c } = await mount(<App />)
    const input = c.querySelector('input')!
    expect(input.value).toBe('a')
    await type(input, 'ab')
    expect(input.value).toBe('AB')
    expect(c.querySelector('p')!.textContent).toBe('AB')
  })

  it('reverts a controlled input whose state did not change', async () => {
    const { c } = await mount(<input value="fixed" onChange={() => {}} />)
    const input = c.querySelector('input')!
    await type(input, 'changed')
    expect(input.value).toBe('fixed')
  })

  it('controls checkboxes', async () => {
    function App({ locked }: { locked?: boolean }) {
      const [on, set] = useState(false)
      return <input type="checkbox" checked={on} onChange={(e) => locked || set(e.target.checked)} />
    }
    const { c, render } = await mount(<App />)
    const input = c.querySelector('input')!
    await click(input)
    expect(input.checked).toBe(true)
    await render(<App locked />)
    await click(input)
    expect(input.checked).toBe(true)
  })

  it('controls textarea and select', async () => {
    function App() {
      const [t, setT] = useState('hello')
      const [s, setS] = useState('b')
      return (
        <>
          <textarea value={t} onChange={(e) => setT(e.target.value)} />
          <select value={s} onChange={(e) => setS(e.target.value)}>
            <option value="a">A</option>
            <option value="b">B</option>
            <option value="c">C</option>
          </select>
          <p>
            {t}/{s}
          </p>
        </>
      )
    }
    const { c } = await mount(<App />)
    const textarea = c.querySelector('textarea')!
    const select = c.querySelector('select')!
    expect(textarea.value).toBe('hello')
    expect(select.value).toBe('b')
    await type(textarea, 'bye')
    await act(async () => {
      select.value = 'c'
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(c.querySelector('p')!.textContent).toBe('bye/c')
    expect(select.value).toBe('c')
  })

  it('supports multiple select and defaultValue', async () => {
    const { c } = await mount(
      <>
        <select multiple value={['a', 'c']} onChange={() => {}}>
          <option value="a">A</option>
          <option value="b">B</option>
          <option value="c">C</option>
        </select>
        <select defaultValue="b">
          <option value="a">A</option>
          <option value="b">B</option>
        </select>
        <input defaultValue="x" />
        <textarea defaultValue="y" />
      </>,
    )
    const [multi, single] = c.querySelectorAll('select')
    expect([...multi.selectedOptions].map((o) => o.value)).toEqual(['a', 'c'])
    expect(single.value).toBe('b')
    expect(c.querySelector('input')!.value).toBe('x')
    expect(c.querySelector('textarea')!.value).toBe('y')
  })

  it('leaves uncontrolled inputs alone when re-rendering', async () => {
    const App = ({ n }: { n: number }) => (
      <>
        <input defaultValue="start" />
        <p>{n}</p>
      </>
    )
    const { c, render } = await mount(<App n={1} />)
    const input = c.querySelector('input')!
    await type(input, 'typed')
    await render(<App n={2} />)
    expect(input.value).toBe('typed')
  })

  it('calls onSubmit and lets it prevent the default', async () => {
    let prevented = false
    const { c } = await mount(
      <form
        onSubmit={(e) => {
          e.preventDefault()
          prevented = e.defaultPrevented
        }}
      >
        <button>go</button>
      </form>,
    )
    await click(c.querySelector('button'))
    expect(prevented).toBe(true)
  })
})
