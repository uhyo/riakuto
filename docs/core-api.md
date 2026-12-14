# The core API: `riakuto`

`riakuto/compat` is riakuto with what code written for React expects of it. An application written for riakuto can
import `riakuto` itself, which is a little smaller (a minimal application, a counter, is 10.9 KiB, and everything
19.8 KiB) and leaves out what is there only for React's sake:

```tsx
import { createRoot, Suspense, useDeferredValue, useState } from 'riakuto'

function App() {
  const [query, setQuery] = useState('')
  const deferredQuery = useDeferredValue(query)
  return (
    <>
      <input value={query} onChange={(e) => setQuery(e.currentTarget.value)} />
      <Suspense fallback="Loading…">
        <Results query={deferredQuery} dim={query !== deferredQuery} />
      </Suspense>
    </>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
```

- **One entry point.** Everything is exported from `riakuto` (no `react-dom` split), except the server renderer,
  which is `riakuto/server`. Use it with the automatic JSX runtime: `"jsx": "react-jsx", "jsxImportSource":
  "riakuto"`. Code compiled by React Compiler imports `react/compiler-runtime`; alias that to
  `riakuto/compiler-runtime`.
- **No legacy.** No class components, no string refs.
- **Error boundaries are a component**, since there are no classes:
  `<ErrorBoundary fallback={(error, reset, info) => …} onError={(error, info) => …}>`. `info.componentStack` says
  where the error was thrown.
- **Events are the browser's**, without the extras of compat (`nativeEvent`, `persist()`, `isDefaultPrevented()`).

## TypeScript

`riakuto` ships its own types; do not install `@types/react` for an application written against it. With
`"jsxImportSource": "riakuto"`, JSX is fully checked: elements, attributes, event handlers, `style`, refs and
children.

The type names are React's (`ReactNode`, `FC`, `ComponentProps`, `Ref`, `CSSProperties`, `HTMLAttributes`,
`ChangeEvent`, `MouseEventHandler`, …), all exported from `riakuto`, so code written against `@types/react` usually
compiles after changing the import. What differs follows from the differences above:

- **Events are native.** `MouseEvent<T>` and the other event types are the browser's event with `currentTarget`
  narrowed to the element, so everything a DOM event has is there and `nativeEvent`, `persist()` and
  `isDefaultPrevented()` are not.
- **No class types** (`Component`, `ComponentClass`, lifecycles). `ComponentType<P>` is `FunctionComponent<P>`.
- **`CSSProperties` comes from the DOM types** of your TypeScript version rather than from `csstype`: property names
  are checked, values are `string | number`, and `--custom` properties are allowed.

Custom elements are declared by augmenting `JSX.IntrinsicElements`:

```ts
declare module 'riakuto' {
  namespace JSX {
    interface IntrinsicElements {
      'my-counter': HTMLAttributes<HTMLElement> & RefAttributes<HTMLElement> & { step?: number }
    }
  }
}
```
