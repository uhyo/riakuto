# riakuto

A small React alternative: the modern React API with real concurrent rendering, in a fraction of the size.

- **Small.** The whole library (core, DOM renderer, hooks, actions) is about **7.9 kB** min+gzip (`npm run size`).
- **Concurrent.** Interruptible, time-sliced rendering on a double-buffered fiber tree. Transitions keep the old UI
  on screen, urgent updates interrupt background work, and updates are rebased the way React does it.
- **Async React first.** `use`, Suspense, async transitions, `useOptimistic`, `useActionState` and form actions
  are core features, not add-ons.
- **No legacy.** No class components, no synthetic event system, no `defaultProps`, no string refs.

```tsx
import { createRoot, Suspense, use, useState, useTransition } from 'riakuto'

function App() {
  const [query, setQuery] = useState('')
  const [isPending, startTransition] = useTransition()
  return (
    <>
      <input onChange={(e) => startTransition(() => setQuery(e.target.value))} />
      <Suspense fallback="Loading…">
        <Results query={query} dim={isPending} />
      </Suspense>
    </>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
```

Use it with the automatic JSX runtime: `"jsx": "react-jsx", "jsxImportSource": "riakuto"`.

## What works today

| Area | Status |
| --- | --- |
| Elements, fragments, keys, portals, `memo`, `lazy`, context (`<Context value>`), `ref` as a prop with cleanup | ✅ |
| `useState` `useReducer` `useEffect` `useLayoutEffect` `useInsertionEffect` `useMemo` `useCallback` `useRef` `useContext` `useId` `useImperativeHandle` `useSyncExternalStore` `useEffectEvent` | ✅ |
| Concurrent rendering: time slicing, interruption, lanes, update rebasing, `startTransition`, `useTransition`, `useDeferredValue` | ✅ |
| Suspense with `use(promise)`; hidden-not-unmounted content when an urgent update suspends; sibling pre-rendering | ✅ |
| Async transitions (actions), `useOptimistic`, `useActionState`, `<form action>`, `formAction`, `useFormStatus` | ✅ |
| `flushSync`, `act` | ✅ |

### Deliberate differences from React

- **Error boundaries are a component**, since there are no classes:
  `<ErrorBoundary fallback={(error, reset) => …} onError={…}>`.
- **Native events.** Handlers receive the native DOM event. `onChange` on inputs and textareas maps to the `input` event and
  `onFocus`/`onBlur` bubble, as in React.
- **Transitions run in parallel.** Each transition renders on its own lane, so one that is waiting for data
  does not hold back an unrelated one. (React batches all pending transitions together.)
- Everything is exported from the single `riakuto` entry point (no `react-dom` split).

## Using libraries written for React: `riakuto/compat`

Alias the React packages to the compat entry points and existing libraries run on riakuto:

| Import | Alias to |
| --- | --- |
| `react` | `riakuto/compat` |
| `react-dom` | `riakuto/compat/dom` |
| `react-dom/client` | `riakuto/compat/client` |
| `react/jsx-runtime`, `react/jsx-dev-runtime` | `riakuto/compat/jsx-runtime` |
| `react-dom/test-utils` | `riakuto/compat/test-utils` |

```ts
// vite.config.ts
export default {
  resolve: {
    alias: [
      { find: /^react\/jsx-(dev-)?runtime$/, replacement: 'riakuto/compat/jsx-runtime' },
      { find: /^react-dom\/client$/, replacement: 'riakuto/compat/client' },
      { find: /^react-dom$/, replacement: 'riakuto/compat/dom' },
      { find: /^react$/, replacement: 'riakuto/compat' },
    ],
  },
}
```

Keep `@types/react` for types. The compat layer adds about 1.5 kB on top of the core and provides:

- **Class components**, as a shim that lives only in compat: `Component`, `PureComponent`, `setState`, `forceUpdate`,
  `componentDidMount` / `DidUpdate` / `WillUnmount`, `shouldComponentUpdate`, `contextType`, `defaultProps`,
  `getDerivedStateFromProps`, and error boundaries (`getDerivedStateFromError`, `componentDidCatch`). Class state
  lives in a reducer hook, so class updates take part in transitions like any other.
- **Event extras** on the native event: `nativeEvent`, `persist()`, `isDefaultPrevented()`, `isPropagationStopped()`.
- The remaining `react` / `react-dom` exports (`version`, `createFactory`, `unstable_batchedUpdates`, `useFormState`,
  no-op resource hints, `hydrateRoot` as a client render).

Tested in CI against zustand, jotai, Redux Toolkit + react-redux, TanStack Query, SWR, react-router (including the
data router), react-hook-form and react-error-boundary.

Known gaps in compat. The first three are pinned by a test that must fail until the gap is closed:

- Events follow the DOM tree, so they do not bubble from a portal to its React parent.
- `getSnapshotBeforeUpdate` is not called.
- A class component is replaced by a wrapper function when its element is created, so `element.type` is not the class.
- `UNSAFE_*` lifecycles, legacy context and string refs are not supported.
- CommonJS-only dependencies need a bundler that applies aliases to `require()` (Vite's dependency optimizer and
  webpack do). Vitest does not; see `test/ecosystem/shims` for how the test suite handles `use-sync-external-store`.

## Not implemented yet

- Server rendering, hydration and Server Components
- `<Activity>` and `<ViewTransition>`
- Document metadata hoisting (`<title>`, `<meta>`, `<link>`), stylesheet precedence, resource preloading
- Disconnecting layout effects while a Suspense boundary hides its content
- Precise public TypeScript types (JSX is currently loosely typed)
- StrictMode double-invocation and other development-only warnings

## Development

```sh
npm install
npm test            # all three test projects (see below)
npm run typecheck
npm run size:check  # bundle sizes against their budgets
npm run build       # emits dist/
npm run smoke       # bundles an app against dist/ with react aliased to riakuto/compat
```

### Tests

`npm test` runs three Vitest projects:

- **unit** (`test/*.test.tsx`): tests of riakuto's own API.
- **react** and **compat** (`test/conformance`, `test/ecosystem`): the same files, written against the React API,
  run once on real React and once with `react` aliased to `riakuto/compat`. The React run proves that a test
  describes React's actual behaviour; the compat run proves riakuto matches it. `npm run test:compat` and
  `npm run test:react` run one side only.

When riakuto knowingly differs, write the test with `knownGap(...)` from `test/conformance/util.tsx`: it must pass
on React and fail on riakuto, so closing the gap turns the suite red until the marker is removed.

Source layout: `src/core.ts` (reconciler, scheduler, hooks), `src/dom.ts` (DOM props and events),
`src/element.ts` (elements and component wrappers), `src/form.ts` (form actions), `src/compat/` (the React aliases
and the class component shim).
