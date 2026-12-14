# Differences from React

riakuto keeps what React guarantees; when exactly a microtask runs, or how many times a component is rendered, can
differ. These are the differences an application or a library can see.

- **Events are native.** A handler receives the browser's own event, and compat adds what code written for React
  reads of it: `nativeEvent`, `persist()`, `isDefaultPrevented()` and `isPropagationStopped()`. `onChange` fires
  on every edit and `onFocus` and `onBlur` bubble, as in React; other events are the browser's: `onMouseEnter` has
  the entered element as its `target`, `onLoad` does not bubble, and so on. `onMouseEnter` and `onMouseLeave` (and the pointer
  ones) run for the browser's `mouseenter` and `mouseleave`, which it sends along with `mouseover` and `mouseout`.
  A test that dispatches only a `mouseover` or `mouseout` does not run them; React works them out from those. Events of a portal's content still go on
  to the React parent of the portal, as in React.
- **Transitions run in parallel.** Each transition renders on its own lane, so one that is waiting for data does not
  hold back an unrelated one. (React batches all pending transitions together.)
- **Streaming and prerendering send no scripts**, and a page that is streamed is hydrated as it arrives: see
  [Server rendering](server-rendering.md#server-rendering).
- **Server Components** differ in one detail of their server rendering: see
  [Server Components](server-components.md#differences).
- **`<StrictMode>` runs effects again wherever it is.** React 19 only does that when the `<StrictMode>` is at the
  top of what is mounted (a `<StrictMode>` inside of a component that is mounted along with it does nothing for
  effects).
- **A controlled input is put back in a microtask.** When an edit is not taken into the state, riakuto sets the input
  back to its value after the handlers of the event, before the browser shows anything. React does it as the
  dispatch of the event ends, so only code that reads `node.value` right after `dispatchEvent`, or in a later
  listener of the same event, sees the edited text with riakuto.
- **An input keeps working when its `type` changes.** When an `<input>` that was mounted as a text field becomes a
  checkbox or a radio button (or the other way round), riakuto still puts a controlled value back and calls
  `onChange` on every edit. React can miss a later click on it, with no `onChange` and the box left as clicked.
- **Elements have no `ref` field.** React 19 keeps `element.ref` as a deprecated way to read `element.props.ref`;
  read `props.ref`.
- **Iterables are recognized by `Symbol.iterator`.** An object that only has an `"@@iterator"` method, the name
  from before ES2015, is not rendered as a list of children: it is an object, which throws as one.

## Mistakes in props

A development build warns, with React's words, about what React throws for or warns about as a mistake in the
props: children or inner HTML on a void element such as `<input>`, both `children` and
`dangerouslySetInnerHTML`, inner HTML that is not `{ __html }`, children of a `<textarea>`, a boolean
`className`, and an empty `src` or `href`. A production build has no code for these checks, and where React
throws it does what comes of it: `<textarea>{false}</textarea>` is empty where React shows "false". (A boolean
`className` and an empty `src` or `href` are left out, as in React.)

A `style` that is a string, which React throws for, is written as it is (`style="color: red"`), with no warning.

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

## Renderers that libraries bring

Libraries such as React Three Fiber render their part of the page with React's react-reconciler, which they bring
with them. With `react` aliased to `riakuto/compat/renderers` (see
[Libraries that bring a renderer of their own](README.md#libraries-that-bring-a-renderer-of-their-own)), that renderer
works as on React, with two differences:

- **`act` does not run its work.** React's `act` collects what that renderer schedules and runs it before it returns;
  riakuto's `act` runs riakuto's roots only, and that renderer's work runs a moment later on its own scheduler. A
  test waits for it (with `waitFor` of Testing Library, say) where on React `act` was enough.
- **The fibers that `riakuto/compat/its-fine` gives** for the components of the page are riakuto's, shown with the
  fields of React's that its-fine's own functions read: `return`, `child`, `sibling`, `alternate`, `type`,
  `elementType`, `key`, `memoizedProps` and `stateNode` (the DOM node of an element, `{ containerInfo }` for a root
  or a portal). Code that reads other fields of React's fibers through `useFiber` gets `undefined` for them.

## Known gaps

- Legacy context (`contextTypes`, `getChildContext`) and string refs will not be supported: React 19 removed them.
- CommonJS-only dependencies need a bundler that applies aliases to `require()` (Vite's dependency optimizer and
  webpack do). Vitest does not; see `test/ecosystem/shims` for how the test suite handles `use-sync-external-store`.
  Vitest also resolves packages as Node does, which selects the CommonJS build of a package that has both; the
  `browser-conditions` plugin in `vitest.config.ts` makes it resolve them as a bundler for the browser would.
