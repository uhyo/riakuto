# Changelog

Notable changes to riakuto, newest first. Versions follow [Semantic Versioning](https://semver.org/); before 1.0, a
minor version may change the API.

## Unreleased

### Fixed

- An update that no event made (a timer, a network response) waits for the transition that is being rendered, as in
  React, instead of making it start again from the top. A transition is rendered again only for an update of an event.

### Changed

- A transition that an update of an event interrupts while it is being rendered is rendered again, as before, but the
  components that nothing has changed for since (the same props and contexts, and no update) are not called again:
  what they gave in the interrupted render is taken. The same holds when a transition that suspended is rendered again.
- When one of many siblings is updated (a row of a long list), the siblings that have nothing to do are passed over
  instead of being worked on one by one: updating one row of 10,000 takes about half the time it did.

## 0.5.0 - 2026-12-18

### Fixed

Differences from React that React's own tests found:

- `forwardRef` passes its render function the props without `ref`, as React 19 does, so spreading them puts no ref on
  another element ([#120](https://github.com/uhyo/riakuto/issues/120)).
- A `key` in the props object of `jsx()`, as in `<Row {...item} />` with a key in `item`, is the element's key and not
  a prop, as in React; development warns about it as React does ([#121](https://github.com/uhyo/riakuto/issues/121)).
- `cloneElement` keeps the key and the ref when they are given as `undefined`, and takes a `null` key as `'null'`, as
  React does ([#122](https://github.com/uhyo/riakuto/issues/122)).
- `this.context` of a class without a context (`contextType` missing, `null` or not a context) is an empty object, as
  in React, instead of `undefined` ([#123](https://github.com/uhyo/riakuto/issues/123)).
- A `formAction` of the button that is an address, also a `formaction` attribute written in HTML, is where the form
  goes when the form's `action` is a function, as in React; the function is not called
  ([#124](https://github.com/uhyo/riakuto/issues/124)).
- A queued action of `useActionState` runs the action function of the render it was dispatched after, not the newest
  one ([#125](https://github.com/uhyo/riakuto/issues/125)).
- An attribute name that the DOM does not take (from spreading an object with any keys) is left out, as in React,
  instead of throwing and unmounting the root; development warns about it
  ([#127](https://github.com/uhyo/riakuto/issues/127)).
- The handlers of a tree that was unmounted are not called, also in an event that was on its way when it was
  unmounted ([#128](https://github.com/uhyo/riakuto/issues/128)).
- Hydration takes text with `\r`, `\r\n` or `\0`, which the HTML parser changes, as the same text, as React does,
  instead of rendering it again ([#130](https://github.com/uhyo/riakuto/issues/130)).
- A `lazy` component whose thenable resolves inside `then` renders at once instead of throwing `undefined`
  ([#131](https://github.com/uhyo/riakuto/issues/131)).
- On the server, `use` in a lazy component that suspended while it loaded reads its own promise, not the previous
  component's ([#133](https://github.com/uhyo/riakuto/issues/133)).
- The server leaves `<title>`, `<meta>`, stylesheets with `precedence` and async scripts inside `<noscript>` where they
  are, as React does, instead of putting them in the head ([#137](https://github.com/uhyo/riakuto/issues/137)).
- `suppressHydrationWarning` also covers a text that the server did not render: it stays out until it changes, as in
  React, and no error is reported ([#138](https://github.com/uhyo/riakuto/issues/138)).
- `useFormStatus` is pending while a transition that the form's `onSubmit` started after `preventDefault()` runs, as in
  React ([#126](https://github.com/uhyo/riakuto/issues/126)).
- `onChange` is called only when the control's value changed since the last event, as in React, also for an `input`
  event that the page dispatches itself ([#129](https://github.com/uhyo/riakuto/issues/129)).
- The focused element keeps its focus and its text selection when a commit moves it
  ([#132](https://github.com/uhyo/riakuto/issues/132)).
- On the server, a fallback that suspends is given up once its boundary's content is ready, so the stream ends and
  `allReady` resolves, as in React ([#134](https://github.com/uhyo/riakuto/issues/134)).
- A Suspense boundary that is not hydrated yet and gets new props is hydrated with its old props first, as in React,
  and shows its fallback when it still suspends; a new context value still has the client render it
  ([#135](https://github.com/uhyo/riakuto/issues/135)).
- An error in the first render of a root that does not hydrate (as after a hydration error) renders the whole root on
  the client, as in React, instead of reaching the nearest error boundary
  ([#136](https://github.com/uhyo/riakuto/issues/136)).
- On the server, a tree deeper than the stack has room for is streamed in parts, as in React, instead of failing
  ([#139](https://github.com/uhyo/riakuto/issues/139)).
- Hydrating the document's head, a `<link>` or an async `<script>` of a component takes its own node, not a stylesheet
  with `precedence` or a different link or script, so unmounting it removes the right one
  ([#141](https://github.com/uhyo/riakuto/issues/141)).

Everything in `riakuto/compat` is about 570 bytes (gzip) more (21.9 KiB), and a minimal application about 400 more
(11.2 KiB).

## 0.4.0 - 2026-12-15

### Added

- `riakuto/compat/renderers`, for libraries that bring a renderer of their own (React's react-reconciler), such as
  React Three Fiber: alias `react` to it instead of `riakuto/compat`, and their renderer works inside riakuto's root.
  It is `riakuto/compat` with React's shared internals that such a renderer uses; its hooks serve the components that
  the renderer renders, its `startTransition` and `useTransition` start transitions that the renderer sees as such, a
  context has the fields that it reads, and a class component that it renders can set its state.
  `riakuto/compat/its-fine` takes the place of its-fine, with which such libraries carry the contexts,
  `<StrictMode>` and `<Activity>` above them into their tree: alias `its-fine` to it. With `riakuto/compat`,
  development says in the console which alias to use when such a library is loaded. See
  [React Three Fiber](https://uhyo.github.io/riakuto/react-three-fiber/).
  `riakuto/compat` is the same size as before; everything in `riakuto/compat/renderers` and `riakuto/compat/its-fine`
  is about 1.9 KiB (gzip) more than everything in `riakuto/compat`. In development, `act` runs the work that
  such a renderer schedules inside it, as React's does, so a test waits for it no more than on React.

### Changed

- In development, `act` is React's in what it says and throws: in a test (`IS_REACT_ACT_ENVIRONMENT`), an update
  outside of `act` warns that it "was not wrapped in act(...)", as does a promise that a render waits for settling
  there; and an error that nothing catches in `act` is thrown by `act` (several as an `AggregateError`), in place of
  telling `onUncaughtError` or reporting it. A test that expected the root to be told of such an error renders it
  outside of `act`. Production builds are the same size.
- An awaited `act` ends as React's does, after a macrotask (setImmediate, or a message where there is none) rather
  than a timer: a timer that its callback sets to run at once (`setTimeout(fn)`) runs after it, outside of `act`, as on
  React. A test that relied on `act` waiting for such a timer awaits it inside `act`, as on React. Applications are the
  same size; everything in `riakuto/compat` is about 20 bytes (gzip) more.
- The published files are smaller in a bundle, with the same code in them: the build chooses the letters of the
  private fields, the order of the declarations in a module, of the methods of a class and of the alternatives of a
  regular expression that compress best, and writes a module's functions as arrow functions. Everything in
  `riakuto/compat` is about 560 bytes (gzip) less (21.4 KiB, from 21.9), and a minimal application about 390 less
  (10.8 KiB, from 11.2). Nothing behaves differently.

## 0.3.0 - 2026-12-14

### Added

- React Server Components, with React's own `react-server-dom-*` packages and the frameworks built on them, such as
  `@vitejs/plugin-rsc`: entries for the `react-server` condition (`cache`, `cacheSignal`, `use`, `useId`, the
  resource hints and the rest of what React has there), what Flight's client reads of `react` and `react-dom`, Server
  Actions written as React writes them so that the browser can send a form before hydration, and `formState` in
  `renderToReadableStream`, `renderToPipeableStream` and `hydrateRoot` for `useActionState`. What a Server Component
  preloads after it has awaited goes into the page that reads it, also when several pages stream at once (with
  `AsyncLocalStorage`, as React). Nothing has to be turned on; about 50 bytes (gzip) more for the counter. See
  [Server Components](https://uhyo.github.io/riakuto/server-components/).
- Examples of Server Components in the repository, with `@vitejs/plugin-rsc`, Waku and React Router, which CI builds
  and tries in Chromium: see [examples](https://github.com/uhyo/riakuto/tree/master/examples).

### Fixed

- `lazy` has React's shape (`_payload` and `_init`), and a lazy can be a child, as in React. A lazy type is the same
  as the type it resolves to, so a component keeps its state when another lazy of it takes its place.
- `use` and a thenable child listen to a thenable whose `status` is one they do not know, as React does, and read it
  when that settles it at once: a payload of Server Components that has arrived is rendered without its fallback.
- Hydration leaves alone an `<input type="hidden">` of the server that the client does not render, as React does,
  and a development build does not compare `action`, `formAction` and the attributes that go with them when the prop
  is a function.
- `memo` takes any type of element, as React does: a context, a host element such as `'div'`, `forwardRef` or a
  class. It threw on the server and never finished on the client with one that is not a function component, which
  Waku uses (`memo(ChildrenContext)`) ([#110](https://github.com/uhyo/riakuto/issues/110)).
- On the server, a component that suspended is rendered again with the thenables of its last try, as in React: `use`
  at the same place reads the one that has settled, so a component that makes its promise in render (React Router's
  RSC server rendering does) finishes ([#111](https://github.com/uhyo/riakuto/issues/111)).

## 0.2.0 - 2026-12-14

### Fixed

- An error thrown by a ref callback or its cleanup goes to the nearest error boundary, as in React, instead of
  stopping every root on the page; a ref that is neither a function nor an object is an error of the render
  ([#78](https://github.com/uhyo/riakuto/issues/78)).
- `javascript:` addresses in `href`, `src`, `action`, `formAction` and `xlinkHref` are replaced with one that only
  throws, as React does, on the client and on the server ([#79](https://github.com/uhyo/riakuto/issues/79)).
- An infinite loop of updates in `componentDidUpdate` or a layout effect throws "Maximum update depth exceeded"
  after 50 nested commits, as in React, instead of hanging ([#80](https://github.com/uhyo/riakuto/issues/80)).
- A symbol as the value of an attribute leaves it out, and as the value of a form control is an empty string,
  instead of throwing ([#81](https://github.com/uhyo/riakuto/issues/81)).
- Events that do not bubble in the DOM (`invalid`, `toggle`, `close`, `cancel`, `load`, `error` and the media
  events) reach the handlers of the parents, as in React; `scroll` still does not
  ([#82](https://github.com/uhyo/riakuto/issues/82)).
- A `<select multiple>` or a `<select>` with a `size` above 1 has no option selected by default, as in React
  ([#84](https://github.com/uhyo/riakuto/issues/84)).
- An empty `src` or `href` (and `data` on an `<object>`) is left out, on the client and on the server, as in React:
  a browser would load the page again from it. An `<a>` keeps an empty `href`
  ([#85](https://github.com/uhyo/riakuto/issues/85)).
- Calling the function of `useActionState` outside of a transition does not set `isPending`, and its new state is
  an urgent update, as in React; a development build warns when the action is async
  ([#86](https://github.com/uhyo/riakuto/issues/86)).
- A boolean `className` is not written on the client, as in React and as the server already did, so hydration no
  longer reports it as a mismatch ([#87](https://github.com/uhyo/riakuto/issues/87)).
- The children of a `<noscript>` are not created on the client, as in React; hydration keeps what the server sent
  ([#88](https://github.com/uhyo/riakuto/issues/88)).
- Server rendering of an `<html>` without a `<head>` adds one at its start, as React does, for the titles, metas,
  links and resources that go into the head; they were written before `<html>`
  ([#97](https://github.com/uhyo/riakuto/issues/97)).
- A `javascript:` address in the `data` of an `<object>` is replaced as in `href` and `src`, on the client and on
  the server ([#98](https://github.com/uhyo/riakuto/issues/98)).
- A prop that starts with `on` and is not an event handler, like a string `onclick`, is not written as an attribute
  on an element that is not a custom element, as in React, on the client and on the server
  ([#99](https://github.com/uhyo/riakuto/issues/99)).
- An error thrown by `componentWillUnmount` or by a ref when it is detached goes to the nearest error boundary that
  stays, as in React, when the boundaries closer to it are removed in the same commit
  ([#100](https://github.com/uhyo/riakuto/issues/100)).
- A form is reset after its action when the transition of the action is committed, as in React, so its fields get
  the defaults that the transition renders, also when that render suspends first. `requestFormReset` waits for its
  transition too. An error thrown by a form action goes to the nearest error boundary, as in React; where there is
  none, it is an uncaught error of the root, which removes what the root rendered, as with any other error
  ([#101](https://github.com/uhyo/riakuto/issues/101)).
- `preload` and the like add nothing when the document has that `<link>` already, for example from the server; an
  image preload with an `imageSrcSet` was added again ([#102](https://github.com/uhyo/riakuto/issues/102)).
- An event whose target is a text node has the parent element as its `target`, as in React
  ([#93](https://github.com/uhyo/riakuto/pull/93)).

### Added

- A root can render the whole document: `createRoot(document)` and `hydrateRoot(document)` with `<html>`, `<head>`
  and `<body>`, as in React. Those three are the document's own elements, which are never created or removed: a
  root takes their attributes, and gives them up when it is unmounted or hidden by a Suspense fallback. In a
  document, an `<html>` or a `<body>`, a `<head>` goes into the head and the rest into the body, and what was there
  is cleared except the scripts, styles and stylesheets. Markup that does not match when a document is hydrated is
  rendered again on the client, as React does, instead of being mended in place. About 240 bytes (gzip) more for
  the counter.
- Refs on a `<Fragment>`, as in React 19.3: the ref gets a `FragmentInstance`, with `addEventListener`,
  `removeEventListener`, `dispatchEvent`, `focus`, `focusLast`, `blur`, `observeUsing`, `unobserveUsing`,
  `getClientRects`, `getRootNode`, `compareDocumentPosition` and `scrollIntoView`, which follow the children as they
  mount, hide, show and unmount. Its code comes in when `Fragment` is imported by name (about 2.2 KiB gzip);
  `<>...</>` adds nothing ([#93](https://github.com/uhyo/riakuto/pull/93)).
- Server rendering has `onHeaders` and `maxHeadersLength` (the `Link` headers of what is preloaded), a `nonce` that
  is an object `{ script, style }`, the `nonce` and `integrity` of the import map, and the `digest` that `onError`
  returns, which the client gets with the error of the boundary. A boundary that has sent its fallback and then
  fails is told to the client ([#93](https://github.com/uhyo/riakuto/pull/93)).
- `ReactDOM.browser()`, and `onBrowserBailout` in `hydrateRoot`; `cacheSignal()` (`null` outside of Server
  Components), `unstable_useCacheRefresh()` (which does nothing, since riakuto has no Server Components), and
  `version` from `react-dom/client`. A development build warns, as React does, when `digest` is read from the
  `errorInfo` of `onRecoverableError` ([#93](https://github.com/uhyo/riakuto/pull/93)).
- A development build warns, with React's words, about a boolean `className`, children of a `<textarea>`, children
  or inner HTML on a void element, both `children` and `dangerouslySetInnerHTML`, inner HTML that is not
  `{ __html }`, and an empty `src` or `href`. A production build has no code for these checks
  ([#87](https://github.com/uhyo/riakuto/issues/87), [#89](https://github.com/uhyo/riakuto/issues/89)).

### Changed

- The warning about scrolling a `FragmentInstance` that is only in a detached `DocumentFragment` is only in a
  development build, as in React. A production build is about 70 bytes (gzip) smaller with `Fragment` refs.

### Differences from React

- Newly listed in the documentation: a controlled input is put back in a microtask rather than at the end of the
  event ([#90](https://github.com/uhyo/riakuto/issues/90)); elements have no `ref` field; an object with only an
  `"@@iterator"` method is not rendered as a list ([#89](https://github.com/uhyo/riakuto/issues/89));
  `onMouseEnter` and `onMouseLeave` follow `mouseenter` and `mouseleave`, so a test that dispatches only a
  `mouseover` does not run them, though React does ([#83](https://github.com/uhyo/riakuto/issues/83)).

## 0.1.0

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
