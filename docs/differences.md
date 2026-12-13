# Differences from React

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
  [Server rendering](server-rendering.md#server-rendering).
- **`<StrictMode>` runs effects again wherever it is.** React 19 only does that when the `<StrictMode>` is at the
  top of what is mounted (a `<StrictMode>` inside of a component that is mounted along with it does nothing for
  effects).

## Errors

- What React adds to the information of `onCaughtError`, the `errorBoundary`, is not there.
- **Component stacks** (the `componentStack` of `componentDidCatch`, of `onCaughtError` and of the `onError` of a
  server render) have React's lines without the `(file:line:column)` that React adds to them. In a production build
  `componentStack` is an empty string.
- Without an `onRecoverableError`, a production build says nothing when hydration renders markup again (React
  reports an error there).

## Activity

Visible content of an `<Activity>` that the server rendered is hydrated together with what is around it. (React
can hydrate each `<Activity>` on its own.)

## View transitions

- A streamed page has no `<ViewTransition>` attributes: they are for React's script, which animates the content of
  a boundary that arrives.
- The types of a transition (`addTransitionType`) go to the next view transition that starts, on whichever root.
  (React keeps them for the next one of the root that the transition updates.)

## The head

- **A stylesheet with a `precedence` is put into the document when it is rendered**, not in the commit, which is how
  it starts to load. React adds a `<link rel="preload" as="style">` at that point, and the stylesheet when it
  commits.
- **Nothing is waited for in `act`**, since a stylesheet does not load in a test environment such as jsdom. (Nor
  does React wait there.) Outside of `act`, such an environment has to dispatch `load` on the `<link>`.
- **A stream needs no script here either**: what is sent late for the head is in the body, where a browser applies a
  stylesheet just as well. Such a stylesheet comes after those of the head in the cascade, whatever its precedence.
  (React sends a script that moves it into the head.)

## Known gaps

- [Server Components](README.md#not-implemented-yet) are not implemented.
- Legacy context (`contextTypes`, `getChildContext`) and string refs will not be supported: React 19 removed them.
- CommonJS-only dependencies need a bundler that applies aliases to `require()` (Vite's dependency optimizer and
  webpack do). Vitest does not; see `test/ecosystem/shims` for how the test suite handles `use-sync-external-store`.
  Vitest also resolves packages as Node does, which selects the CommonJS build of a package that has both; the
  `browser-conditions` plugin in `vitest.config.ts` makes it resolve them as a bundler for the browser would.
