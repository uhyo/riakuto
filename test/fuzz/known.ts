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

const LENGTHS = new Set(['width', 'marginTop'])
const checkable = (t: unknown) => t === 'checkbox' || t === 'radio'

export const known: Known[] = [
  {
    // Being fixed in another branch: React writes `0`, riakuto `0px`.
    id: 'style-zero',
    prop: (_t, n, v) => n === 'style' && !!v && Object.entries(v as object).some(([k, x]) => x === 0 && (LENGTHS.has(k) || k.startsWith('--'))),
  },
  {
    // A style value that becomes a boolean: React removes the property, riakuto keeps the old value.
    id: 'style-boolean-kept', // #34
    prop: (_t, n, v) => n === 'style' && !!v && Object.values(v as object).some((x) => typeof x === 'boolean'),
  },
  {
    // muted removed from a hydrated <video>: React only sets the property and leaves the server's muted attribute, riakuto
    // removes the attribute too. (Both leave the video unmuted.)
    id: 'hydrated-video-muted-attribute',
    steps: (tag, props) => (tag === 'video' ? keepPresence('muted')(props) : props),
  },
  {
    // An <input> whose type changes after mount between a box (checkbox, radio) and a text field: React keeps watching
    // the property of the first type (checked or value), so it does not see the edit, and neither puts the control back
    // nor calls onChange; riakuto does both. The generator keeps such an input a box or a text field in every step.
    id: 'input-type-switch-checkable',
    steps: (tag, props) => (tag === 'input' ? props.map((p) => (checkable(p.type) === checkable(props[0].type) ? p : { ...p, type: props[0].type })) : props),
  },
  {
    // Hydration that does not match, here a <button> in a <button> (or an <a> in an <a>), which the browser's parser
    // takes apart. React throws the hydration away and renders the whole root again on the client; riakuto keeps the
    // server's elements that it can and goes on. So the server's text of a style attribute stays ("float:left" where
    // React's new element has "float: left;"), and components render fewer times.
    id: 'hydration-mismatch-whole-root',
    program: (p) => nested(p.tree),
  },
]

/** A <button> in a <button> or an <a> in an <a> (a counter is a button), in the first step. */
function nested(s: Spec, outer: string[] = []): boolean {
  const kids = s.t === 'host' || s.t === 'comp' || s.t === 'frag' || s.t === 'prov' ? s.kids : s.t === 'list' ? s.items : s.t === 'cond' ? [s.node] : []
  const tag = s.t === 'host' ? s.tag : s.t === 'comp' && s.kind[0] === 'C' ? 'button' : ''
  if (outer.includes(tag)) return true
  if (s.t === 'host' && /^(?:button|a)$/.test(tag)) outer = [...outer, tag]
  return kids.some((k) => nested(k, outer))
}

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

export const programIsKnown = (p: Program) => !includeKnown && known.some((k) => k.program?.(p))
