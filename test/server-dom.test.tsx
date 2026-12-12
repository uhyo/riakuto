// renderToString next to the client renderer: a browser that parses the server's markup has to
// end up with the DOM that the client would have built.
import { describe, expect, it } from 'vitest'
import { Suspense, createElement, createRoot, flushSync, useState } from 'riakuto'
import { renderToString } from 'riakuto/server'
import { click, mount } from './util'

/** What matters about a DOM tree, whichever way it was built: comments and how text is split do not. */
function describeNode(n: Node): unknown {
  if (n.nodeType === 3) return n.nodeValue
  const el = n as HTMLElement & { value?: unknown; checked?: boolean; selected?: boolean }
  // The client selects options and mutes media through the property, without an attribute. (A
  // browser takes the initial state of both from the attribute; jsdom does so for options only.)
  // As in React, it does not write autofocus either: it focuses the element when it mounts it.
  const attrs = [...el.attributes].filter((a) => !/^(style|selected|muted|autofocus)$/.test(a.name)).map((a) => `${a.name}=${a.value}`).sort()
  const kids: unknown[] = []
  for (const c of el.tagName === 'TEMPLATE' ? [] : el.childNodes) {
    if (c.nodeType === 8) continue
    const d = describeNode(c)
    if (typeof d === 'string' && typeof kids.at(-1) === 'string') kids.push(kids.pop() + d)
    else kids.push(d)
  }
  return {
    tag: el.tagName,
    ns: el.namespaceURI,
    attrs,
    style: el.style?.cssText,
    state: /^(INPUT|TEXTAREA|SELECT|OPTION)$/.test(el.tagName) ? [el.value, el.checked, el.selected] : null,
    kids,
  }
}

/** A tag or a prop that the types do not have. */
const h = (type: string, props: object, ...children: unknown[]) => createElement(type as any, props as any, ...(children as any[]))

async function both(element: any) {
  const { c } = await mount(element)
  const server = document.createElement('div')
  server.innerHTML = renderToString(element)
  expect(describeNode(server)).toEqual(describeNode(c))
}

describe('server markup, parsed, is the DOM of a client render', () => {
  it('text and elements', () =>
    both(
      <main id="m" className="a b" title={`<&>"'`}>
        a{'b'}
        {1}
        <br />
        <span lang="en">{`<&>"'`}</span>
        <pre>{'\nkept'}</pre>
        <p dangerouslySetInnerHTML={{ __html: '<b>raw</b> text' }} />
      </main>,
    ))

  it('attributes', () =>
    both(
      <div>
        <a href="/x" target="_blank" rel="noreferrer" download tabIndex={-1} hidden />
        <label htmlFor="i" aria-hidden aria-busy={false} data-on data-off={false} draggable spellCheck={false} />
        <button type="button" disabled autoFocus formNoValidate />
        <button disabled={false} hidden={false} />
        <img alt="" width={1} height="2" crossOrigin="anonymous" />
        <table>
          <tbody>
            <tr>
              <td colSpan={2} rowSpan={3} />
            </tr>
          </tbody>
        </table>
        <ol start={2} reversed />
        <video controls loop muted playsInline />
        <form acceptCharset="utf-8" noValidate action="/go" method="post" encType="multipart/form-data" />
        <meta httpEquiv="x" content="c" itemProp="p" />
        {h('div', { unknown: 'u', camelCase: 1, yes: true, no: false })}
        {h('my-element', { className: 'c', someAttr: 'v', flag: true })}
      </div>,
    ))

  it('styles', () =>
    both(
      <div>
        <p style={{ color: 'red', fontSize: 12, lineHeight: 1.5, zIndex: 2, opacity: 0.5, marginTop: '1em', WebkitLineClamp: 2, '--gap': '3px', flexGrow: 1, padding: null as any }} />
        {h('p', { style: 'color: blue; margin: 1px' })}
        <p style={{}} />
      </div>,
    ))

  it('form controls', () =>
    both(
      <form>
        <input defaultValue="d" name="a" />
        <input value="v" readOnly />
        <input value={0} readOnly type="number" />
        <input type="checkbox" defaultChecked />
        <input type="checkbox" checked readOnly />
        <input type="checkbox" checked={false} readOnly />
        <input type="radio" name="r" value="1" />
        <input type="radio" name="r" value="2" defaultChecked />
        <textarea defaultValue={'\nline'} />
        <textarea value="controlled" readOnly />
        <select defaultValue="b">
          <option value="a">A</option>
          <option value="b">B</option>
        </select>
        <select value="B" onChange={() => {}}>
          <option>A</option>
          <option>B</option>
        </select>
        <select multiple defaultValue={['a', 'c']}>
          <option value="a">A</option>
          <option value="b">B</option>
          <optgroup label="g">
            <option value="c">C</option>
          </optgroup>
        </select>
        <select>
          <option>A</option>
          <option selected>B</option>
        </select>
        <progress value={0.5} max={1} />
        <button value="b" name="n" />
      </form>,
    ))

  it('SVG and MathML', () =>
    both(
      <div>
        <svg viewBox="0 0 10 10" className="icon" strokeWidth={2} preserveAspectRatio="none" focusable={false}>
          <g clipPath="url(#c)" fillOpacity={0.5}>
            <path d="M0 0" strokeLinecap="round" />
            <linearGradient gradientUnits="userSpaceOnUse" />
          </g>
          <foreignObject>
            <div className="html" tabIndex={0} />
          </foreignObject>
        </svg>
        {h('math', { display: 'block' }, h('mi', {}, 'x'))}
      </div>,
    ))

  it('components and Suspense', () => {
    const Name = ({ children }: { children: string }) => <b>{useState(children)[0]}</b>
    return both(
      <section>
        hi <Name>you</Name>!
        <Suspense fallback="wait">
          one{'two'}
          <Name>three</Name>
        </Suspense>
        end
      </section>,
    )
  })
})

it('can be called while the client is rendering, between the hooks of a component', async () => {
  const Label = ({ n }: { n: number }) => <i>{useState('n')[0]}{n}</i>
  function App() {
    const [n, setN] = useState(1)
    const html = renderToString(<Label n={n} />)
    const [m] = useState(10)
    return <button title={html} onClick={() => setN(n + 1)}>{n + m}</button>
  }
  const { c } = await mount(<App />)
  const button = c.querySelector('button')!
  expect([button.title, button.textContent]).toEqual(['<i>n<!-- -->1</i>', '11'])
  await click(button)
  expect([button.title, button.textContent]).toEqual(['<i>n<!-- -->2</i>', '12'])
})

it('writes markup that a client render replaces', () => {
  const c = document.createElement('div')
  c.innerHTML = renderToString(<p>server</p>)
  flushSync(() => createRoot(c).render(<p>client</p>))
  expect(c.innerHTML).toBe('<p>client</p>')
})
