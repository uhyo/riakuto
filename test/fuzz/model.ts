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
  | { t: 'comp'; kind: Kind[]; dep: number[]; kids: Spec[] }
  | { t: 'frag'; kids: Spec[] }
  | { t: 'list'; items: Spec[]; order: number[][] }
  | { t: 'cond'; on: boolean[]; node: Spec }
  | { t: 'prov'; value: number[]; kids: Spec[] }
  /** A <Suspense> boundary, and what suspends in it: `use` of a promise that the run resolves after the step. */
  | { t: 'susp'; kids: Spec[] }
  | { t: 'wait'; v: number[] }
  /** A class error boundary (a new key remounts it), and a component that throws in the steps where `on` is set. */
  | { t: 'eb'; gen: number[]; kids: Spec[] }
  | { t: 'boom'; on: boolean[] }
  /** A portal into the second container of the run (left out of server rendering and of the hydration). */
  | { t: 'portal'; on: boolean[]; kids: Spec[] }
  | { t: 'activity'; visible: boolean[]; kids: Spec[] }

/** A: effects, B: effects + wrapper, K: class lifecycles, C: counter, M: memo + context, H: state, reducer, memo,
 * layout and passive updates, an external store, S: class with state, T: transition, D: deferred value,
 * R: a handle given to the ref of its element by useImperativeHandle, U: `use` of the context. */
export type Kind = 'A' | 'B' | 'K' | 'C' | 'M' | 'H' | 'S' | 'T' | 'D' | 'R' | 'U'
const KINDS: Kind[] = ['A', 'B', 'K', 'C', 'M', 'H', 'S', 'T', 'D', 'R', 'U']

export interface Program {
  steps: number
  tree: Spec
}

const KEYS = 'abcdefgh'

// --- props ---------------------------------------------------------------------------------------

const opt = <T>(r: { [K in keyof T]: fc.Arbitrary<T[K]> }) => fc.record(r, { requiredKeys: [] }).map((o) => ({ ...o })) as fc.Arbitrary<Partial<T>>

const length = fc.constantFrom<number | string>(0, 10, -3, 1.5, '5em')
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
  '--v': fc.constantFrom(1, 'x', 0),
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
  onFocus: fc.constant('log'),
  onBlur: fc.constant('log'),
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
    onChange: fc.constantFrom('log', 'set'),
  }),
  textarea: opt({ value: fc.constantFrom('a', '', null), defaultValue: fc.constantFrom('d', ''), rows: fc.constantFrom(2, '3'), readOnly: fc.boolean(), onChange: fc.constantFrom('log', 'set') }),
  select: opt({ value: fc.constantFrom('a', 'b', null), defaultValue: fc.constantFrom('b', 'c'), disabled: fc.boolean(), readOnly: fc.constant(true), onChange: fc.constantFrom('log', 'set') }),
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
        fc.record({ t: fc.constant('susp' as const), kids: tie('kids') }),
        fc.record({ t: fc.constant('wait' as const), v: perStep(n, fc.constantFrom(0, 1)) }),
        fc.record({ t: fc.constant('eb' as const), gen: perStep(n, fc.constantFrom(0, 0, 1)), kids: tie('kids') }),
        fc.record({ t: fc.constant('boom' as const), on: perStep(n, fc.constantFrom(false, false, true)) }),
        fc.record({ t: fc.constant('portal' as const), on: perStep(n, fc.constantFrom(true, true, false)), kids: tie('kids') }),
        fc.record({ t: fc.constant('activity' as const), visible: perStep(n, fc.boolean()), kids: tie('kids') }),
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
        fc.record({ t: fc.constant('comp' as const), kind: perStep(n, fc.constantFrom<Kind>(...KINDS)), dep: perStep(n, fc.constantFrom(0, 1)), kids: tie('kids') }),
      ),
      kids: fc.array(tie('node'), { maxLength: 3, depthIdentifier: 'tree' }),
    }))
    return fc.record({ steps: fc.constant(n), tree: node }).filter((p) => !programIsKnown(p))
  })

// --- building elements ---------------------------------------------------------------------------

/** Where the components of a run write what happens to them. */
export const log: string[] = []

/** What a run shares with the components it renders: the promises that `wait` reads (resolved by the run after
 * each step), an external store (set to the step before it is rendered), and where portals go. */
export const world = {
  promises: new Map<string, Promise<string>>(),
  pending: [] as (() => void)[],
  store: { v: 0, subs: new Set<() => void>() },
  portal: null as Element | null,
  /** Set while the first step of a hydrated run is built: no portals, which the server cannot render. */
  server: false,
  reset() {
    this.promises.clear()
    this.pending.length = 0
    this.store.v = 0
    this.store.subs.clear()
    this.portal = null
    this.server = false
    handleRefs.clear()
  },
}
const subscribe = (cb: () => void) => {
  world.store.subs.add(cb)
  return () => void world.store.subs.delete(cb)
}
const getStore = () => world.store.v
function promiseFor(key: string) {
  let p = world.promises.get(key)
  if (!p) {
    let resolve!: (v: string) => void
    p = new Promise<string>((r) => (resolve = r))
    world.pending.push(() => resolve(`w${key.split(':').pop()}`))
    world.promises.set(key, p)
  }
  return p
}

const types = new Map<Lib, Record<Kind, any> & { Ctx: any; EB: any; Boom: any; Wait: any; Field: any }>()
/** The ref callback of each place, made once per run, so that it changes only when the step says so. */
const handleRefs = new Map<string, (h: any) => void>()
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
  // It logs from a layout effect that runs after every commit of a render of it, so that a render that is thrown away
  // (React renders the siblings of what suspended, for one) is not counted.
  const M = lib.memo(function M({ p, dep, children }: any) {
    const ctx = lib.useContext(Ctx)
    lib.useLayoutEffect(() => void log.push(`M${p} render ${dep} ctx ${ctx}`))
    return children ?? null
  })
  // State, a reducer and a memo; a layout effect that updates the state until it reaches dep + 1 (a synchronous
  // render before paint), an effect that dispatches until the reducer reaches dep, and an external store.
  function H({ p, dep, children }: any) {
    const [s, setS] = lib.useState(0)
    // A dispatch counts up by one toward its target, so that two effects that both saw an old count do not overshoot.
    const [r, dispatch] = lib.useReducer((a: number, t: number) => (a < t ? a + 1 : a), 0)
    const m = lib.useMemo(() => dep * 10 + s, [dep, s])
    const st = lib.useSyncExternalStore(subscribe, getStore, getStore)
    // Only the commits where both have settled are logged: the updates of a layout effect and of a passive one may be
    // rendered together or apart (React gives them lanes of their own), which is not what is compared.
    lib.useLayoutEffect(() => {
      if (s >= dep + 1 && r >= dep) log.push(`H${p} layout s${s} r${r} st${st}`)
      if (s < dep + 1) setS(s + 1)
    })
    lib.useEffect(() => {
      if (s >= dep + 1 && r >= dep) log.push(`H${p} effect s${s} r${r} m${m}`)
      if (r < dep) dispatch(dep)
    }, [dep, r, s >= dep + 1])
    return lib.createElement('u', { onClick: () => (dispatch(r + 2), setS((x: number) => x)) }, `${s}/${r}/${m}/${st}`, children)
  }
  // A class with state: derived from props, a guard on updates, a snapshot before them, and setState with callbacks.
  class S extends lib.Component {
    state = { n: 0, d: -1 }
    static getDerivedStateFromProps(props: any, state: any) {
      return props.dep !== state.d ? { d: props.dep } : null
    }
    shouldComponentUpdate(np: any, ns: any) {
      const pr = (this as any).props
      return np.dep !== pr.dep || ns.n !== (this as any).state.n || np.children !== pr.children
    }
    getSnapshotBeforeUpdate(_: any, ps: any) {
      return `${ps.n}:${ps.d}`
    }
    componentDidMount() {
      const self = this as any
      log.push(`S${self.props.p} didMount ${self.state.n}:${self.state.d}`)
      // Known (setstate-callback-on-mount): see known.ts.
      if (self.state.n === 0) self.setState({ n: 1 }, includeKnown ? () => log.push(`S${self.props.p} mounted cb ${self.state.n}`) : undefined)
    }
    componentDidUpdate(_: any, __: any, snap: string) {
      const self = this as any
      log.push(`S${self.props.p} didUpdate ${snap} -> ${self.state.n}:${self.state.d}`)
    }
    componentWillUnmount() {
      log.push(`S${(this as any).props.p} willUnmount`)
    }
    render() {
      const self = this as any
      const click = () => self.setState((x: any) => ({ n: x.n + 1 }), () => log.push(`S${self.props.p} click cb ${self.state.n}`))
      return lib.createElement('s', { onClick: click }, `${self.state.n}:${self.state.d}`, self.props.children)
    }
  }
  // A button whose click is a transition, showing when it is pending.
  function T({ p, children }: any) {
    const [n, setN] = lib.useState(0)
    const [pending, start] = lib.useTransition()
    lib.useEffect(() => void log.push(`T${p} effect ${n} ${pending}`), [n, pending])
    return lib.createElement(lib.Fragment, null, lib.createElement('button', { onClick: () => start(() => setN((x: number) => x + 1)) }, `${n}${pending ? '…' : ''}`), children)
  }
  function D({ p, dep, children }: any) {
    const d = lib.useDeferredValue(dep)
    lib.useEffect(() => void log.push(`D${p} effect ${d}`), [d])
    return lib.createElement('i', null, d, children)
  }
  function R({ p, dep, children, ref }: any) {
    lib.useImperativeHandle(ref, () => ({ dep }), [dep])
    return lib.createElement('b', null, children)
  }
  function U({ p, children }: any) {
    const v = lib.use(Ctx)
    lib.useLayoutEffect(() => void log.push(`U${p} ctx ${v}`), [v])
    return lib.createElement(lib.Fragment, null, v, children)
  }
  class EB extends lib.Component {
    state = { e: null as string | null }
    static getDerivedStateFromError(e: any) {
      return { e: String(e?.message ?? e) }
    }
    componentDidCatch(e: any) {
      log.push(`EB${(this as any).props.p} caught ${e?.message ?? e}`)
    }
    render() {
      const self = this as any
      return self.state.e ? lib.createElement('q', null, 'E:' + self.state.e) : self.props.children
    }
  }
  function Boom({ on }: any) {
    if (on) throw new Error('boom')
    return 'ok'
  }
  function Wait({ k }: any) {
    return lib.use(promiseFor(k))
  }
  // A controlled form control whose onChange sets its state, as forms do.
  function Field({ tag, props }: any) {
    const box = tag === 'input' && (props.type === 'checkbox' || props.type === 'radio')
    const [v, setV] = lib.useState<any>(undefined)
    const own = box ? { checked: v ?? !!props.checked } : { value: v ?? props.value ?? '' }
    const onChange = (e: any) => {
      log.push(`change ${props['data-path']} ${box ? e.target.checked : JSON.stringify(e.target.value)}`)
      setV(box ? e.target.checked : e.target.value)
    }
    const { 'data-path': _, ...rest } = props
    if (tag === 'select') return lib.createElement('select', { ...rest, ...own, onChange }, ...SELECT_OPTIONS.map((o) => lib.createElement('option', { key: o, value: o }, o.toUpperCase())))
    return lib.createElement(tag, { ...rest, ...own, onChange })
  }
  types.set(lib, (t = { A: fn('A', false), B: fn('B', true), K, C, M, H, S, T, D, R, U, Ctx, EB, Boom, Wait, Field }))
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
    else if (k === 'onFocus' || k === 'onBlur') out[k] = (e: any) => void log.push(`${k} ${path} on ${e.target.localName}`)
    else if (k === 'onChange') out.onChange = (e: any) => void log.push(`change ${path} ${e.target.type === 'checkbox' || e.target.type === 'radio' ? e.target.checked : JSON.stringify(e.target.value)}`)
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
      if (s.props[step].onChange === 'set') {
        const { key: k, ...rest } = props
        delete rest.onChange
        return h(componentsOf(lib).Field, { key: k, tag: s.tag, props: { ...rest, 'data-path': path } })
      }
      if (s.tag === 'select') return h('select', props, ...SELECT_OPTIONS.map((o) => h('option', { key: o, value: o }, o.toUpperCase())))
      if (s.tag === 'svg') return h('svg', props, h('circle', { cx: 5, cy: 5, r: 4 }))
      if (props.dangerouslySetInnerHTML) return h(s.tag, props)
      return h(s.tag, props, ...kids(s.kids))
    }
    case 'comp': {
      const kind = s.kind[step]
      const ks = kids(s.kids)
      // No children for a memo component without them, so that its props can be equal from one render to the next.
      const props: any = { key, p: path, dep: s.dep[step] }
      if (kind === 'R') {
        let r = handleRefs.get(path)
        if (!r) handleRefs.set(path, (r = (x: any) => void log.push(`handle ${path} ${x ? x.dep : 'null'}`)))
        props.ref = r
      }
      return h(componentsOf(lib)[kind], props, ...(ks.length ? ks : []))
    }
    case 'frag':
      return h(lib.Fragment, key == null ? null : { key }, ...kids(s.kids))
    case 'list':
      return s.order[step].map((i) => build(lib, s.items[i], step, `${path}.${KEYS[i]}`, KEYS[i]))
    case 'cond':
      return s.on[step] ? build(lib, s.node, step, `${path}.?`) : null
    case 'prov':
      return h(componentsOf(lib).Ctx.Provider, { value: s.value[step] }, ...kids(s.kids))
    case 'susp':
      return h(lib.Suspense, { fallback: h('em', null, 'F') }, ...kids(s.kids))
    case 'wait':
      return h(componentsOf(lib).Wait, { k: `${path}:${s.v[step]}` })
    case 'eb':
      return h(componentsOf(lib).EB, { key: `eb${path}:${s.gen[step]}`, p: path }, ...kids(s.kids))
    case 'boom':
      return h(componentsOf(lib).Boom, { on: s.on[step] })
    case 'portal':
      return s.on[step] && !world.server ? lib.createPortal(h(lib.Fragment, null, ...kids(s.kids)), world.portal!) : null
    case 'activity':
      return h(lib.Activity, { mode: s.visible[step] ? 'visible' : 'hidden' }, ...kids(s.kids))
  }
}

/** The element of a step: the tree in an error boundary, so that an error does not unmount everything. */
export function buildRoot(lib: Lib, p: Program, step: number, strict = false) {
  const el = lib.createElement(componentsOf(lib).EB, { p: 'root' }, build(lib, p.tree, step))
  return strict ? lib.createElement(lib.StrictMode, null, el) : el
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
    case 'susp':
      return wrap('<Suspense fallback={<em>F</em>}>', '</Suspense>', kids(s.kids))
    case 'wait':
      return `${indent}<Wait data={${s.v[step]}} />`
    case 'eb':
      return wrap(`<ErrorBoundary key="eb${s.gen[step]}">`, '</ErrorBoundary>', kids(s.kids))
    case 'boom':
      return `${indent}<Boom throws={${s.on[step]}} />`
    case 'portal':
      return s.on[step] ? wrap('<Portal>', '</Portal>', kids(s.kids)) : `${indent}{null}`
    case 'activity':
      return wrap(`<Activity mode="${s.visible[step] ? 'visible' : 'hidden'}">`, '</Activity>', kids(s.kids))
  }
}

export const printProgram = (p: Program) =>
  [...Array(p.steps).keys()].map((i) => `// step ${i}\nroot.render(\n  <>\n${toJSX(p.tree, i, '    ')}\n  </>,\n)`).join('\n')
