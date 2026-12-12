// Differences from React that the fuzzer has found. The generator leaves such values out (unless
// FUZZ_KNOWN is set), so that a run finds the next difference instead of the same one again. Each
// entry says what React does and what riakuto does instead. Remove an entry once riakuto is fixed.
import type { Program } from './model'
export interface Known {
  id: string
  /** Leaves this prop value out of what is generated for `tag`. */
  prop?: (tag: string, name: string, value: unknown) => boolean
  /** Changes the props of one element over the steps so that the difference does not come up. */
  steps?: (tag: string, props: Record<string, unknown>[]) => Record<string, unknown>[]
  /** Leaves out a whole program. */
  program?: (p: Program) => boolean
}

const checkable = (t: unknown) => t === 'checkbox' || t === 'radio'

export const known: Known[] = [
  {
    // An <input> whose type changes after mount between a box (checkbox, radio) and a text field: React keeps watching
    // the property of the first type (checked or value), so it does not see the edit, and neither puts the control back
    // nor calls onChange; riakuto does both. The generator keeps such an input a box or a text field in every step.
    id: 'input-type-switch-checkable',
    steps: (tag, props) => (tag === 'input' ? props.map((p) => (checkable(p.type) === checkable(props[0].type) ? p : { ...p, type: props[0].type })) : props),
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

export const programIsKnown = (p: Program) => !includeKnown && known.some((k) => k.program?.(p))
