# riakuto

A small React alternative: the modern React API with real concurrent rendering, in a fraction of the size.

- **Small.** The whole library (core, DOM renderer, hooks, actions) is about **7.8 kB** min+gzip (`npm run size`).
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
- **Native events.** Handlers receive the native DOM event. `onChange` maps to the `input` event and
  `onFocus`/`onBlur` bubble, as in React.
- **Transitions run in parallel.** Each transition renders on its own lane, so one that is waiting for data
  does not hold back an unrelated one. (React batches all pending transitions together.)
- Everything is exported from the single `riakuto` entry point (no `react-dom` split).

## Not implemented yet

- Server rendering, hydration and Server Components
- `<Activity>` and `<ViewTransition>`
- Document metadata hoisting (`<title>`, `<meta>`, `<link>`), stylesheet precedence, resource preloading
- Disconnecting layout effects while a Suspense boundary hides its content
- A `react` / `react-dom` compatibility entry point for aliasing existing libraries
- Precise public TypeScript types (JSX is currently loosely typed)
- StrictMode double-invocation and other development-only warnings

## Development

```sh
npm install
npm test          # vitest + jsdom
npm run typecheck
npm run size      # bundle size of the public entry point
npm run build     # emits dist/
```

Source layout: `src/core.ts` (reconciler, scheduler, hooks), `src/dom.ts` (DOM props and events),
`src/element.ts` (elements and component wrappers), `src/form.ts` (form actions).
