// Differences from React that the fuzzer has found. The generator leaves such values out (unless
// FUZZ_KNOWN is set), so that a run finds the next difference instead of the same one again. Each
// entry says what React does and what riakuto does instead. Remove an entry once riakuto is fixed.
import type { Program, Spec } from './model'
export interface Known {
  id: string
  /** Leaves this prop value out of what is generated for `tag`. */
  prop?: (tag: string, name: string, value: unknown) => boolean
  /** Changes the props of one element over the steps so that the difference does not come up. */
  steps?: (tag: string, props: Record<string, unknown>[]) => Record<string, unknown>[]
  /** Leaves out a whole program. */
  program?: (p: Program) => boolean
}

/** Gives `name` a value (not null) in every step, or in none, as in the first step. */
const keepPresence = (name: string) => (props: Record<string, unknown>[]) =>
  props.map((p) => {
    const { [name]: v, ...rest } = p
    if (props[0][name] == null) return v == null && name in p ? p : rest
    return { ...rest, [name]: v != null ? v : props[0][name] }
  })

/** Gives `name` its first value in every step. */
const fixed = (name: string) => (props: Record<string, unknown>[]) =>
  props.map((p) => {
    const { [name]: _, ...rest } = p
    return name in props[0] ? { ...rest, [name]: props[0][name] } : rest
  })

const LENGTHS = new Set(['width', 'marginTop'])

export const known: Known[] = [
  {
    // Being fixed in another branch: React writes `0`, riakuto `0px`.
    id: 'style-zero',
    prop: (_t, n, v) => n === 'style' && !!v && Object.entries(v as object).some(([k, x]) => x === 0 && (LENGTHS.has(k) || k.startsWith('--'))),
  },
  {
    // React leaves out an attribute that is not one it knows when its value is a boolean (and warns).
    id: 'unknown-attr-boolean', // #41
    prop: (_t, n, v) => n === 'custom-attr' && typeof v === 'boolean',
  },
  {
    // A style value that becomes a boolean: React removes the property, riakuto keeps the old value.
    id: 'style-boolean-kept', // #34
    prop: (_t, n, v) => n === 'style' && !!v && Object.values(v as object).some((x) => typeof x === 'boolean'),
  },
  {
    // defaultChecked that changes after mount: React leaves the checked state (and on removal the attribute) as they were,
    // riakuto changes the attribute, and with it the state of a box that nobody has clicked.
    id: 'input-default-checked-update', // #38
    steps: (tag, props) => (tag === 'input' ? fixed('defaultChecked')(props) : props),
  },
  {
    // A keyed list update that unmounts two or more items (removed, or remounted because their component type changed):
    // React runs their unmount effects in the order of the old list, riakuto does not (it takes remounted items first, or
    // follows the new order).
    id: 'unmount-order-in-list', // #42
    program: (p) =>
      someList(p.tree, (l) =>
        l.order.slice(1).some((now, j) => {
          const before = l.order[j]
          const gone = before.filter((i) => !now.includes(i) || kindAt(l.items[i], j) !== kindAt(l.items[i], j + 1))
          return gone.length >= 2
        }),
      ),
  },
  {
    // A control that switches between controlled and uncontrolled (React warns). Textarea from controlled to uncontrolled:
    // React keeps the value that was shown, riakuto empties it. The generator keeps each control one or the other.
    id: 'controlled-switch', // #43
    steps: (tag, props) => (['input', 'textarea', 'select'].includes(tag) ? keepPresence('checked')(keepPresence('value')(props)) : props),
  },
  {
    // <textarea value={null} defaultValue="d"> (also <input>): React treats null as no value and shows "d", riakuto shows "".
    id: 'null-value-with-default', // #36
    steps: (tag, props) => (tag === 'textarea' || tag === 'input' || tag === 'select' ? props.map(({ value, ...p }) => (value === null ? p : { ...p, ...(value !== undefined && { value }) })) : props),
  },
  {
    // draggable or spellCheck as a boolean on an <svg>: React writes "true" or "false", riakuto "" or nothing (HTML elements are fine).
    id: 'svg-keyword-false', // #35
    prop: (t, n, v) => t === 'svg' && (n === 'draggable' || n === 'spellCheck') && typeof v === 'boolean',
  },
  {
    // tabIndex on an <svg>: React writes tabindex, riakuto writes tabIndex, which SVG does not know (the icon is not focusable).
    id: 'svg-tabindex-case', // #35
    prop: (t, n) => t === 'svg' && n === 'tabIndex',
  },
  {
    // An element that goes from dangerouslySetInnerHTML to children (text or elements): React renders the children,
    // riakuto leaves the element empty.
    id: 'inner-html-to-children', // #33
    steps: (tag, props) => (tag === 'div' ? keepPresence('html')(props) : props),
  },
  {
    // value removed from a <button>: React removes the attribute, riakuto leaves value="". (The same on an <option>,
    // where the select then reports "" instead of the option's text, and on an <li>, which gets value="0".)
    id: 'button-value-removed', // #39
    steps: (tag, props) => (tag === 'button' ? keepPresence('value')(props) : props),
  },
  {
    // defaultValue that changes after mount. React leaves an untouched control showing what it showed (a select keeps its
    // selection; an input or textarea follows the attribute only while nobody has set its value). riakuto sets the value
    // itself: a select switches to the new default, and an input or textarea keeps the old text when the default is removed.
    id: 'default-value-update', // #38
    steps: (tag, props) => (['input', 'textarea', 'select'].includes(tag) ? fixed('defaultValue')(props) : props),
  },
  {
    // A control with both value and defaultValue (React warns). React ignores defaultValue after mount; riakuto marks
    // that option of a select `selected`, and writes the value into the text of a textarea on updates.
    id: 'value-and-default-value', // #43
    steps: (tag, props) => (['input', 'textarea', 'select'].includes(tag) ? props.map(({ defaultValue, ...p }) => (p.value != null || defaultValue === undefined ? p : { ...p, defaultValue })) : props),
  },
  {
    // Server rendering of an <img> that is not loading="lazy": React writes a <link rel="preload" as="image"> for it in
    // front of the markup (renderToString included), riakuto does not. The generator gives such images loading="lazy" in
    // the first step, which is the one that is server-rendered.
    id: 'ssr-img-preload', // #40
    steps: (tag, props) => (tag === 'img' && ('src' in props[0] || 'srcSet' in props[0]) ? [{ ...props[0], loading: 'lazy' }, ...props.slice(1)] : props),
  },
  {
    // muted removed from a hydrated <video>: React only sets the property and leaves the server's muted attribute, riakuto
    // removes the attribute too. (Both leave the video unmuted.)
    id: 'hydrated-video-muted-attribute',
    steps: (tag, props) => (tag === 'video' ? keepPresence('muted')(props) : props),
  },
  {
    // A click event dispatched on a disabled button, input, select or textarea (fireEvent.click in a test): React does not
    // call that element's onClick (its ancestors' handlers still run), riakuto does.
    id: 'click-on-disabled-control', // #37
    prop: (t, n, v) => ['button', 'input', 'select', 'textarea'].includes(t) && n === 'disabled' && v === true,
  },
]

export const includeKnown = !!process.env.FUZZ_KNOWN

/** Props without the values of known differences. */
export function withoutKnown(tag: string, props: Record<string, unknown>) {
  if (includeKnown) return props
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(props)) if (!known.some((x) => x.prop?.(tag, k, v))) out[k] = v
  return out
}

/** The props of an element over the steps, without the changes of known differences. */
export function stepsWithoutKnown(tag: string, props: Record<string, unknown>[]) {
  if (includeKnown) return props
  for (const k of known) if (k.steps) props = k.steps(tag, props)
  return props
}

const kindAt = (s: Spec, step: number) => (s.t === 'comp' ? s.kind[step] : s.t === 'host' ? s.tag : s.t)

function someList(s: Spec, f: (l: Extract<Spec, { t: 'list' }>) => boolean): boolean {
  switch (s.t) {
    case 'list':
      return f(s) || s.items.some((i) => someList(i, f))
    case 'host':
    case 'comp':
    case 'frag':
      return s.kids.some((k) => someList(k, f))
    case 'cond':
      return someList(s.node, f)
    case 'prov':
      return s.kids.some((k) => someList(k, f))
    default:
      return false
  }
}

export const programIsKnown = (p: Program) => !includeKnown && known.some((k) => k.program?.(p))
