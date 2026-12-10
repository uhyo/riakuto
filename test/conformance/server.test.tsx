// @vitest-environment node
// renderToString, without a DOM. Every expected string is what React writes, byte for byte.
import {
  Component,
  Suspense,
  createContext,
  createElement,
  forwardRef,
  lazy,
  memo,
  use,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { renderToString } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

const never = new Promise<never>(() => {})
const Suspend = (): ReactNode => use(never)
const Boom = (): ReactNode => {
  throw new Error('boom')
}
const Pass = ({ children }: { children?: ReactNode }) => children
/** In development, React describes on the template why the content is missing. */
const plain = (html: string) => html.replace(/<template[^>]*>/g, '<template>')

it('runs without a DOM', () => {
  expect(typeof document).toBe('undefined')
  expect(renderToString(<p>hi</p>)).toBe('<p>hi</p>')
})

describe('text', () => {
  it('keeps adjacent texts apart', () => {
    expect(renderToString(<div>a{'b'}</div>)).toBe('<div>a<!-- -->b</div>')
    expect(renderToString(<div>a{1}{2n}</div>)).toBe('<div>a<!-- -->1<!-- -->2</div>')
    expect(renderToString(<>{'a'}{'b'}</>)).toBe('a<!-- -->b')
    expect(renderToString('a')).toBe('a')
  })

  it('sees through components, arrays and iterables', () => {
    expect(renderToString(<div>a<Pass>b</Pass>c</div>)).toBe('<div>a<!-- -->b<!-- -->c</div>')
    expect(renderToString(<div>{new Set(['a', 'b'])}{[['c']]}</div>)).toBe('<div>a<!-- -->b<!-- -->c</div>')
  })

  it('needs nothing next to an element, and ignores what renders nothing', () => {
    expect(renderToString(<div>a<b />c{'d'}</div>)).toBe('<div>a<b></b>c<!-- -->d</div>')
    expect(renderToString(<div>a{''}{null}{false}{true}{undefined}b{0}</div>)).toBe('<div>a<!-- -->b<!-- -->0</div>')
  })

  it('escapes text and attribute values', () => {
    expect(renderToString(<div title={`<&>"'`}>{`<&>"'`}</div>)).toBe('<div title="&lt;&amp;&gt;&quot;&#x27;">&lt;&amp;&gt;&quot;&#x27;</div>')
    expect(renderToString(<div title={'a\nb'}> a  b </div>)).toBe('<div title="a\nb"> a  b </div>')
  })

  it('doubles a leading newline where the parser would drop it', () => {
    expect(renderToString(<div><pre>{'\nx'}</pre><textarea defaultValue={'\nx'} /><pre>y</pre></div>)).toBe(
      '<div><pre>\n\nx</pre><textarea>\n\nx</textarea><pre>y</pre></div>',
    )
  })

  it('keeps a script or a style from being closed by its text', () => {
    expect(renderToString(<script>{'a</script><b>'}</script>)).toBe('<script>a</\\u0073cript><b></script>')
    expect(renderToString(<div><style>{'a > b { c: "</style>" }'}</style></div>)).toBe('<div><style>a > b { c: "</\\73 tyle>" }</style></div>')
  })

  it('rejects what cannot be a child', () => {
    expect(() => renderToString(<div>{{} as any}</div>)).toThrow(/not valid as a/)
    expect(() => renderToString(<div>{createPortal('x', {} as any)}</div>)).toThrow()
  })
})

describe('elements', () => {
  it('writes void elements without an end tag', () => {
    expect(renderToString(<div><br /><input /><hr /><wbr /></div>)).toBe('<div><br/><input/><hr/><wbr/></div>')
    expect(() => renderToString(<br>{'x'}</br>)).toThrow()
  })

  it('checks the tag name', () => {
    expect(() => renderToString(<Pass>{{ ...(<p />), type: 'p onload=x' } as any}</Pass>)).toThrow(/Invalid tag/)
  })

  it('writes dangerouslySetInnerHTML as it is', () => {
    expect(renderToString(<div dangerouslySetInnerHTML={{ __html: '<b>x</b>' }} />)).toBe('<div><b>x</b></div>')
    expect(renderToString(<div dangerouslySetInnerHTML={{ __html: '' }} />)).toBe('<div></div>')
  })

  it('renames the attributes that are spelled differently in HTML', () => {
    expect(
      renderToString(
        <>
          <label className="c" htmlFor="f" tabIndex={0} id="i" aria-label="l" data-x={1} />
          <form acceptCharset="u" />
          <td colSpan={2} rowSpan={3} />
        </>,
      ),
    ).toBe('<label class="c" for="f" tabindex="0" id="i" aria-label="l" data-x="1"></label><form accept-charset="u"></form><td colSpan="2" rowSpan="3"></td>')
  })

  it('writes boolean attributes by presence', () => {
    expect(
      renderToString(
        <>
          <input disabled readOnly required autoFocus multiple />
          <input disabled={false} hidden={false} required={0 as any} />
          <details open />
          <video controls loop muted playsInline autoPlay />
          <a download href="" />
          <a download="f" />
        </>,
      ),
    ).toBe(
      '<input disabled="" readOnly="" required="" autofocus="" multiple=""/><input/><details open=""></details>' +
        '<video controls="" loop="" muted="" playsInline="" autoPlay=""></video><a download="" href=""></a><a download="f"></a>',
    )
  })

  it('writes true and false where the attribute is a keyword', () => {
    expect(renderToString(<div contentEditable draggable={false} spellCheck={false} aria-hidden aria-busy={false} data-a data-b={false} />)).toBe(
      '<div contentEditable="true" draggable="false" spellCheck="false" aria-hidden="true" aria-busy="false" data-a="true" data-b="false"></div>',
    )
  })

  it('leaves out what has no value, and what is not an attribute', () => {
    const props: any = { title: undefined, lang: null, id: () => 1, dir: Symbol('s'), onClick() {}, ref() {}, suppressHydrationWarning: true, n: 0, s: '', big: 5n }
    expect(renderToString(<div {...props} />)).toBe('<div n="0" s="" big="5"></div>')
    expect(renderToString(<div {...({ 'a b': 1, 'a"b': 2, 'x>': 3, 'foo:bar': 4, fooBar: 5 } as object)} />)).toBe('<div foo:bar="4" fooBar="5"></div>')
  })

  it('writes a style object as CSS', () => {
    const style: any = {
      color: 'red',
      fontSize: 12,
      lineHeight: 1.5,
      zIndex: 2,
      opacity: 0,
      marginTop: 0,
      WebkitTransform: 'x',
      msTransition: 'y',
      '--my-var': 3,
      padding: null,
      margin: undefined,
      top: '',
      left: false,
      right: ' 4 ',
      content: '"<a>"',
      flexGrow: 2,
    }
    expect(renderToString(<div style={style} />)).toBe(
      '<div style="color:red;font-size:12px;line-height:1.5;z-index:2;opacity:0;margin-top:0;-webkit-transform:x;-ms-transition:y;--my-var:3;right:4;content:&quot;&lt;a&gt;&quot;;flex-grow:2"></div>',
    )
    expect(renderToString(<p style={{}} />)).toBe('<p></p>')
  })

  it('writes numbers as they are for unitless style properties', () => {
    const style: any = { aspectRatio: 2, tabSize: 4, scale: 2, strokeWidth: 3, strokeDasharray: 5, strokeDashoffset: 6, strokeMiterlimit: 7, borderImageSlice: 8, borderImageWidth: 9, borderImageOutset: 10, boxFlex: 1, boxFlexGroup: 2, boxOrdinalGroup: 3, columns: 2, flexOrder: 1, gridRowSpan: 2, gridColumnStart: 3, gridArea: 4, WebkitLineClamp: 2, MozBoxFlex: 1, msFlexPositive: 1 }
    expect(renderToString(<div style={style} />)).toBe(
      '<div style="aspect-ratio:2;tab-size:4;scale:2;stroke-width:3;stroke-dasharray:5;stroke-dashoffset:6;stroke-miterlimit:7;border-image-slice:8;border-image-width:9;border-image-outset:10;box-flex:1;box-flex-group:2;box-ordinal-group:3;columns:2;flex-order:1;grid-row-span:2;grid-column-start:3;grid-area:4;-webkit-line-clamp:2;-moz-box-flex:1;-ms-flex-positive:1"></div>',
    )
    // Grid tracks and gaps are lengths, although their names look like the unitless grid lines.
    const lengths: any = { gridAutoRows: 10, gridTemplateColumns: 20, gridRowGap: 5, gridGap: 4, columnGap: 6, flexBasis: 7, columnWidth: 8, outlineOffset: 9, strokeLinecap: 1 }
    expect(renderToString(<div style={lengths} />)).toBe(
      '<div style="grid-auto-rows:10px;grid-template-columns:20px;grid-row-gap:5px;grid-gap:4px;column-gap:6px;flex-basis:7px;column-width:8px;outline-offset:9px;stroke-linecap:1px"></div>',
    )
  })

  it('writes SVG attributes under their SVG names', () => {
    expect(
      renderToString(
        <svg viewBox="0 0 1 1" strokeWidth={2} className="c" xmlnsXlink="x" xmlLang="en" preserveAspectRatio="none" focusable={false}>
          <path d="M0" fillOpacity={0.5} clipPath="url(#c)" clipPathUnits="u" />
          <text textAnchor="middle" x={1} x1={2} xHeight={1} xChannelSelector="R" />
          <use xlinkHref="#a" />
          <foreignObject>
            <div className="d" />
          </foreignObject>
        </svg>,
      ),
    ).toBe(
      '<svg viewBox="0 0 1 1" stroke-width="2" class="c" xmlns:xlink="x" xml:lang="en" preserveAspectRatio="none" focusable="false">' +
        '<path d="M0" fill-opacity="0.5" clip-path="url(#c)" clipPathUnits="u"></path>' +
        '<text text-anchor="middle" x="1" x1="2" x-height="1" xChannelSelector="R"></text>' +
        '<use xlink:href="#a"></use><foreignObject><div class="d"></div></foreignObject></svg>',
    )
  })

  it('writes the props of a custom element as attributes, except objects and functions', () => {
    const props: any = { className: 'c', fooBar: 'x', obj: {}, flag: true, off: false, fn() {}, htmlFor: 'a' }
    expect(renderToString(createElement('my-el', props, 'k'))).toBe('<my-el class="c" fooBar="x" flag="" htmlFor="a">k</my-el>')
  })
})

describe('form controls', () => {
  it('writes the value and the checked state of an input, controlled or not', () => {
    expect(
      renderToString(
        <>
          <input type="checkbox" defaultChecked defaultValue="d" />
          <input readOnly value="v" defaultValue="d" checked={false} defaultChecked />
          <input value={0} readOnly />
          <input value="" readOnly />
          <input type="radio" checked readOnly />
        </>,
      ),
    ).toBe('<input type="checkbox" checked="" value="d"/><input readOnly="" value="v"/><input readOnly="" value="0"/><input readOnly="" value=""/><input type="radio" readOnly="" checked=""/>')
  })

  it('writes an action that is a function as one that the browser does not submit', () => {
    const fn = async () => {}
    // React says that what tells how to send the form is left out.
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const html = renderToString(
      <div>
        <form className="c" action={fn} method="post" encType="multipart/form-data" target="t" id="i">
          <button formAction={fn} name="n" formMethod="post" value="v" />
          <input type="submit" formAction={fn} formTarget="t" formEncType="text/plain" />
          <button name="m" formMethod="post" />
        </form>
        <form action="/go" method="post">
          <button name="n" formAction="/other" />
        </form>
      </div>,
    )
    spy.mockRestore()
    const refused = 'javascript:throw new Error(&#x27;React form unexpectedly submitted.&#x27;)'
    // React adds a script that keeps a submit from before hydration for the client.
    expect(html.replace(/<script>.*<\/script>$/, '')).toBe(
      `<div><form class="c" id="i" action="${refused}"><button value="v" formAction="${refused}"></button>` +
        `<input type="submit" formAction="${refused}"/><button name="m" formMethod="post"></button></form>` +
        '<form action="/go" method="post"><button name="n" formAction="/other"></button></form></div>',
    )
  })

  it('writes the value of a textarea as its content', () => {
    expect(
      renderToString(
        <>
          <textarea readOnly rows={2} value="a<b" />
          <textarea defaultValue="d" />
          <textarea readOnly value={1} defaultValue="x" />
          <textarea />
        </>,
      ),
    ).toBe('<textarea readOnly="" rows="2">a&lt;b</textarea><textarea>d</textarea><textarea readOnly="">1</textarea><textarea></textarea>')
  })

  it('selects the options that match the value of their select', () => {
    const Opt = () => <option>c</option>
    expect(
      renderToString(
        <>
          <select value="b" onChange={() => {}}>
            <option value="a">A</option>
            <option value="b">B</option>
            <optgroup label="g">
              <option>b</option>
            </optgroup>
          </select>
          <select multiple defaultValue={['a', 'c']}>
            <option value="a">A</option>
            <option value="b" selected>
              B
            </option>
            <Opt />
            <option>
              {'c'}
              {1}
            </option>
          </select>
          <select value={2} onChange={() => {}}>
            <option value="2">x</option>
          </select>
        </>,
      ),
    ).toBe(
      '<select><option value="a">A</option><option value="b" selected="">B</option><optgroup label="g"><option selected="">b</option></optgroup></select>' +
        '<select multiple=""><option value="a" selected="">A</option><option value="b">B</option><option selected="">c</option><option>c<!-- -->1</option></select>' +
        '<select><option value="2" selected="">x</option></select>',
    )
  })

  it('leaves `selected` to the options of a select without a value', () => {
    expect(
      renderToString(
        <select>
          <option selected value={1}>
            x
          </option>
          <option selected={false}>y</option>
        </select>,
      ),
    ).toBe('<select><option value="1" selected="">x</option><option>y</option></select>')
  })
})

describe('components', () => {
  it('renders function components with their hooks, and runs no effect', () => {
    const log: string[] = []
    function App({ start }: { start: number }) {
      const [n] = useState(() => start + 1)
      const [m] = useReducer((s: number) => s + 1, 10)
      const ref = useRef('r')
      const double = useMemo(() => n * 2, [n])
      useEffect(() => void log.push('effect'))
      useLayoutEffect(() => void log.push('layout'))
      return (
        <p ref={() => void log.push('ref')}>
          {n} {m} {ref.current} {double}
        </p>
      )
    }
    expect(renderToString(<App start={1} />)).toBe('<p>2<!-- --> <!-- -->10<!-- --> <!-- -->r<!-- --> <!-- -->4</p>')
    expect(log).toEqual([])
  })

  it('applies a state update made during render', () => {
    function App() {
      const [n, setN] = useState(0)
      if (n < 3) setN(n + 1)
      return <b>{n}</b>
    }
    expect(renderToString(<App />)).toBe('<b>3</b>')
  })

  it('reads context from the nearest provider, and the default without one', () => {
    const Ctx = createContext('default')
    const Read = () => useContext(Ctx)
    expect(
      renderToString(
        <div>
          <Read />
          <Ctx value="outer">
            <Read />
            <Ctx value="inner">
              <Pass>
                <Read />
              </Pass>
              <Ctx.Consumer>{(v) => <i>{v}</i>}</Ctx.Consumer>
            </Ctx>
            <Read />
          </Ctx>
        </div>,
      ),
    ).toBe('<div>default<!-- -->outer<!-- -->inner<i>inner</i>outer</div>')
  })

  it('renders memo, forwardRef and class components', () => {
    const M = memo(({ v }: { v: string }) => <i>{v}</i>)
    const F = forwardRef<HTMLElement, { v: string }>(({ v }, _ref) => <b>{v}</b>)
    const Ctx = createContext('c')
    class C extends Component<{ v: string }, { n: number }> {
      static contextType = Ctx
      state = { n: 1 }
      static getDerivedStateFromProps(_p: unknown, s: { n: number }) {
        return s.n < 2 ? { n: 2 } : null
      }
      componentDidMount() {
        throw new Error('not on the server')
      }
      render() {
        return <u>{this.props.v + this.state.n + this.context}</u>
      }
    }
    expect(renderToString(<div><M v="m" /><F v="f" /><C v="v" /></div>)).toBe('<div><i>m</i><b>f</b><u>v2c</u></div>')
  })

  it('calls componentWillMount, whose state change is rendered', () => {
    class C extends Component<{}, { n: number }> {
      state = { n: 1 }
      UNSAFE_componentWillMount() {
        this.setState({ n: 5 })
      }
      render() {
        return <u>{this.state.n}</u>
      }
    }
    expect(renderToString(<C />)).toBe('<u>5</u>')
  })

  it('reads a promise that has settled', async () => {
    const data = Promise.resolve('data')
    const Read = () => <b>{use(data)}</b>
    const app = <Suspense fallback="wait"><Read /></Suspense>
    expect(plain(renderToString(app))).toBe('<!--$!--><template></template>wait<!--/$-->')
    await data
    expect(renderToString(app)).toBe('<!--$--><b>data</b><!--/$-->')
  })

  it('renders a lazy component once it has loaded', async () => {
    const module = Promise.resolve({ default: () => <b>lazy</b> })
    const L = lazy(() => module)
    const app = <Suspense fallback="wait"><L /></Suspense>
    expect(plain(renderToString(app))).toBe('<!--$!--><template></template>wait<!--/$-->')
    await module
    await null
    expect(renderToString(app)).toBe('<!--$--><b>lazy</b><!--/$-->')
  })
})

describe('Suspense', () => {
  it('marks a boundary that rendered its content', () => {
    expect(renderToString(<div>a<Suspense fallback="f">b{'c'}</Suspense>d</div>)).toBe('<div>a<!--$-->b<!-- -->c<!--/$-->d</div>')
    expect(renderToString(<div><Suspense fallback="f"><p /></Suspense></div>)).toBe('<div><!--$--><p></p><!--/$--></div>')
    expect(renderToString(<div><Suspense fallback="f" /></div>)).toBe('<div><!--$--><!--/$--></div>')
  })

  it('renders the fallback of a boundary whose content suspends, for the client to render the content', () => {
    expect(plain(renderToString(<div>a<Suspense fallback="f"><Suspend /></Suspense>d</div>))).toBe('<div>a<!--$!--><template></template>f<!--/$-->d</div>')
    expect(plain(renderToString(<div><Suspense fallback={<i>f</i>}><p>x<Suspend /></p></Suspense></div>))).toBe(
      '<div><!--$!--><template></template><i>f</i><!--/$--></div>',
    )
  })

  it('does the same when the content throws', () => {
    expect(plain(renderToString(<div><Suspense fallback="f"><Boom /></Suspense></div>))).toBe('<div><!--$!--><template></template>f<!--/$--></div>')
  })

  it('leaves a fallback that suspends to the boundary above', () => {
    expect(plain(renderToString(<Suspense fallback="out"><Suspense fallback={<Suspend />}><Suspend /></Suspense></Suspense>))).toBe(
      '<!--$!--><template></template>out<!--/$-->',
    )
  })

  it('only gives up the boundary that failed', () => {
    expect(
      plain(
        renderToString(
          <Suspense fallback="out">
            <b>ok</b>
            <Suspense fallback="in">
              <Suspend />
            </Suspense>
          </Suspense>,
        ),
      ),
    ).toBe('<!--$--><b>ok</b><!--$!--><template></template>in<!--/$--><!--/$-->')
  })

  it('throws when nothing is there to show a fallback', () => {
    expect(() => renderToString(<div><Suspend /></div>)).toThrow(/suspended/)
  })
})

describe('errors', () => {
  it('throws the error of a component to the caller', () => {
    expect(() => renderToString(<div><Boom /></div>)).toThrow('boom')
  })

  it('does not let an error boundary catch it', () => {
    class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
      state = { failed: false }
      static getDerivedStateFromError() {
        return { failed: true }
      }
      render() {
        return this.state.failed ? 'failed' : this.props.children
      }
    }
    expect(renderToString(<Boundary><b>ok</b></Boundary>)).toBe('<b>ok</b>')
    expect(() => renderToString(<Boundary><Boom /></Boundary>)).toThrow('boom')
  })

  it('can render again after an error', () => {
    const App = () => <b>{useState('ok')[0]}</b>
    expect(() => renderToString(<Boom />)).toThrow('boom')
    expect(renderToString(<App />)).toBe('<b>ok</b>')
  })
})
