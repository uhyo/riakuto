# Changelog

Notable changes to riakuto, newest first. Versions follow [Semantic Versioning](https://semver.org/); before 1.0, a
minor version may change the API.

## Unreleased

The first release.

### Added

- The React API in one package, `riakuto`: elements, fragments, keys, portals, `memo`, `lazy`, context, `ref` as a
  prop, and the hooks of React 19, from `useState` to `useEffectEvent`.
- Concurrent rendering: time slicing, interruption, lanes and update rebasing, transitions, `useDeferredValue`.
- Async React: `use`, Suspense, async transitions, `useOptimistic`, `useActionState`, form actions and
  `useFormStatus`.
- `<Activity>`, `<ViewTransition>` with `addTransitionType`, and `<title>`, `<meta>`, `<link>` and stylesheets
  that go into the `<head>`, with `preload`, `preinit` and the like.
- Server rendering from `riakuto/server`: `renderToString`, `renderToStaticMarkup`, streaming, `prerender` and
  `resume`; and `hydrateRoot`, boundary by boundary, also of a page that is still streaming.
- A development build with `<StrictMode>`, warnings and component stacks.
- `riakuto/compiler-runtime`, for code compiled by React Compiler.
- `riakuto/compat`, for libraries written for React: `react`, `react-dom`, `react-dom/client`,
  `react-dom/server` and `react-dom/static` in their place, with class components and React's event objects.
- TypeScript types for every entry point, and the automatic JSX runtime (`"jsxImportSource": "riakuto"`).

### Compatibility

- Checked against React 19.3 by a conformance suite that runs on both, by libraries written for React (Radix,
  React Router, TanStack Query, Redux, MobX, Emotion, Motion and others) through `riakuto/compat`, in jsdom and in
  Chromium, and by a differential fuzzer that renders random programs on both and compares the DOM, the order of
  effects and lifecycles, server rendering and hydration.

### Differences from React

- Error boundaries are a component, `<ErrorBoundary>`, in the core.
- Event handlers receive the browser's own events.
- Each transition renders on its own lane, so one that waits for data does not hold back another.
- An `<input>` whose type changes between a checkbox and a text field after mount keeps answering edits, where
  React stops seeing them (#46).
- When something in a `<Suspense>` boundary suspends and something after it throws, riakuto finds the error before
  it commits, so it goes straight to the error boundary's fallback without showing the Suspense fallback first, and
  when hydrating it does not tell `onRecoverableError` about that boundary. The other differences the fuzzer knows
  of are listed, with reasons, in `test/fuzz/known.ts`.
- Server Components are not implemented.
