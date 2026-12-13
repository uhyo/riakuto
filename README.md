# riakuto

React, in a fraction of the size. riakuto runs applications and libraries written for React 19, with React's
concurrent rendering, from a package that a bundler cuts down to what the application uses.

<!-- size-chart: the documentation site shows a chart of these, measured when it is built -->

| min+gzip | React 19.3 | riakuto |
| --- | --- | --- |
| Everything included (every export of `react`, `react-dom` and `react-dom/client`) | 67.6 KiB | **18.0 KiB** |
| A counter (only `createRoot`, `useState` and the JSX runtime) | 67.6 KiB | **10.0 KiB** |

<!-- /size-chart -->

- **Tree-shakeable.** An application gets all of React's `react-dom`, whatever it uses. riakuto is ES modules split
  by feature: hydration, view transitions, portals, class components and the rest stay out of a bundle that does not
  use them, and no development code is ever in a production bundle. See
  [Bundle size and tree shaking](#bundle-size-and-tree-shaking).
- **React's behaviour.** Concurrent rendering, transitions, Suspense and `use`, actions, `<Activity>`,
  `<ViewTransition>`, streaming server rendering, prerendering and hydration do what they do in React. The test suite
  runs the same tests on React and on riakuto, a fuzzer compares the two on random programs, and the libraries that
  applications use most are tested in CI. Where riakuto differs, it is on purpose, and
  [listed](#differences-from-react).
- **Streaming without scripts.** A streamed page puts the content of a Suspense boundary in place with HTML alone,
  so it works with JavaScript turned off and needs no `nonce` for a Content Security Policy. See
  [Streaming](#streaming).

The sizes are of production bundles made by esbuild (`npm run size`), and riakuto's go through `riakuto/compat`,
as an application written for React does.

## Getting started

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
mobx-react), and React Testing Library with user-event.

**[React Compiler](https://react.dev/learn/react-compiler)** needs nothing more: with its default `target` (React
19), compiled code imports its memo cache from `react/compiler-runtime`, which the alias above sends to riakuto.
Code compiled for React 17 or 18 (`target: '18'`) imports `react-compiler-runtime` instead, a package that keeps its
cache with `useMemo` on any React; it needs no alias of its own.

An application can also be written against riakuto's own entry point, which is a little smaller and leaves out
what is there only for React's sake: see [The core API](#the-core-api-riakuto).

## Bundle size and tree shaking

An application pays for what it imports. React is the same 67.6 KiB min+gzip whatever an application uses of it;
riakuto starts at 10.0 KiB for a counter, and each feature adds its own code when the application uses it:

| A counter, and | min+gzip |
| --- | --- |
| nothing else | 10.0 KiB |
| Suspense and `use` | 10.1 KiB |
| `createPortal` | 10.3 KiB |
| a class component | 11.6 KiB |
| `hydrateRoot` | 11.7 KiB |
| `<ViewTransition>` | 11.9 KiB |
| everything in `riakuto/compat` | 18.0 KiB |

What keeps it that way:

- **What only some applications use is a module of its own**, which the bundle has when the application imports
  it: `hydrateRoot`, `<ViewTransition>`, what `createPortal` needs of the events, what `useFormStatus` needs of a
  form, and the code of `lazy` and `memo`.
- **Class components** are rendered by code that compat installs when `Component` or `PureComponent` is imported,
  by the application or by a library. An application whose components are all functions is without it.
- **No development code in production.** Warnings, component stacks and what `<StrictMode>` does are behind
  `process.env.NODE_ENV !== 'production'`, which the bundler replaces, so a minifier removes them. `npm run
  size:check` fails if a byte of them is in a production bundle. Where nothing replaces the expression and there is
  no `process` (a browser without a bundler), the build is a production build.
- **The package has no side effects** for a bundler to keep, except two modules of compat that set something up
  when they are loaded: the event extras, and `riakuto/compat/external-classes` (`"sideEffects"` in
  `package.json`).
- **Each size has a budget** that CI checks, so a change that makes an application pay for what it does not use
  fails.

To keep a bundle small:

- **Use named imports** like `import { useState } from 'react'`, and the automatic JSX runtime. A default import
  (`import React from 'react'`) can keep the whole namespace in the bundle.
- **A class that bypasses the alias**, for example because a dependency bundles its own React, is not seen by
  compat. First try to make it use the same alias as the application. Otherwise, install the class renderer
  explicitly, by importing this module once before rendering (including in the server's entry point, if there is
  one):

```ts
import 'riakuto/compat/external-classes'
```

This recognizes classes marked with `isReactComponent`. Classes that use the updater of another copy of React may
still fail to apply `setState` or `forceUpdate`. A class that gets neither makes a development build throw an error
that names the class and this module.

## Differences from React

riakuto keeps what React guarantees; when exactly a microtask runs, or how many times a component is rendered, can
differ. These are the differences an application or a library can see.

- **Events are native.** A handler receives the browser's own event, and compat adds what code written for React
  reads of it: `nativeEvent`, `persist()`, `isDefaultPrevented()` and `isPropagationStopped()`. `onChange` fires
  on every edit and `onFocus` and `onBlur` bubble, as in React; other events are the browser's: `onMouseEnter` has
  the entered element as its `target`, `onLoad` does not bubble, and so on. Events of a portal's content still go on
  to the React parent of the portal, as in React.
- **Transitions run in parallel.** Each transition renders on its own lane, so one that is waiting for data does not
  hold back an unrelated one. (React batches all pending transitions together.)
- **Streaming and prerendering send no scripts**, and a page that is streamed is hydrated as it arrives: see
  [Server rendering](#server-rendering).
- **`<StrictMode>` runs effects again wherever it is.** React 19 only does that when the `<StrictMode>` is at the
  top of what is mounted (a `<StrictMode>` inside of a component that is mounted along with it does nothing for
  effects).

### Errors

- What React adds to the information of `onCaughtError`, the `errorBoundary`, is not there.
- **Component stacks** (the `componentStack` of `componentDidCatch`, of `onCaughtError` and of the `onError` of a
  server render) have React's lines without the `(file:line:column)` that React adds to them. In a production build
  `componentStack` is an empty string.
- Without an `onRecoverableError`, a production build says nothing when hydration renders markup again (React
  reports an error there).

### Activity

Visible content of an `<Activity>` that the server rendered is hydrated together with what is around it. (React
can hydrate each `<Activity>` on its own.)

### View transitions

- A streamed page has no `<ViewTransition>` attributes: they are for React's script, which animates the content of
  a boundary that arrives.
- The types of a transition (`addTransitionType`) go to the next view transition that starts, on whichever root.
  (React keeps them for the next one of the root that the transition updates.)

### The head

- **A stylesheet with a `precedence` is put into the document when it is rendered**, not in the commit, which is how
  it starts to load. React adds a `<link rel="preload" as="style">` at that point, and the stylesheet when it
  commits.
- **Nothing is waited for in `act`**, since a stylesheet does not load in a test environment such as jsdom. (Nor
  does React wait there.) Outside of `act`, such an environment has to dispatch `load` on the `<link>`.
- **A stream needs no script here either**: what is sent late for the head is in the body, where a browser applies a
  stylesheet just as well. Such a stylesheet comes after those of the head in the cascade, whatever its precedence.
  (React sends a script that moves it into the head.)

### Known gaps

- [Server Components](#not-implemented-yet) are not implemented.
- Legacy context (`contextTypes`, `getChildContext`) and string refs will not be supported: React 19 removed them.
- CommonJS-only dependencies need a bundler that applies aliases to `require()` (Vite's dependency optimizer and
  webpack do). Vitest does not; see `test/ecosystem/shims` for how the test suite handles `use-sync-external-store`.
  Vitest also resolves packages as Node does, which selects the CommonJS build of a package that has both; the
  `browser-conditions` plugin in `vitest.config.ts` makes it resolve them as a bundler for the browser would.

## Server rendering

`react-dom/server` and `react-dom/static` work through their aliases, and write the markup that React writes. What
differs is how a page that is not ready at once gets the rest of its content: riakuto sends HTML for it, where React
sends scripts.

- **`react-dom/server`** has `renderToString`, `renderToStaticMarkup`, `renderToReadableStream`,
  `renderToPipeableStream`, `resume`, `resumeToPipeableStream` and `version`. `renderToPipeableStream` loads no
  module of Node, so one alias serves every runtime (React has a different build of `react-dom/server` for each).
  The options `progressiveChunkSize`, `onHeaders`, `onPostpone` and `formState` are ignored.
- **`react-dom/static`** has `prerender`, `resumeAndPrerender`, `prerenderToNodeStream`,
  `resumeAndPrerenderToNodeStream` and `version`. The last two take `stream` from Node itself when they are called,
  so they need Node 20.16 or later, and the alias can still be bundled for any runtime.
- **A form submitted before hydration is lost.** A `<form action={fn}>` is written with the address that React
  writes, which only throws, so that the browser does not send the form anywhere. React also sends a script that
  keeps such a submit and runs the action after hydrating; riakuto sends no script.

### Streaming

React sends the content of a boundary that was not ready in a hidden element, with an inline script that moves it.
riakuto uses [Declarative Partial Updates](https://developer.chrome.com/docs/web-platform/declarative-partial-updates),
which are part of HTML: the fallback is sent between two processing instructions, and the content in a
`<template for>` that the HTML parser of the browser puts in their place.

```html
<main><h1>Title</h1><?start name="B:0"><i>Loading…</i><?end></main>
<!-- later, in the same response -->
<template for="B:0"><!--$--><p>The content</p><!--/$--></template>
```

So a streamed page works with JavaScript turned off, and needs no `nonce` for a Content Security Policy.

- **Browser support.** Chrome and Edge 150 or later. Firefox and Safari have not shipped it yet (both are in
  favour); there, the fallbacks stay until `hydrateRoot` renders their content, or load the
  [`template-for-polyfill`](https://github.com/GoogleChromeLabs/template-for-polyfill) in the `<head>`. To send a
  complete page with no fallbacks instead (to a crawler, say), wait for `allReady` before the stream is read.
- **Where the stream goes.** A template finds its fallback among the descendants of its own parent element. Render
  the whole document (`<html>`), or put the stream inside one element, such as `<div id="root">`.
- **Where a boundary is not streamed.** The content of a template is parsed as HTML, so a boundary inside `<svg>`
  (outside of `<foreignObject>`), `<math>`, `<title>`, `<script>` or `<style>` is only content that the boundary
  around it, or the shell, waits for.
- **`identifierPrefix`** starts the names of the boundaries (`B:0`, `B:1`, …), which have to be unique in the
  document. Use it when one document gets more than one stream.

### Prerendering

React sends what was ready of a postponed boundary hidden in the prelude, and moves it into place with a script.
riakuto keeps it in `postponed`, and `resume` sends it in the boundary's template, so that the page needs no script.
What is rendered, and when, is the same.

- The prelude of a prerender that was aborted is a whole document, with its closing `</body></html>`: the templates
  of `resume` come after it, and a browser parses them into the `<body>`.
- **Across versions.** `postponed` is read only by the version of riakuto that wrote it.
- React 19.3's `resumeAndPrerender` throws when it is aborted a second time (its canary postpones again, as riakuto
  does).

### Hydration

- **A page can be hydrated while it is streaming.** A boundary whose content has not arrived keeps its fallback, and
  is hydrated when the parser has put the content in place. What has still not arrived when the document has loaded
  is rendered by the client: a stream that was aborted, or a browser without Declarative Partial Updates. A
  `<script type="module">` runs when the document has loaded; add `async` to hydrate earlier.
- **Events from before an element was hydrated are not replayed.** (React replays some of them, such as a
  `mouseover`, for a boundary that it hydrates later.)
- **In a `Document` container, markup that differs is mended in place**, since a document cannot be rendered again:
  a text that differs is replaced, an element that is missing is built, and what the client does not render is
  removed.
- **`useSyncExternalStore` without a `getServerSnapshot`** uses `getSnapshot` when hydrating. (React renders the
  boundary again on the client, which comes to the same.)

## The core API: `riakuto`

`riakuto/compat` is riakuto with what code written for React expects of it. An application written for riakuto can
import `riakuto` itself, which is a little smaller (a counter is 9.7 KiB, everything 16.2 KiB) and leaves out what is
there only for React's sake:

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

### TypeScript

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

## Not implemented yet

- Server Components

## Development

```sh
npm install
npm test            # all three test projects (see below)
npm run typecheck   # also runs the type tests (see below)
npm run build       # emits dist/
npm run size:check  # builds dist/ and checks gzip budgets
npm run smoke       # bundles an app against dist/ with react aliased to riakuto/compat
npm run test:dist   # builds dist/, loads it in Node and runs the compat suites on it
npm run test:browser  # real clicks, typing and a streamed page in Chromium (once: npx playwright install chromium)
```

### Documentation site

`site/` is the documentation site and its playground, built with riakuto itself. Its pages are this README,
split at its `##` headings (`site/scripts/pages.mjs` says which heading goes to which page, and the build fails on
a heading that no page lists), rendered to HTML by riakuto's `renderToString` at build time. The playground's
editor is a riakuto app that hydrates the page; it compiles the program in the browser with
[Sucrase](https://github.com/alangpierce/sucrase) and runs it in a sandboxed iframe that loads `dist/` as it is,
through an import map (`react` and `react-dom` go to `riakuto/compat`). The chart of sizes on the first page,
which takes the place of the table at the top of this README, and the picture that a link to the site is shown
with (`og.png`, drawn by [resvg](https://github.com/thx/resvg-js)) are measured when the site is built, with the
programs of `scripts/bundles.mjs` that `npm run size` measures too.

```sh
cd site
npm ci
npm run build     # builds dist/, then the site into site/out (SITE_BASE=/riakuto/ for a project page)
npm run preview   # serves site/out
npm test          # checks the links, then the playground in Chromium (SKIP_BROWSER=1 for the links only)
```

`.github/workflows/pages.yml` builds it with `SITE_BASE=/riakuto/` on every push to `master` and publishes it to
GitHub Pages, at <https://uhyo.github.io/riakuto/>.

### Bundle size

`npm run size` builds the package and measures production ESM bundles with esbuild. Alongside the full
entry points it measures a counter using named imports, both through the core API and through compat.
The server counter has a looser budget to catch accidental inclusion of the client renderer.
Last, with no budget, it measures React itself and what each feature adds to the compat counter: these are
the numbers that [Bundle size and tree shaking](#bundle-size-and-tree-shaking) and the top of this README quote,
so update them there when they move.

An application pays for what it imports. What only some applications use is kept out of the modules that
every application loads, and the counter has a budget so that it stays there:

- `hydrateRoot` and `<ViewTransition>` are modules of their own (`src/hydrate.ts`, `src/transition.ts`).
- What a portal needs of the events (`src/portal.ts`) comes with `createPortal`, and what keeps the status of a
  form (`src/form.ts`) with `useFormStatus`. Each tells the reconciler and the DOM host that it is there when it
  is first called, through `S` in `src/dom.ts`.
- `lazy` and `memo` put the code that reads a lazy component, and that compares the props of a memo component,
  on what they return (`src/element.ts`). The reconciler calls it there and has none of its own.

Development code is behind `DEV && process.env.NODE_ENV !== 'production'`, with `DEV` a copy of the flag that
each module makes for itself (`const DEV = DEV_`, see `src/env.ts`): a bundler removes all of such a guard only
when the flag is a variable of the module that has the guard.

The package build uses `scripts/mangle.mjs` to shorten private fields marked with a trailing underscore:
those of a fiber, of a root, and of the `Hydration` interface. Each kind of object has its own short names,
which are checked not to collide within the kind. Keep the mapping consistent across all modules that read
them. Public properties and application code are outside this transformation. `npm run test:dist` runs the
compat suites on the built package, so a field that the mapping misses or makes collide shows up there.

`dist/` is plain ES modules that Node loads as they are, with no bundler. For that, relative imports in `src/`
name the file they import with a `.js` extension (`from './core.js'`), which TypeScript and Vite resolve to the
`.ts` file and leave as written in `dist/`. `npm run test:dist` first checks this: `scripts/node.mjs` imports every
entry of `exports` in Node and renders with the server entries, and `test/types/node` is checked with
`"module": "nodenext"`, as an application that Node resolves sees the declarations.

### Benchmarks

`bench/keyed/riakuto` is an entry for [js-framework-benchmark](https://github.com/krausest/js-framework-benchmark)
in that project's layout: the keyed table app, written against riakuto's own API, and the same program as its
`react-hooks` entry. `npm run bench` builds it three times, on riakuto, on riakuto/compat and on React, and runs
the benchmark's operations on each in Chromium (creating, replacing, updating, selecting, swapping, removing,
appending and clearing rows), with the benchmark's warm-up clicks before each one. An operation is timed from
the click until the DOM shows its result and the page has been laid out; painting is left out, so the times are
lower than the benchmark's own. The median of `BENCH_RUNS` runs (10 by default) is printed for each, with
riakuto's time divided by React's. CI runs it and puts the table in the run's summary.

`npm run bench:check`, which CI runs, also fails when riakuto's time for an operation is more than React's times
1.3 times the ratio in `bench/baseline.json`, plus 1 ms for operations that take only a few. Comparing with React
measured in the same run keeps the check from depending on how fast the machine is. The baseline comes from CI;
change it in the same change that moves it.

### Tests

`npm test` runs three Vitest projects:

- **unit** (`test/*.test.tsx`): tests of riakuto's own API.
- **react** and **compat** (`test/conformance`, `test/ecosystem`): the same files, written against the React API,
  run once on real React and once with `react` aliased to `riakuto/compat`. The React run proves that a test
  describes React's actual behaviour; the compat run proves riakuto matches it. `npm run test:compat` and
  `npm run test:react` run one side only.
  `test/conformance/compiler.test.tsx` is compiled by React Compiler before it runs, so that its components
  memoize as compiled code does.

`npm run test:browser` runs `test/browser/app.tsx` in Chromium, again on both React and riakuto/compat, for what
jsdom cannot show: a browser runs microtasks between the listeners of one event (which is what update batching has
to get right), it moves the caret when a value is written, and it has view transitions, which a `<ViewTransition>`
has to start and to leave no trace of. It then streams `test/fixtures/stream-page.tsx` to
Chromium over HTTP, one Suspense boundary at a time, and checks the document in between and at the end, where it
must be the one that the browser builds from the same page sent complete. Last, the page gets a script that
hydrates it, while it is streaming and after it has loaded: the client has to take over every node, and build none.

`npm run test:fuzz` runs the differential fuzzer of `test/fuzz`, outside `npm test`. It loads React and
riakuto/compat side by side, generates random trees of elements with [fast-check](https://fast-check.dev/) (keyed
lists that move, insert and remove items, components that change type, props and styles that change, effects,
lifecycles, context, `memo`, form controls, state and class state, transitions and deferred values, an external
store, Suspense with `use`, error boundaries, portals and `<Activity>`) and renders each one step after step on
both: on its own, in transitions, in a `<StrictMode>`, and hydrated from the server's HTML. The DOM after each step
(and after what suspended has its data), with the identity of every node, the order of effects, refs and
lifecycles, the click, change and focus handlers that run, and for server rendering the HTML and what hydration
does with it must be the same. A difference is shrunk to a small program, printed as JSX. Differences that are
already known are listed in `test/fuzz/known.ts`, and are not generated or compared unless `FUZZ_KNOWN=1`;
`FUZZ_RUNS`, `FUZZ_SEED`, `FUZZ_STEPS` and `FUZZ_DEPTH` tune a run, and `FUZZ_DIST=1` fuzzes the package as built in
`dist/` (run `npm run build` first).

Types are tested by `npm run typecheck`, in `test/types`:

- `api.tsx`, `jsx.tsx`, `custom-elements.tsx`: assertions about riakuto's own types, with `@ts-expect-error` for
  what must not compile.
- `react-parity.ts`: riakuto's JSX tables against the installed `@types/react`. Same elements, and every prop React
  accepts is accepted by riakuto unless the file lists it as deliberately unsupported.
- `portable/app.tsx`: an application written against `@types/react`, checked once as is and once with `react`
  resolved to riakuto. Like the conformance suite, the first run proves the file is valid React and the second that
  riakuto accepts it unchanged.

When riakuto knowingly differs, write the test with `knownGap(...)` from `test/conformance/util.tsx`: it must pass
on React and fail on riakuto, so closing the gap turns the suite red until the marker is removed.

Source layout: `src/core.ts` (reconciler, scheduler, hooks), `src/dom.ts` (DOM props and events),
`src/element.ts` (elements and component wrappers), `src/portal.ts` (`createPortal`, and the events of a portal), `src/form.ts` (`useFormStatus`; the action of a form is run by the reconciler), `src/resource.ts` (`preload` and the like; what goes into the head is in `src/dom.ts`), `src/server.ts` (`renderToString`, `renderToStaticMarkup`, `renderToReadableStream`), `src/hydrate.ts` (`hydrateRoot`: the reconciler
asks it for the nodes of the server's markup, through the `Hydration` interface in `src/core.ts`), `src/transition.ts`
(`<ViewTransition>`: it is given the commits that are not urgent, and makes them in a view transition), `src/types.ts` (public types of the
core API), `src/dom-types.ts` (JSX elements, attributes and events), `src/compat/` (the React aliases
and the class component shim).

### Releasing

`.github/workflows/release.yml` publishes to npm when a tag `v<version>` is pushed. It checks that the tag,
`package.json` and `CHANGELOG.md` agree (`scripts/release-check.mjs`), runs the checks that CI runs, publishes (a
version like `0.1.0-beta.1` goes to npm's `next` tag) and makes a GitHub release with the version's changelog
section. It publishes by npm's trusted publishing, with provenance, so no npm token is kept. If npm already has the
version, it skips publishing and still makes the GitHub release.

To release a version:

1. Rename the `## Unreleased` section of `CHANGELOG.md` to the version and its date (`## 0.2.0 - 2027-02-01`)
   and commit it.
2. Run `npm version 0.2.0`, which commits the version and tags it `v0.2.0`, then push the commit and the tag
   (`git push --follow-tags`).

The first version is published by hand, because npm can only set up trusted publishing for a package that it
already has:

1. Rename `## Unreleased` and commit it as above, and run `npm version 0.1.0`, but don't push yet.
2. Run `node scripts/release-check.mjs v0.1.0` and the checks (`npm run typecheck && npm test && npm run size:check
   && npm run test:dist`), then `npm publish` (signed in to npm; `prepack` builds `dist/`). A version published from
   a computer has no provenance.
3. Push the commit and the tag (`git push --follow-tags`). The workflow runs the checks, sees that npm has the
   version and makes the GitHub release.

Then set up trusted publishing for the next version. On npmjs.com, under the package's Settings, Trusted
publishing, add GitHub Actions with the user `uhyo`, the repository `riakuto`, the workflow `release.yml` and the
environment `npm`, and allow `npm publish`; a new setting allows only `npm stage publish` unless that is chosen. A
new setting expires if it hasn't published within 2 days, so add it when the next version is ready to tag. Once
the workflow has published, "Require two-factor authentication and disallow tokens" under Settings, Publishing
access turns off publishing with tokens; trusted publishing keeps working.
