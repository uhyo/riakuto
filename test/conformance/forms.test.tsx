import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import { act, click, edit, mount, quiet, type } from './util'

const checkedOf = (c: Element) => [...c.querySelectorAll('input')].map((i) => i.checked)

describe('controlled inputs', () => {
  it('reverts an edit when there is no handler at all', async () => {
    const restore = quiet() // React warns about a value without onChange
    const { c } = await mount(
      <>
        <input value="fixed" />
        <textarea value="fixed" />
        <input type="checkbox" checked />
      </>,
    )
    restore()
    const [text, box] = c.querySelectorAll('input')
    await type(text, 'changed')
    await type(c.querySelector('textarea'), 'changed')
    await click(box)
    expect([text.value, c.querySelector('textarea')!.value, box.checked]).toEqual(['fixed', 'fixed', true])
  })

  it('reverts an edit that only an ancestor listens to', async () => {
    const seen: string[] = []
    const restore = quiet()
    const { c } = await mount(
      <div onChange={(e) => seen.push((e.target as HTMLInputElement).value)}>
        <input value="fixed" />
      </div>,
    )
    restore()
    await type(c.querySelector('input'), 'changed')
    expect(seen).toEqual(['changed'])
    expect(c.querySelector('input')!.value).toBe('fixed')
  })

  it('accepts an edit handled by an ancestor', async () => {
    function App() {
      const [v, set] = useState('a')
      return (
        <div onChange={(e) => set((e.target as HTMLInputElement).value)}>
          <input value={v} readOnly={false} />
        </div>
      )
    }
    const restore = quiet()
    const { c } = await mount(<App />)
    restore()
    await type(c.querySelector('input'), 'ab')
    expect(c.querySelector('input')!.value).toBe('ab')
  })

  it('reverts an edit whose handler stopped the event', async () => {
    const { c } = await mount(<input value="fixed" onChange={(e) => e.stopPropagation()} />)
    await type(c.querySelector('input'), 'changed')
    expect(c.querySelector('input')!.value).toBe('fixed')
  })

  it('keeps the caret where it is when the state follows the edit', async () => {
    function App() {
      const [v, set] = useState('abcd')
      return <input value={v} onChange={(e) => set(e.target.value)} />
    }
    const { c } = await mount(<App />)
    const input = c.querySelector('input')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'abXcd')
      input.setSelectionRange(3, 3)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(input.value).toBe('abXcd')
    expect([input.selectionStart, input.selectionEnd]).toEqual([3, 3])
  })

  it('calls onInput and onChange for the same edit', async () => {
    const log: string[] = []
    const { c } = await mount(<input defaultValue="" onInput={() => log.push('input')} onChange={() => log.push('change')} />)
    await type(c.querySelector('input'), 'a')
    expect(log).toEqual(['input', 'change'])
  })

  it('does not rewrite a number input whose text is another spelling of the same number', async () => {
    function App() {
      const [n, set] = useState(1)
      return (
        <>
          <input type="number" value={n} onChange={(e) => set(Number(e.target.value))} />
          <p>{n}</p>
        </>
      )
    }
    const { c } = await mount(<App />)
    const input = c.querySelector('input')!
    await type(input, '1.0')
    expect(input.value).toBe('1.0')
    await type(input, '1.50')
    expect(input.value).toBe('1.50')
    expect(c.querySelector('p')!.textContent).toBe('1.5')
    await type(input, '2e0')
    expect(input.value).toBe('2e0')
    await type(input, '7')
    expect(input.value).toBe('7')
  })

  it('rewrites a number input when the state is a different number', async () => {
    function App() {
      const [n, set] = useState(1)
      return <input type="number" value={n} onChange={(e) => set(Math.min(10, Number(e.target.value)))} />
    }
    const { c } = await mount(<App />)
    const input = c.querySelector('input')!
    await type(input, '25')
    expect(input.value).toBe('10')
  })

  it('applies the value after the attributes that constrain it, whatever the prop order', async () => {
    const { c } = await mount(
      <>
        <input value={150} max={200} type="range" onChange={() => {}} />
        <input type="range" defaultValue={150} max={200} />
        <select value={['a', 'c']} multiple onChange={() => {}}>
          <option value="a">A</option>
          <option value="b">B</option>
          <option value="c">C</option>
        </select>
      </>,
    )
    expect([...c.querySelectorAll('input')].map((i) => i.value)).toEqual(['150', '150'])
    expect([...c.querySelector('select')!.selectedOptions].map((o) => o.value)).toEqual(['a', 'c'])
  })

  it('mirrors a controlled value into the value attribute', async () => {
    const App = ({ v }: { v: string }) => (
      <>
        <input value={v} onChange={() => {}} />
        <textarea value={v} onChange={() => {}} />
      </>
    )
    const { c, render } = await mount(<App v="a" />)
    expect([c.querySelector('input')!.getAttribute('value'), c.querySelector('textarea')!.defaultValue]).toEqual(['a', 'a'])
    await render(<App v="b" />)
    expect([c.querySelector('input')!.getAttribute('value'), c.querySelector('textarea')!.defaultValue]).toEqual(['b', 'b'])
  })
})

describe('radio groups', () => {
  function Group({ locked, name = 'g' }: { locked?: boolean; name?: string }) {
    const [v, set] = useState('a')
    return (
      <form>
        {['a', 'b', 'c'].map((x) => (
          <input key={x} type="radio" name={name} value={x} checked={v === x} onChange={() => locked || set(x)} />
        ))}
        <p>{v}</p>
      </form>
    )
  }

  it('moves the selection of a controlled group', async () => {
    const { c } = await mount(<Group />)
    expect(checkedOf(c)).toEqual([true, false, false])
    await click(c.querySelectorAll('input')[1])
    expect(checkedOf(c)).toEqual([false, true, false])
    expect(c.querySelector('p')!.textContent).toBe('b')
    await click(c.querySelectorAll('input')[2])
    expect(checkedOf(c)).toEqual([false, false, true])
  })

  it('puts the whole group back when the state does not follow', async () => {
    const { c } = await mount(<Group locked />)
    await click(c.querySelectorAll('input')[1])
    expect(checkedOf(c)).toEqual([true, false, false])
    await click(c.querySelectorAll('input')[2])
    expect(checkedOf(c)).toEqual([true, false, false])
  })

  it('keeps groups in different forms apart', async () => {
    const { c } = await mount(
      <>
        <Group locked />
        <Group />
      </>,
    )
    const [first, second] = c.querySelectorAll('form')
    await click(second.querySelectorAll('input')[1])
    expect([checkedOf(first), checkedOf(second)]).toEqual([
      [true, false, false],
      [false, true, false],
    ])
    await click(first.querySelectorAll('input')[2])
    expect([checkedOf(first), checkedOf(second)]).toEqual([
      [true, false, false],
      [false, true, false],
    ])
  })

  it('leaves an uncontrolled group to the browser', async () => {
    const App = ({ n }: { n: number }) => (
      <>
        <input type="radio" name="u" value="a" defaultChecked />
        <input type="radio" name="u" value="b" />
        <p>{n}</p>
      </>
    )
    const { c, render } = await mount(<App n={1} />)
    await click(c.querySelectorAll('input')[1])
    await render(<App n={2} />)
    expect(checkedOf(c)).toEqual([false, true])
  })
})

describe('select', () => {
  const Select = ({ value, options, ...rest }: { value?: any; options: (string | number)[]; multiple?: boolean; defaultValue?: any }) => (
    <select value={value} onChange={() => {}} {...rest}>
      {options.map((o) => (
        <option key={o} value={o}>
          {o}
        </option>
      ))}
    </select>
  )
  const selected = (c: Element) => [...c.querySelector('select')!.selectedOptions].map((o) => o.value)

  it('selects an option that appears after the value was set', async () => {
    const { c, render } = await mount(<Select value="c" options={['a', 'b']} />)
    await render(<Select value="c" options={['a', 'b', 'c']} />)
    expect(selected(c)).toEqual(['c'])
    await render(<Select value="c" options={['c', 'b', 'a']} />)
    expect(selected(c)).toEqual(['c'])
    await render(<Select value="c" options={['a', 'b']} />)
    await render(<Select value="c" options={['c', 'd']} />)
    expect(selected(c)).toEqual(['c'])
  })

  it('falls back to the first option when nothing matches', async () => {
    const { c, render } = await mount(<Select value="zzz" options={['a', 'b']} />)
    expect(selected(c)).toEqual(['a'])
    await render(<Select value="b" options={['a', 'b']} />)
    await render(<Select value="zzz" options={['a', 'b']} />)
    expect(selected(c)).toEqual(['a'])
  })

  it('compares values as strings', async () => {
    const { c, render } = await mount(<Select value={2} options={[1, 2, 3]} />)
    expect(selected(c)).toEqual(['2'])
    await render(<Select multiple value={[1, 3]} options={[1, 2, 3]} />)
    expect(selected(c)).toEqual(['1', '3'])
  })

  it('puts a controlled select back when the state does not follow', async () => {
    const { c } = await mount(<Select value="a" options={['a', 'b']} />)
    await edit(c.querySelector('select'), 'b', 'change')
    expect(selected(c)).toEqual(['a'])
  })

  it('puts a controlled multiple select back', async () => {
    const { c } = await mount(<Select multiple value={['a', 'c']} options={['a', 'b', 'c']} />)
    await act(async () => {
      const select = c.querySelector('select')!
      select.options[1].selected = true
      select.options[0].selected = false
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(selected(c)).toEqual(['a', 'c'])
  })

  it('applies defaultValue once and then leaves the selection to the user', async () => {
    const { c, render } = await mount(<Select defaultValue="b" options={['a', 'b', 'c']} />)
    expect(selected(c)).toEqual(['b'])
    await edit(c.querySelector('select'), 'c', 'change')
    await render(<Select defaultValue="b" options={['a', 'b', 'c']} />)
    expect(selected(c)).toEqual(['c'])
  })

  it('uses the text of an option that has no value', async () => {
    const { c } = await mount(
      <select value="two" onChange={() => {}}>
        <option>one</option>
        <option>two</option>
      </select>,
    )
    expect(selected(c)).toEqual(['two'])
  })

  it('reaches options inside optgroup', async () => {
    const { c } = await mount(
      <select value="b" onChange={() => {}}>
        <optgroup label="g">
          <option value="a">A</option>
          <option value="b">B</option>
        </optgroup>
      </select>,
    )
    expect(selected(c)).toEqual(['b'])
  })
})

describe('defaultValue and form reset', () => {
  it('updates the default without touching what is shown', async () => {
    const App = ({ d, on }: { d: string; on: boolean }) => (
      <>
        <input defaultValue={d} />
        <textarea defaultValue={d} />
        <input type="checkbox" defaultChecked={on} />
      </>
    )
    const { c, render } = await mount(<App d="a" on />)
    const [text, box] = c.querySelectorAll('input')
    const area = c.querySelector('textarea')!
    await render(<App d="b" on={false} />)
    expect([text.value, text.defaultValue, area.value, area.defaultValue, box.checked, box.defaultChecked]).toEqual(['a', 'b', 'a', 'b', true, false])
    await type(text, 'typed')
    await render(<App d="c" on />)
    expect([text.value, text.getAttribute('value')]).toEqual(['typed', 'c'])
  })

  it('resets uncontrolled fields to their current defaults', async () => {
    const App = ({ d }: { d: string }) => (
      <form>
        <input defaultValue={d} />
        <textarea defaultValue={d} />
        <input type="checkbox" defaultChecked />
        <select defaultValue="b">
          <option value="a">A</option>
          <option value="b">B</option>
        </select>
      </form>
    )
    const { c, render } = await mount(<App d="a" />)
    const [text, box] = c.querySelectorAll('input')
    const area = c.querySelector('textarea')!
    const select = c.querySelector('select')!
    await type(text, 'typed')
    await type(area, 'typed')
    await click(box)
    await edit(select, 'a', 'change')
    await render(<App d="b" />)
    await act(async () => c.querySelector('form')!.reset())
    expect([text.value, area.value, box.checked, select.value]).toEqual(['b', 'b', true, 'b'])
  })

  it('keeps controlled fields through a reset', async () => {
    function App() {
      const [v, set] = useState('a')
      const [on, setOn] = useState(true)
      return (
        <form>
          <input value={v} onChange={(e) => set(e.target.value)} />
          <textarea value={v} onChange={(e) => set(e.target.value)} />
          <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} />
        </form>
      )
    }
    const { c } = await mount(<App />)
    const [text, box] = c.querySelectorAll('input')
    await type(text, 'ab')
    await act(async () => c.querySelector('form')!.reset())
    expect([text.value, c.querySelector('textarea')!.value, box.checked]).toEqual(['ab', 'ab', true])
  })
})

// Tests change a control by setting its value and dispatching `change`, without `input`.
describe('a native change event without an input event', () => {
  const change = (el: Element | null, value: string) => edit(el, value, 'change')

  it('calls onChange of a controlled input', async () => {
    const log: string[] = []
    function App() {
      const [value, setValue] = useState('')
      return (
        <input
          value={value}
          onChange={(e) => {
            log.push(e.target.value)
            setValue(e.target.value.toUpperCase())
          }}
        />
      )
    }
    const { c } = await mount(<App />)
    const input = c.querySelector('input')!
    await change(input, 'abc')
    expect(input.value).toBe('ABC')
    await change(input, 'abcd')
    expect(input.value).toBe('ABCD')
    expect(log).toEqual(['abc', 'abcd'])
  })

  it('calls onChange of an uncontrolled input and of a textarea, also on an ancestor', async () => {
    const log: string[] = []
    const { c } = await mount(
      <div onChange={(e) => log.push('div ' + (e.target as HTMLInputElement).value)}>
        <input defaultValue="a" onChange={(e) => log.push('input ' + e.target.value)} />
        <textarea defaultValue="b" onChange={(e) => log.push('textarea ' + e.target.value)} />
      </div>,
    )
    await change(c.querySelector('input'), 'x')
    await change(c.querySelector('textarea'), 'y')
    expect(log).toEqual(['input x', 'div x', 'textarea y', 'div y'])
  })

  it('does not call onChange again for an edit that input has reported', async () => {
    const log: string[] = []
    function App() {
      const [value, setValue] = useState('')
      return (
        <input
          value={value}
          onChange={(e) => {
            log.push(e.target.value)
            setValue(e.target.value.toUpperCase())
          }}
        />
      )
    }
    const { c } = await mount(<App />)
    const input = c.querySelector('input')!
    await type(input, 'abc')
    // What a browser does when the control loses focus after an edit.
    await act(async () => void input.dispatchEvent(new Event('change', { bubbles: true })))
    expect(log).toEqual(['abc'])
    await change(input, 'abcd')
    expect(log).toEqual(['abc', 'abcd'])
  })

  it('calls onChange of a file input', async () => {
    let calls = 0
    const { c } = await mount(<input type="file" onChange={() => calls++} />)
    await act(async () => void c.querySelector('input')!.dispatchEvent(new Event('change', { bubbles: true })))
    expect(calls).toBe(1)
  })
})

// Libraries with a custom checkbox (Radix UI) keep a hidden input in step with it: they set
// `checked` through the prototype's setter and dispatch a plain `click` event, which does not
// toggle the input. React calls onChange for a click that finds the checked state changed.
describe('a click event that reports a checked state set from outside', () => {
  const set = (el: Element | null, checked: boolean, bubbles = true) =>
    act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'checked')!.set!.call(el, checked)
      el!.dispatchEvent(new Event('click', { bubbles }))
    })

  it('calls onChange of a checkbox, also on an ancestor, and only when the state changed', async () => {
    const log: string[] = []
    const { c } = await mount(
      <form onChange={(e) => log.push('form ' + (e.target as EventTarget as HTMLInputElement).checked)}>
        <input type="checkbox" defaultChecked onChange={(e) => log.push('input ' + e.target.checked)} />
      </form>,
    )
    const box = c.querySelector('input')!
    await set(box, true)
    expect(log).toEqual([])
    await set(box, false)
    expect(log).toEqual(['input false', 'form false'])
    await set(box, false)
    expect(log.length).toBe(2)
    // A real click still reports its change once, and is what a later click is compared with.
    await click(box)
    expect(log).toEqual(['input false', 'form false', 'input true', 'form true'])
    await set(box, true)
    expect(log.length).toBe(4)
    await set(box, false)
    expect(log.length).toBe(6)
  })

  it('does not call onChange for a click that does not bubble', async () => {
    const log: boolean[] = []
    const { c } = await mount(<input type="checkbox" onChange={(e) => log.push(e.target.checked)} />)
    await set(c.querySelector('input'), true, false)
    expect(log).toEqual([])
  })

  it('calls onChange of a controlled checkbox, which is then put back', async () => {
    const log: boolean[] = []
    function App() {
      const [on, setOn] = useState(false)
      return (
        <>
          <input type="checkbox" checked={on} onChange={(e) => log.push(e.target.checked)} />
          <button onClick={() => setOn(!on)} />
        </>
      )
    }
    const { c } = await mount(<App />)
    const box = c.querySelector('input')!
    await set(box, true)
    expect(log).toEqual([true])
    expect(box.checked).toBe(false)
    await click(c.querySelector('button'))
    expect(box.checked).toBe(true)
    await set(box, true)
    expect(log).toEqual([true])
    await set(box, false)
    expect(log).toEqual([true, false])
  })

  it('calls onChange of each radio button of a group whose state changed', async () => {
    const log: string[] = []
    const { c } = await mount(
      <div onChange={(e) => log.push((e.target as HTMLInputElement).value + ' ' + (e.target as HTMLInputElement).checked)}>
        <input type="radio" name="r" value="a" defaultChecked />
        <input type="radio" name="r" value="b" />
        <input type="radio" name="r" value="c" />
      </div>,
    )
    const [a, b, d] = c.querySelectorAll('input')
    // What Radix does when its radio group goes from a to b: the two inputs change one by one.
    await set(a, false)
    await set(b, true)
    expect(log).toEqual(['a false', 'b true'])
    // Checking c unchecks b; the report of c covers the other radio buttons of the group.
    await set(d, true)
    await set(b, false)
    expect(log).toEqual(['a false', 'b true', 'c true'])
    // So does the report of a real click.
    await click(a)
    expect(log).toEqual(['a false', 'b true', 'c true', 'a true'])
    await set(d, false)
    await set(a, true)
    expect(log.length).toBe(4)
    await set(b, true)
    await set(a, false)
    expect(log).toEqual(['a false', 'b true', 'c true', 'a true', 'b true'])
  })
})
