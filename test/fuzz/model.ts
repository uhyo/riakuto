// What the differential fuzzer renders: a random tree of elements, given once per step. Every place
// that may change between steps holds one value per step, so the shape of the tree stays fixed and
// what changes is props, the order and presence of keyed items, conditions and component types.
// That keeps the reconciliation paths exercised (moves, inserts, removals, remounts) instead of
// rendering unrelated trees one after another.
import fc from 'fast-check'
import type { Lib } from './libs'

import { includeKnown, programIsKnown, stepsWithoutKnown, withoutKnown } from './known'

type PropValue = string | number | boolean | null | Record<string, unknown> | string[]
export type Props = Record<string, PropValue>

export type Spec =
  | { t: 'text'; v: (string | number)[] }
  | { t: 'hole'; v: (null | boolean | undefined)[] }
  | { t: 'host'; tag: string; props: Props[]; ref: boolean; kids: Spec[] }
  | { t: 'comp'; kind: ('A' | 'B' | 'K' | 'C' | 'M')[]; dep: number[]; kids: Spec[] }
  | { t: 'frag'; kids: Spec[] }
  | { t: 'list'; items: Spec[]; order: number[][] }
  | { t: 'cond'; on: boolean[]; node: Spec }
  | { t: 'prov'; value: number[]; kids: Spec[] }

export interface Program {
  steps: number
  tree: Spec
}

const KEYS = 'abcdefgh'

// --- props ---------------------------------------------------------------------------------------

const opt = <T>(r: { [K in keyof T]: fc.Arbitrary<T[K]> }) => fc.record(r, { requiredKeys: [] }).map((o) => ({ ...o })) as fc.Arbitrary<Partial<T>>

const length = includeKnown ? fc.constantFrom<number | string>(0, 10, -3, 1.5, '5em') : fc.constantFrom<number | string>(10, -3, 1.5, '5em')
const style = opt({
  color: fc.constantFrom('red', 'blue', '', null),
  width: length,
  marginTop: length,
  opacity: fc.constantFrom(0, 0.5, 1, '0.3'),
  zIndex: fc.constantFrom(0, 2, '3'),
  lineHeight: fc.constantFrom(1.5, '2', 0),
  flexGrow: fc.constantFrom(0, 1),
  display: fc.constantFrom('none', 'block', false),
  backgroundColor: fc.constantFrom('green', null, undefined),
  '--v': includeKnown ? fc.constantFrom(1, 'x', 0) : fc.constantFrom(1, 'x'),
  WebkitLineClamp: fc.constantFrom(2, '3'),
  float: fc.constantFrom('left', 'none'),
})

const common = opt({
  className: fc.constantFrom('a', 'b c', '', null),
  id: fc.constantFrom('x', 'y'),
  title: fc.constantFrom('hi', 3, ''),
  'data-x': fc.constantFrom('v', 1, true, false, null, ''),
  'aria-label': fc.constantFrom('L', ''),
  'aria-hidden': fc.constantFrom(true, false, 'true'),
  hidden: fc.boolean(),
  tabIndex: fc.constantFrom(0, -1, '2'),
  'custom-attr': fc.constantFrom('v', true, false, 0),
  dir: fc.constantFrom('rtl', 'ltr'),
  draggable: fc.boolean(),
  spellCheck: fc.boolean(),
  role: fc.constant('button'),
  style,
  onClick: fc.constantFrom('handler', 'stop'),
})

const byTag: Record<string, fc.Arbitrary<Props>> = {
  input: opt({
    type: fc.constantFrom('text', 'checkbox', 'number', 'radio'),
    value: fc.constantFrom('a', '', 5, null),
    defaultValue: fc.constantFrom('d', ''),
    checked: fc.boolean(),
    defaultChecked: fc.boolean(),
    readOnly: fc.boolean(),
    disabled: fc.boolean(),
    placeholder: fc.constant('p'),
    name: fc.constant('n'),
    maxLength: fc.constantFrom(3, '4'),
    required: fc.boolean(),
  }),
  textarea: opt({ value: fc.constantFrom('a', '', null), defaultValue: fc.constantFrom('d', ''), rows: fc.constantFrom(2, '3'), readOnly: fc.boolean() }),
  select: opt({ value: fc.constantFrom('a', 'b', null), defaultValue: fc.constantFrom('b', 'c'), disabled: fc.boolean(), readOnly: fc.constant(true) }),
  img: opt({ src: fc.constantFrom('x.png', 'y.png'), alt: fc.constantFrom('', 'A'), width: fc.constantFrom(10, '20'), loading: fc.constant('lazy'), srcSet: fc.constant('x.png 1x') }),
  button: opt({ type: fc.constantFrom('button', 'submit'), disabled: fc.boolean(), name: fc.constant('b'), value: fc.constantFrom('v', 1) }),
  a: opt({ href: fc.constantFrom('https://e.example/', '/p', ''), target: fc.constant('_blank'), rel: fc.constant('noopener'), download: fc.constantFrom(true, '', 'f.txt') }),
  label: opt({ htmlFor: fc.constantFrom('x', 'y') }),
  video: opt({ muted: fc.boolean(), controls: fc.boolean(), loop: fc.boolean(), playsInline: fc.boolean(), poster: fc.constant('p.png') }),
  details: opt({ open: fc.boolean() }),
  svg: opt({ viewBox: fc.constant('0 0 10 10'), width: fc.constantFrom(10, '1em'), fill: fc.constantFrom('red', 'none'), strokeWidth: fc.constantFrom(2, '1.5'), focusable: fc.boolean(), xmlns: fc.constant('http://www.w3.org/2000/svg') }),
  circle: opt({ cx: fc.constantFrom(1, '2'), r: fc.constantFrom(3, 0), fill: fc.constantFrom('blue', 'none'), strokeDasharray: fc.constantFrom('1 2', 4), fillOpacity: fc.constantFrom(0.5, 1), strokeLinecap: fc.constantFrom('round', 'butt') }),
}

/** Tags that take children of the tree, and tags whose content is fixed. */
const CONTAINERS = ['div', 'section', 'span', 'b', 'button', 'a', 'label', 'details']
const LEAVES = ['input', 'textarea', 'select', 'img', 'br', 'video', 'svg']

const propsFor = (tag: string): fc.Arbitrary<Props> => propsWithKnown(tag).map((p) => withoutKnown(tag, p) as Props)
const propsWithKnown = (tag: string): fc.Arbitrary<Props> =>
  byTag[tag]
    ? fc.tuple(common, byTag[tag]).map(([c, s]) => ({ ...c, ...s }) as Props)
    : tag === 'div'
      ? fc.tuple(common, fc.option(fc.constantFrom('<i>x</i>', 'y<b>z</b>'), { freq: 4 })).map(([c, h]) => (h == null ? c : { ...c, html: h }) as Props)
      : (common as fc.Arbitrary<Props>)

// --- tree ----------------------------------------------------------------------------------------

const perStep = <T>(n: number, a: fc.Arbitrary<T>) => fc.array(a, { minLength: n, maxLength: n })

export const program = (opts: { maxSteps?: number; maxDepth?: number } = {}): fc.Arbitrary<Program> =>
  fc.integer({ min: 1, max: opts.maxSteps ?? 4 }).chain((n) => {
    const { node } = fc.letrec<{ node: Spec; keyed: Spec; kids: Spec[] }>((tie) => ({
      node: fc.oneof(
        { maxDepth: opts.maxDepth ?? 4, depthIdentifier: 'tree', withCrossShrink: true },
        fc.record({ t: fc.constant('text' as const), v: perStep(n, fc.constantFrom<string | number>('x', 'yy', '', 0, 1)) }),
        fc.record({ t: fc.constant('hole' as const), v: perStep(n, fc.constantFrom(null, false, true, undefined)) }),
        tie('keyed'),
        fc.record({ t: fc.constant('frag' as const), kids: tie('kids') }),
        fc.integer({ min: 1, max: 5 }).chain((m) =>
          fc.record({
            t: fc.constant('list' as const),
            items: fc.array(tie('keyed'), { minLength: m, maxLength: m }),
            order: perStep(n, fc.shuffledSubarray([...Array(m).keys()])),
          }),
        ),
        fc.record({ t: fc.constant('cond' as const), on: perStep(n, fc.boolean()), node: tie('node') }),
        fc.record({ t: fc.constant('prov' as const), value: perStep(n, fc.constantFrom(1, 2)), kids: tie('kids') }),
      ),
      // What may stand in a keyed list: elements only.
      keyed: fc.oneof(
        { depthIdentifier: 'tree' },
        fc.constantFrom(...CONTAINERS).chain((tag) =>
          fc.record({ t: fc.constant('host' as const), tag: fc.constant(tag), props: perStep(n, propsFor(tag)).map((ps) => stepsWithoutKnown(tag, ps) as Props[]), ref: fc.boolean(), kids: tie('kids') }),
        ),
        fc.constantFrom(...LEAVES).chain((tag) =>
          fc.record({ t: fc.constant('host' as const), tag: fc.constant(tag), props: perStep(n, propsFor(tag)).map((ps) => stepsWithoutKnown(tag, ps) as Props[]), ref: fc.boolean(), kids: fc.constant<Spec[]>([]) }),
        ),
        fc.record({ t: fc.constant('comp' as const), kind: perStep(n, fc.constantFrom<'A' | 'B' | 'K' | 'C' | 'M'>('A', 'B', 'K', 'C', 'M')), dep: perStep(n, fc.constantFrom(0, 1)), kids: tie('kids') }),
      ),
      kids: fc.array(tie('node'), { maxLength: 3, depthIdentifier: 'tree' }),
    }))
    return fc.record({ steps: fc.constant(n), tree: node }).filter((p) => !programIsKnown(p))
  })

// --- building elements ---------------------------------------------------------------------------

/** Where the components of a run write what happens to them. */
export const log: string[] = []

const types = new Map<Lib, Record<'A' | 'B' | 'K' | 'C' | 'M', any> & { Ctx: any }>()
function componentsOf(lib: Lib) {
  let t = types.get(lib)
  if (t) return t
  // Function components that differ only in their type, so switching between them remounts.
  const fn = (name: string, wrap: boolean) =>
    function C({ p, dep, children }: any) {
      lib.useInsertionEffect(() => {
        log.push(`${name}${p} insertion ${dep}`)
        return () => void log.push(`${name}${p} insertion cleanup ${dep}`)
      }, [dep])
      lib.useLayoutEffect(() => {
        log.push(`${name}${p} layout ${dep}`)
        return () => void log.push(`${name}${p} layout cleanup ${dep}`)
      }, [dep])
      lib.useEffect(() => {
        log.push(`${name}${p} effect ${dep}`)
        return () => void log.push(`${name}${p} effect cleanup ${dep}`)
      }, [dep])
      return wrap ? lib.createElement('i', null, children) : children
    }
  class K extends lib.Component {
    componentDidMount() {
      log.push(`K${(this as any).props.p} didMount`)
    }
    componentDidUpdate() {
      log.push(`K${(this as any).props.p} didUpdate`)
    }
    componentWillUnmount() {
      log.push(`K${(this as any).props.p} willUnmount`)
    }
    render() {
      return (this as any).props.children
    }
  }
  // A counter: a button that counts its clicks (two updates per click, batched), and effects that follow the count.
  function C({ p, children }: any) {
    const [n, setN] = lib.useState(0)
    lib.useLayoutEffect(() => {
      log.push(`C${p} layout ${n}`)
      return () => void log.push(`C${p} layout cleanup ${n}`)
    }, [n])
    lib.useEffect(() => {
      log.push(`C${p} effect ${n}`)
      return () => void log.push(`C${p} effect cleanup ${n}`)
    }, [n])
    const click = () => {
      log.push(`C${p} click ${n}`)
      setN(n + 1)
      ;(setN as any)((m: number) => m + 1)
    }
    return lib.createElement(lib.Fragment, null, lib.createElement('button', { onClick: click }, n), children)
  }
  // A memo component that reads the context: it renders again only for new props or a new context value.
  const Ctx = lib.createContext(0)
  const M = lib.memo(function M({ p, dep, children }: any) {
    log.push(`M${p} render ${dep} ctx ${lib.useContext(Ctx)}`)
    return children ?? null
  })
  types.set(lib, (t = { A: fn('A', false), B: fn('B', true), K, C, M, Ctx }))
  return t
}

const SELECT_OPTIONS = ['a', 'b', 'c']

function hostProps(lib: Lib, s: Extract<Spec, { t: 'host' }>, step: number, path: string, key?: string) {
  const out: any = {}
  for (const [k, v] of Object.entries(s.props[step])) {
    if (k === 'onClick')
      out.onClick = (e: Event) => {
        log.push(`click ${path}${v === 'stop' ? ' stop' : ''}`)
        if (v === 'stop') e.stopPropagation()
      }
    else if (k === 'html') out.dangerouslySetInnerHTML = { __html: v }
    else out[k] = v
  }
  if (key != null) out.key = key
  if (s.ref) out.ref = (el: Element | null) => void log.push(`ref ${path} ${el ? el.localName : 'null'}`)
  void lib
  return out
}

export function build(lib: Lib, s: Spec, step: number, path = '', key?: string): any {
  const h = lib.createElement
  const kids = (list: Spec[]) => list.map((k, i) => build(lib, k, step, `${path}.${i}`))
  switch (s.t) {
    case 'text':
    case 'hole':
      return s.v[step]
    case 'host': {
      const props = hostProps(lib, s, step, path, key)
      if (s.tag === 'select') return h('select', props, ...SELECT_OPTIONS.map((o) => h('option', { key: o, value: o }, o.toUpperCase())))
      if (s.tag === 'svg') return h('svg', props, h('circle', { cx: 5, cy: 5, r: 4 }))
      if (props.dangerouslySetInnerHTML) return h(s.tag, props)
      return h(s.tag, props, ...kids(s.kids))
    }
    case 'comp': {
      const kind = s.kind[step]
      const ks = kids(s.kids)
      // No children for a memo component without them, so that its props can be equal from one render to the next.
      return h(componentsOf(lib)[kind], { key, p: path, dep: s.dep[step] }, ...(ks.length ? ks : []))
    }
    case 'frag':
      return h(lib.Fragment, key == null ? null : { key }, ...kids(s.kids))
    case 'list':
      return s.order[step].map((i) => build(lib, s.items[i], step, `${path}.${KEYS[i]}`, KEYS[i]))
    case 'cond':
      return s.on[step] ? build(lib, s.node, step, `${path}.?`) : null
    case 'prov':
      return h(componentsOf(lib).Ctx.Provider, { value: s.value[step] }, ...kids(s.kids))
  }
}

// --- printing a program as code, for a reproduction ------------------------------------------------

const attr = (k: string, v: unknown) => (typeof v === 'string' ? `${k}=${JSON.stringify(v)}` : `${k}={${JSON.stringify(v)}}`)

export function toJSX(s: Spec, step: number, indent = '', key?: string): string {
  const k = key != null ? ` key="${key}"` : ''
  const kids = (list: Spec[]) => list.map((c) => toJSX(c, step, indent + '  ')).filter((x) => x !== '')
  const wrap = (open: string, close: string, inner: string[]) => (inner.length ? `${indent}${open}\n${inner.join('\n')}\n${indent}${close}` : `${indent}${open.replace(/>$/, ' />')}`)
  switch (s.t) {
    case 'text':
      return `${indent}{${JSON.stringify(s.v[step])}}`
    case 'hole':
      return `${indent}{${s.v[step] === undefined ? 'undefined' : JSON.stringify(s.v[step])}}`
    case 'host': {
      const ps = Object.entries(s.props[step]).map(([n, v]) =>
        n === 'onClick' ? (v === 'stop' ? 'onClick={(e) => (log("click"), e.stopPropagation())}' : 'onClick={() => log("click")}') : n === 'html' ? `dangerouslySetInnerHTML={{ __html: ${JSON.stringify(v)} }}` : attr(n, v),
      )
      if (s.ref) ps.push('ref={(el) => log(el)}')
      const open = `<${s.tag}${k}${ps.length ? ' ' + ps.join(' ') : ''}>`
      if (s.tag === 'select') return `${indent}${open}<option value="a">A</option><option value="b">B</option><option value="c">C</option></select>`
      if (s.tag === 'svg') return `${indent}${open}<circle cx={5} cy={5} r={4} /></svg>`
      return wrap(open, `</${s.tag}>`, s.props[step].html != null ? [] : kids(s.kids))
    }
    case 'comp':
      return wrap(`<${s.kind[step]}${k} dep={${s.dep[step]}}>`, `</${s.kind[step]}>`, kids(s.kids))
    case 'frag':
      return wrap(key != null ? `<Fragment${k}>` : '<>', key != null ? '</Fragment>' : '</>', kids(s.kids))
    case 'list': {
      const items = s.order[step].map((i) => toJSX(s.items[i], step, indent + '  ', KEYS[i]))
      return `${indent}{[\n${items.join(',\n')}\n${indent}]}`
    }
    case 'cond':
      return s.on[step] ? toJSX(s.node, step, indent, key) : `${indent}{null}`
    case 'prov':
      return wrap(`<Ctx value={${s.value[step]}}>`, '</Ctx>', kids(s.kids))
  }
}

export const printProgram = (p: Program) =>
  [...Array(p.steps).keys()].map((i) => `// step ${i}\nroot.render(\n  <>\n${toJSX(p.tree, i, '    ')}\n  </>,\n)`).join('\n')
