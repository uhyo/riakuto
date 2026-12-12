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
    // A portal inside content that is hidden (a hidden <Activity>, or a <Suspense> boundary that shows its fallback
    // again after an update suspended): React hides what the portal renders too (elements get display: none, texts
    // are emptied), riakuto leaves it shown.
    id: 'hidden-portal-shown', // #59
    program: (p) => within(p.tree, 'activity', 'portal') || within(p.tree, 'susp', 'portal'),
  },
  {
    // In a <StrictMode>, React calls componentDidCatch once for an error, as without it; riakuto calls it twice.
    id: 'strict-did-catch-twice', // #64
    run: (p, o) => !!o.strict && has(p.tree, 'boom'),
  },
  {
    // A <StrictMode> root made by hydrateRoot: React runs the effects and ref callbacks of what was hydrated twice
    // (mount, unmount, mount), as it does for a root that was rendered; riakuto runs them once.
    id: 'strict-hydrate-effects-once', // #63
    run: (_, o) => !!o.strict && o.mode === 'hydrate',
  },
  {
    // Hydration of a Suspense boundary whose content threw on the server (so the server sent its fallback) and throws
    // again on the client, caught by an error boundary outside: React removes the server's markup of the boundary
    // (its fallback included) and shows the error boundary's fallback; riakuto leaves the server's fallback in the DOM
    // in front of it, for good. (React also does not call onRecoverableError then; riakuto does.)
    id: 'hydrate-error-leaves-server-fallback', // #60
    run: (p, o) => o.mode === 'hydrate' && within(p.tree, 'susp', 'boom'),
  },
  {
    // Not riakuto's: an element in content that is hidden (an <Activity>, or a <Suspense> boundary that shows its
    // fallback again) in the same update that removes `display` from its style is shown by React (it writes the style
    // after hiding it); riakuto keeps it hidden.
    id: 'react-hide-and-style',
    program: (p) => ['activity', 'susp'].some((b) => withinWhere(p.tree, b, (s) => s.t === 'host' && s.props.some((x: any) => x.style && 'display' in x.style))),
  },
  {
    // Something suspends, and a component after it throws: React goes on rendering
    // past what suspended, finds the error and shows the error boundary at once; riakuto stops at what suspended, and
    // shows the error only once the data has come (never, if it does not). The same stop is why riakuto starts the
    // promises of such siblings one round after another, where React starts them together (see sibling-prerender-rounds).
    // Inside a <Suspense> boundary it is the same on a first render: React shows the error, riakuto the fallback
    // until the data has come.
    id: 'suspend-hides-sibling-error', // #61
    program: (p) => has(p.tree, 'boom') && has(p.tree, 'wait'),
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
  {
    // A useDeferredValue in an <Activity> that is shown in the update that changes its value: React shows the new value
    // at once; riakuto commits the old one first, then the new one.
    id: 'deferred-value-on-reveal', // #65
    program: (p) => withinWhere(p.tree, 'activity', (s) => s.t === 'comp' && s.kind.includes('D')),
  },
  // hydrate-boundary-same-pass (diff.test.ts): React hydrates a <Suspense> boundary in a pass of its own, after the
  // effects of what is around it; riakuto hydrates it with the rest (listed in PR #49). Only the order differs.
  // recoverable-error-twice (run.ts, #62): onRecoverableError is told twice about a boundary that the server left to the
  // client when the client render of its content suspends first; React tells it once.
  // setstate-callback-on-mount (#58): the callback of a setState in componentDidMount is called by React once that update
  // is committed (after componentDidUpdate, with the new state), by riakuto before. model.ts leaves the callback out.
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
