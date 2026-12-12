// Differences from React that the fuzzer has found. The generator leaves such values out (unless
// FUZZ_KNOWN is set), so that a run finds the next difference instead of the same one again. Each
// entry says what React does and what riakuto does instead. Remove an entry once riakuto is fixed.
import type { Program } from './model'
import type { RunOptions } from './run'
export interface Known {
  id: string
  /** Leaves this prop value out of what is generated for `tag`. */
  prop?: (tag: string, name: string, value: unknown) => boolean
  /** Changes the props of one element over the steps so that the difference does not come up. */
  steps?: (tag: string, props: Record<string, unknown>[]) => Record<string, unknown>[]
  /** Leaves out a whole program. */
  program?: (p: Program) => boolean
  /** Leaves out a program for a way of running it. */
  run?: (p: Program, o: RunOptions) => boolean
}

const checkable = (t: unknown) => t === 'checkbox' || t === 'radio'

const count = (s: any, test: (s: any) => boolean): number =>
  (test(s) ? 1 : 0) + [...(s.kids ?? []), ...(s.items ?? []), ...(s.node ? [s.node] : [])].reduce((n: number, k: any) => n + count(k, test), 0)

/** Whether there is a spec of type `t` that no spec of type `boundary` holds. */
export const outside = (s: any, t: string, boundary: string): boolean =>
  s.t === t || (s.t !== boundary && [...(s.kids ?? []), ...(s.items ?? []), ...(s.node ? [s.node] : [])].some((k: any) => outside(k, t, boundary)))

/** Whether a spec of type `outer` holds one of type `inner`, or one that `test` holds for. */
const within = (s: any, outer: string, inner: string) => withinWhere(s, outer, (x) => x.t === inner)
const withinWhere = (s: any, outer: string, test: (s: any) => boolean, inside = false): boolean => {
  if (inside && test(s)) return true
  const deeper = inside || s.t === outer
  return [...(s.kids ?? []), ...(s.items ?? []), ...(s.node ? [s.node] : [])].some((k: any) => withinWhere(k, outer, test, deeper))
}

export const known: Known[] = [
  {
    // An <input> whose type changes after mount between a box (checkbox, radio) and a text field: React keeps watching
    // the property of the first type (checked or value), so it does not see the edit, and neither puts the control back
    // nor calls onChange; riakuto does both. The generator keeps such an input a box or a text field in every step.
    id: 'input-type-switch-checkable', // #46
    steps: (tag, props) => (tag === 'input' ? props.map((p) => (checkable(p.type) === checkable(props[0].type) ? p : { ...p, type: props[0].type })) : props),
  },
  {
    // Something in a <Suspense> boundary suspends, and something after it throws: React commits the fallback first,
    // then renders what comes after in a render of its own and finds the error; riakuto renders what comes after
    // before the commit, finds the error then, and never commits the fallback. Both end with the error boundary's
    // fallback. When the server left that boundary to the client, React also tells onRecoverableError about it, as
    // it committed the fallback; riakuto does not.
    id: 'suspend-then-error-commits-fallback',
    run: (p, o) => o.mode === 'hydrate' && within(p.tree, 'susp', 'wait') && within(p.tree, 'susp', 'boom'),
  },
  {
    // Not riakuto's: an element in content that is hidden (an <Activity>, or a <Suspense> boundary that shows its
    // fallback again) in the same update that removes `display` from its style is shown by React (it writes the style
    // after hiding it); riakuto keeps it hidden.
    id: 'react-hide-and-style',
    program: (p) => ['activity', 'susp'].some((b) => withinWhere(p.tree, b, (s) => s.t === 'host' && s.props.some((x: any) => x.style && 'display' in x.style))),
  },
  {
    // What suspends or throws in a hidden <Activity> (the README's "what is thrown in hidden content stays there"):
    // React renders the fallback of a <Suspense> or <ErrorBoundary> inside of it, hidden; riakuto keeps the content it
    // had. Neither is visible while hidden, and riakuto renders it when it is shown again. The text nodes there may
    // also be new ones in React and the same in riakuto.
    id: 'hidden-activity-suspend-or-throw',
    program: (p) => withinWhere(p.tree, 'activity', (s) => s.t === 'wait' || s.t === 'boom'),
  },
  {
    // Two radio buttons of one group that both say checked (one by its prop, one by the state that its onChange set):
    // React writes the prop of the other one again after the event, so that one stays checked; riakuto leaves the one
    // that was clicked checked. The app is wrong either way.
    id: 'radio-group-both-checked',
    program: (p) => count(p.tree, (s) => s.t === 'host' && s.tag === 'input' && s.props.some((x: any) => x.type === 'radio')) > 1,
  },
  // hydrate-boundary-same-pass (diff.test.ts): React hydrates a <Suspense> boundary in a pass of its own, after the
  // effects of what is around it; riakuto hydrates it with the rest (listed in PR #49). Only the order differs.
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
export const runIsKnown = (p: Program, o: RunOptions) => !includeKnown && known.some((k) => k.run?.(p, o))

/** Whether the tree has a spec of type `t`. */
export const has = (s: any, t: string): boolean => s.t === t || [...(s.kids ?? []), ...(s.items ?? []), ...(s.node ? [s.node] : [])].some((k: any) => has(k, t))
