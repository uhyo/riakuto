React, in a fraction of the size. riakuto runs applications and libraries written for React 19, with React's
concurrent rendering, from a package that a bundler cuts down to what the application uses.

<!-- size-chart: the documentation site shows a chart of these, measured when it is built -->

**3.1× smaller than React** with everything included:

| min+gzip | React 19.3 | riakuto |
| --- | --- | --- |
| Everything included (every export of `react`, `react-dom` and `react-dom/client`) | 67.6 KiB | **21.9 KiB** |
| With tree shaking: minimal application (counter: only `createRoot`, `useState` and the JSX runtime) | 67.6 KiB | **11.2 KiB** |

<!-- /size-chart -->

- **Tree-shakeable.** An application gets all of React's `react-dom`, whatever it uses. riakuto is ES modules split
  by feature: hydration, view transitions, portals, class components and the rest stay out of a bundle that does not
  use them, and no development code is ever in a production bundle. See
  [Bundle size and tree shaking](bundle-size.md#bundle-size-and-tree-shaking).
- **React's behaviour.** Concurrent rendering, transitions, Suspense and `use`, actions, `<Activity>`,
  `<ViewTransition>`, streaming server rendering, prerendering and hydration do what they do in React, and
  [Server Components](server-components.md#server-components) run on it with React's own packages for them. The
  test suite runs the same tests on React and on riakuto, a fuzzer compares the two on random programs, and the
  libraries that applications use most are tested in CI. Where riakuto differs, it is on purpose, and
  [listed](differences.md#differences-from-react).
- **Streaming without scripts.** A streamed page puts the content of a Suspense boundary in place with HTML alone,
  so it works with JavaScript turned off and needs no `nonce` for a Content Security Policy. See
  [Streaming](server-rendering.md#streaming).

The sizes are of production bundles made by esbuild (`npm run size`), and riakuto's go through `riakuto/compat`,
as an application written for React does.

# Getting started

```sh
npm install riakuto
```

Alias the React packages to the compat entry points of riakuto, and the application and its libraries run on it:

```ts
// vite.config.ts
export default {
  resolve: {
    alias: [
      { find: /^react\/jsx-(dev-)?runtime$/, replacement: 'riakuto/compat/jsx-runtime' },
      { find: /^react\/compiler-runtime$/, replacement: 'riakuto/compat/compiler-runtime' },
      { find: /^react-dom\/client$/, replacement: 'riakuto/compat/client' },
      { find: /^react-dom\/server$/, replacement: 'riakuto/compat/server' },
      { find: /^react-dom\/static$/, replacement: 'riakuto/compat/static' },
      { find: /^react-dom$/, replacement: 'riakuto/compat/dom' },
      { find: /^react$/, replacement: 'riakuto/compat' },
    ],
  },
}
```

| Import | Alias to |
| --- | --- |
| `react` | `riakuto/compat` |
| `react-dom` | `riakuto/compat/dom` |
| `react-dom/client` | `riakuto/compat/client` |
| `react/jsx-runtime`, `react/jsx-dev-runtime` | `riakuto/compat/jsx-runtime` |
| `react/compiler-runtime` | `riakuto/compat/compiler-runtime` |
| `react-dom/server` | `riakuto/compat/server` |
| `react-dom/static` | `riakuto/compat/static` |
| `react-dom/test-utils` | `riakuto/compat/test-utils` |

Keep `@types/react` (and `@types/react-dom`) for types: the aliases only exist in the bundler, so TypeScript still
resolves `react` to `@types/react`, which is also what the declaration files of every React library import.

Tested in CI against zustand, jotai, Redux Toolkit + react-redux, TanStack Query, SWR, react-router (including the
data router), react-hook-form, react-error-boundary, Radix UI, Emotion, Motion, MobX (mobx-react-lite and
mobx-react), React Three Fiber (with the aliases [below](#libraries-that-bring-a-renderer-of-their-own)), and React
Testing Library with user-event.

**[React Compiler](https://react.dev/learn/react-compiler)** needs nothing more: with its default `target` (React
19), compiled code imports its memo cache from `react/compiler-runtime`, which the alias above sends to riakuto.
Code compiled for React 17 or 18 (`target: '18'`) imports `react-compiler-runtime` instead, a package that keeps its
cache with `useMemo` on any React; it needs no alias of its own.

An application can also be written against riakuto's own entry point, which is a little smaller and leaves out
what is there only for React's sake: see [The core API](core-api.md#the-core-api-riakuto).

## Libraries that bring a renderer of their own

[React Three Fiber](https://r3f.docs.pmnd.rs/) renders its part of the page with React's react-reconciler, which it
brings with it, inside riakuto's root. That renderer uses React's internals, which `riakuto/compat` leaves out so that
other applications don't pay for them. Where a library brings such a renderer, alias `react` to
`riakuto/compat/renderers` instead: it is `riakuto/compat` with those internals, and its hooks serve the components
of that renderer too, as React's do. To carry the contexts, `<StrictMode>` and `<Activity>` above `<Canvas>` into its
tree, React Three Fiber reads React's fibers with [its-fine](https://github.com/pmndrs/its-fine): alias `its-fine`
to `riakuto/compat/its-fine`, which does the same with riakuto's.

```ts
{ find: /^react$/, replacement: 'riakuto/compat/renderers' },
{ find: /^its-fine$/, replacement: 'riakuto/compat/its-fine' },
```

With `riakuto/compat` alone, development says so in the console as such a library is loaded. Without the `its-fine`
alias the rest works, but a context provided above `<Canvas>` is not seen below it, nor are `<StrictMode>` and
`<Activity>`. Together the two add about 1.9 KiB (gzip) to everything included: see
[Bundle size](bundle-size.md). CI runs all of the tests of `riakuto/compat` on `riakuto/compat/renderers` too, checks
that `riakuto/compat/its-fine` exports what its-fine does, and once a week runs the tests of React Three Fiber
against the latest versions of both. See also [Differences from React](differences.md#renderers-that-libraries-bring).
