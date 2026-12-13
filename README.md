# riakuto

A small React alternative: the modern React API with real concurrent rendering, in a fraction of the size.

- **Small.** The whole library (core, DOM renderer, hooks, actions, hydration, view transitions) is about
  **16.2 KiB** min+gzip, or **12.5 KiB** without hydration and view transitions. A counter using
  `createRoot`, `useState` and the JSX runtime is **9.7 KiB** including the application code (`npm run size`).
- **Concurrent.** Interruptible, time-sliced rendering on a double-buffered fiber tree. Transitions keep the old UI
  on screen, urgent updates interrupt background work, and updates are rebased the way React does it.
- **Async React first.** `use`, Suspense, async transitions, `useOptimistic`, `useActionState` and form actions
  are core features, not add-ons.
- **No legacy in the core.** No class components, no synthetic event system, no `defaultProps`, no string refs.
  What libraries written for React still expect of those (class components among them) is in
  [`riakuto/compat`](#using-libraries-written-for-react-riakutocompat), which an application written for riakuto
  does not load.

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
| `<Activity>`: hidden content keeps its state, loses its effects, and is rendered when nothing else is left to do | ✅ |
| `<ViewTransition>` and `addTransitionType`: what a transition changes is animated by the browser | ✅ |
| Async transitions (actions), `useOptimistic`, `useActionState`, `<form action>`, `formAction`, `useFormStatus` | ✅ |
| Form controls: controlled and uncontrolled inputs, radio groups, `<select>`, `defaultValue`, form reset | ✅ |
| Custom elements: properties when the element has them, attributes otherwise, events under their own names | ✅ |
| `<title>`, `<meta>` and `<link>` rendered anywhere go into the `<head>`; stylesheets with a `precedence`; `preload`, `preinit` and the like | ✅ |
| `flushSync`, `act` | ✅ |
| [React Compiler](#react-compiler): the memo cache that compiled code imports (`riakuto/compiler-runtime`) | ✅ |
| `<StrictMode>` in a development build: renders twice, and runs the effects of what is mounted twice | ✅ |
| Warnings in a development build: keys, the order of hooks, updates during a render, HTML nesting | ✅ |
| Component stacks in a development build: where an error was thrown, for `onError` and `componentDidCatch` | ✅ |
| Server rendering: `renderToString`, `renderToStaticMarkup` and streaming `renderToReadableStream` from `riakuto/server` | ✅ |
| [Prerendering](#prerendering): `prerender`, and `resume` of what an aborted prerender postponed | ✅ |
| Hydration: `hydrateRoot`, boundary by boundary, also of a page that is still streaming | ✅ |

### Deliberate differences from React

- **Error boundaries are a component**, since the core has no classes:
  `<ErrorBoundary fallback={(error, reset, info) => …} onError={(error, info) => …}>`. `info.componentStack` says
  [where the error was thrown](#component-stacks). The options of a root are React's:
  `createRoot(el, { onCaughtError, onUncaughtError, identifierPrefix })` is told each error that a boundary
  catches (written with `console.error` without it) and each one that nothing catches (reported like an uncaught
  error of the browser without it), with the same `info`. What React adds to that of `onCaughtError`, the
  `errorBoundary`, is not there.
- **Native events.** Handlers receive the native DOM event. `onChange` maps to the `input` event (to `change` on a
  `<select>`), so it fires on every edit as in React, and `onFocus`/`onBlur` bubble. Everything else is the browser's
  own event: `onMouseEnter` has the entered element as its `target`, `onLoad` does not bubble, and so on.
  Updates are still batched per event as in React: the handlers of one event are followed by one render.
  Events of a portal's content go on to the React parent of the portal, as in React, with `currentTarget` set to
  the element whose handler runs. As on React's events, a handler's event takes an assignment to `currentTarget`,
  also once the event is over. Other DOM ancestors of the portal's container hear them too, as the DOM has it.
  For `onMouseEnter` and `onMouseLeave`, a portal is inside of its React parent, as in React: the parent is not
  left when the pointer moves into its portal, and it is entered when the pointer comes into the portal from elsewhere.
- **Transitions run in parallel.** Each transition renders on its own lane, so one that is waiting for data
  does not hold back an unrelated one. (React batches all pending transitions together.)
- Everything is exported from the single `riakuto` entry point (no `react-dom` split), except the server renderer,
  which is `riakuto/server`.

## Server rendering

```tsx
import { renderToString } from 'riakuto/server'

const html = renderToString(<App />)
```

`renderToString` needs no DOM and is synchronous. Components are rendered once with the initial state of their hooks
(a state update made during render is applied), context works, and effects and refs are left to the client.

- **It does not wait for data.** A `<Suspense>` boundary whose content suspends is rendered as its fallback, and the
  client renders the content. A component that suspends outside of any boundary makes `renderToString` throw.
- **Errors are not caught by `<ErrorBoundary>`**, as in React. An error inside a `<Suspense>` boundary gives that
  boundary's fallback, so that the client can try again; any other error is thrown to the caller.
- **The markup is React's**: `<!-- -->` between adjacent texts, `<!--$-->…<!--/$-->` around a Suspense boundary and
  `<!--$!--><template></template>…<!--/$-->` around one that shows its fallback. A browser that parses it gets the
  DOM that a client render builds.
- Portals cannot be rendered on the server.
- **A `<form action={fn}>`, or a button with a `formAction={fn}`, is written with the action that React writes**:
  an address that only throws, so that the browser does not send the form anywhere before the client has taken it
  over. (React also sends a script that keeps such a submit and runs the action after hydrating; riakuto sends no
  script, so that submit is lost.)
- What a component renders for the `<head>` is written there, or in front of everything else: see
  [The head](#the-head-metadata-stylesheets-and-preloading).

`renderToStaticMarkup` is `renderToString` for HTML that no client takes over, such as an e-mail: it leaves out the
comments, which only `hydrateRoot` needs. A boundary whose content suspends is its fallback and nothing else.

### Streaming

```tsx
import { renderToReadableStream } from 'riakuto/server'

const stream = await renderToReadableStream(<App />, { onError: console.error })
return new Response(stream, { headers: { 'content-type': 'text/html' } })
```

`renderToReadableStream` waits for data. The promise is resolved when the shell is rendered, which is everything
outside of `<Suspense>` boundaries, and rejected when the shell fails. A boundary whose content is not ready when the
stream is read is sent as its fallback, and its content follows in the same response when it is ready.

**No script puts the content in place.** React sends the content in a hidden element with an inline script that moves
it. riakuto uses [Declarative Partial Updates](https://developer.chrome.com/docs/web-platform/declarative-partial-updates),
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
  complete page with no fallbacks instead (to a crawler, say), `await stream.allReady` before the stream is read.
- **Everything in a boundary starts at once.** A component that suspends does not hold back its siblings, so their
  data is requested in parallel. It is rendered again from the start when its promise settles.
- **Errors.** `onError` is called with an error that is thrown inside a boundary, and with
  [where it was thrown](#component-stacks); the boundary keeps its fallback, for the client to render the content.
  An error in the shell rejects the promise.
- **`signal`** ends the render: what is still waiting keeps its fallback and the stream is closed (the promise is
  rejected when the shell is not ready yet). As in React, `onError` is told the reason once for each boundary that is
  left to the client (for each thing that the shell waits for, when it is not ready), with where it waited.
- **`identifierPrefix`** starts the names of the boundaries (`B:0`, `B:1`, …), which have to be unique in the
  document. Use it when one document gets more than one stream.
- **`bootstrapScripts`, `bootstrapModules` and `bootstrapScriptContent`** are the scripts that start the client.
  They are sent as `<script async>` right after the shell, so before the content of any boundary that is not
  ready; `nonce` is put on them. As in React, the head has a preload for each of them, so that they load while the
  shell does.
- **`importMap`** is written as a `<script type="importmap">` ahead of every script, and **`namespaceURI`** says
  that the stream goes into an `<svg>` or into MathML.
- **Where the stream goes.** The templates are sent after the shell, and a template finds its fallback among the
  descendants of its own parent element. Render the whole document (`<html>`; it is sent with `<!DOCTYPE html>` in front, and
  the closing `</body></html>` is kept back until the end), or put the stream inside one element, such as `<div id="root">`.
- **Where a boundary is not streamed.** The content of a template is parsed as HTML, so a boundary inside `<svg>`
  (outside of `<foreignObject>`), `<math>`, `<title>`, `<script>` or `<style>` is only content that the boundary
  around it, or the shell, waits for. A boundary cannot be around `<html>`, `<head>` or `<body>`.
- A fallback that suspends is waited for by what is around its boundary.

### Prerendering

```tsx
import { prerender, resume } from 'riakuto/server'

// When the page is built: everything that is ready in 2 seconds.
const { prelude, postponed } = await prerender(<App />, { signal: AbortSignal.timeout(2000) })

// For each request: the prelude, then the rest.
const rest = postponed && (await resume(<App />, postponed))
```

`prerender` is for a page that is built ahead of time. It waits for everything, as a stream that is read after
`allReady`, and resolves to the `prelude`, a stream that is that page. `postponed` is null.

**When `signal` aborts it**, the prelude has what is ready by then, and each boundary that is not is sent as a stream
sends it, as its fallback between `<?start>` and `<?end>`. The prelude is a whole document, with its closing
`</body></html>`: the templates of `resume` come after it, and a browser parses them into the `<body>`. `postponed` is
then JSON that `resume` takes, which can be kept with the prelude; it has what was rendered of each boundary that was
not ready, around the places that were still waiting. `onError` is told the reason once for each thing that was
still waiting, with where it waited. When the shell itself was not ready, the prelude is empty.

**`resume`** sends the rest of the response that starts with the prelude: the content of each of those boundaries, in
a `<template for>` as a stream sends it. It is a stream of `renderToReadableStream` in every other way: `allReady`,
`onError`, `signal`, a content that fails is left to the client. It renders what it is given (which has to be what
was prerendered) again, but only the components that lead to a place that was still waiting: what the prelude has,
and what `postponed` has of a boundary, are not rendered again. When a place is not where `postponed` says, or
something else is rendered there, the boundary is left to the client, and `onError` is told. When the prelude was
empty, it sends the whole page.

**`resumeAndPrerender`** is `resume` that waits, for a page that is built in steps: it resolves to what `resume`
would send once it is all ready, and, when it is aborted too, to a `postponed` for what is still left.

- **Across versions.** `postponed` is read only by the version of riakuto that wrote it.
- **What it differs in from React.** React sends what was ready of a postponed boundary hidden in the prelude, and
  moves it into place with a script; riakuto keeps it in `postponed` and sends it with `resume`, in the boundary's
  template, so that the page needs no script. What is rendered, and when, is the same. React 19.3's
  `resumeAndPrerender` throws when it is aborted a second time (its canary postpones again, as riakuto does).

### Hydration

```tsx
import { hydrateRoot } from 'riakuto'

hydrateRoot(document.getElementById('root')!, <App />)
```

`hydrateRoot` renders `<App />` into the markup that the server made of it. The DOM nodes stay as they are: they get
their event handlers and refs, effects run, and from then on the root is like one from `createRoot`. Pass `document`
when the server renders the whole page.

- **Suspense boundaries are hydrated one by one.** A boundary whose content suspends on the client (a `lazy`
  component whose code is still loading, data that is not there yet) keeps the server's markup, with no fallback,
  and is hydrated when it is ready. Everything around it works in the meantime, and updates do not disturb it.
- **A boundary whose content the server left to the client** (it suspended in `renderToString`, or threw) is
  rendered by the client, in place of the server's fallback.
- **A page can be hydrated while it is streaming.** A boundary whose content has not arrived keeps its fallback,
  and is hydrated when the parser has put the content in place. What has still not arrived when the document has
  loaded is rendered by the client: a stream that was aborted, or a browser without Declarative Partial Updates.
  A `<script type="module">` runs when the document has loaded; add `async` to hydrate earlier.
- **Markup that is not what the client renders is rendered again on the client**, as in React: from the Suspense
  boundary that is being hydrated, or else the whole root, whose container is emptied (an `<html>`, `<head>` or
  `<body>` keeps its scripts, styles and stylesheets). So is what was hydrated when an error is thrown in it. An
  element that is there keeps the attributes it has, as in React. In the container itself, elements that the client
  does not render are left there, and so is what comes after the root's last node. Whitespace around the server's
  markup does no harm. In a `Document`, which cannot be rendered again, a text that differs is replaced, an element
  that is missing is built, and what the client does not render is removed. A development build [warns](#warnings)
  about what differs, attributes included. `suppressHydrationWarning` on an element turns that off for its
  attributes and its text, and as in React the text of the server then stays.
- **`onRecoverableError`**, an option of `hydrateRoot` as in React, is told each time that the client renders
  markup again because it was not what the client renders (not about attributes), and about each boundary that the
  server left to the client.
  With it, there is no warning. Without it, a production build says nothing (React reports an error there).
  `onCaughtError`, `onUncaughtError` and `identifierPrefix` are options as for `createRoot`.
- **What a form control holds is left alone**, so text that was typed before the script arrived survives. (A
  controlled input goes back to its `value` at the next render, as always.) Events from before an element was
  hydrated are not replayed. (React replays some of them, such as a `mouseover`, for a boundary that it hydrates
  later.)
- **In `<html>`, `<head>` and `<body>`, nodes of others are left alone**: what a browser extension or another
  script has put there is neither hydrated nor removed. (Nor is an element of the server that the client does not
  render there; deeper in the page, such an element is removed.)
- **`useId`** gives the client the ids that the server wrote, also when the two render in a different order, as a
  stream does. When a page gets more than one root, give each its own `identifierPrefix`, to `renderToString` or
  `renderToReadableStream` and to `hydrateRoot`.
- **`useSyncExternalStore`** renders `getServerSnapshot()` on the server and when it hydrates, and then renders
  again if the store says something else by then. Without a `getServerSnapshot`, the render of the server fails,
  as in React: inside a `<Suspense>` boundary that leaves the content to the client. When hydrating, `getSnapshot`
  is used (React renders the boundary again on the client, which comes to the same).
- A portal can be rendered while hydrating; it is a client render, since the server has none.

`hydrateRoot` is the only way into the code that hydrates (`src/hydrate.ts`), so a bundler leaves that out of an
application that only uses `createRoot`.

Not there yet: Server Components.

## Activity

```tsx
<Activity mode={tab === 'settings' ? 'visible' : 'hidden'}>
  <Settings />
</Activity>
```

`<Activity mode="hidden">` takes its content off the screen without unmounting it, as in React:

- **The state stays**, of the components and of the DOM (what is typed in an input, a scroll position). The
  elements get `display: none !important`, and texts are emptied.
- **The effects are cleaned up** when it hides, layout and passive, and refs are detached; they all run again when
  it is shown. Content that is mounted hidden has had no effect run. (Insertion effects are not part of this: they
  run when a component is mounted, hidden or not.)
- **Hidden content is rendered last.** Mounting it, new props for it and updates inside of it wait until
  everything visible is rendered and committed, and are then rendered in the background, interruptible like a
  transition. So it costs the visible page nothing, and it is ready when it is shown.
- **What is thrown in hidden content stays there.** A promise does not show the fallback of a `<Suspense>` around
  the `<Activity>`, and an error does not reach an `<ErrorBoundary>`: the content keeps what it had, and is rendered
  again when the promise settles or when it is shown, where it is thrown again if it still fails.
- **On the server**, hidden content is not rendered, and the client renders it after hydrating. Visible content
  is written between the comments `<!--&-->` and `<!--/&-->`, as React writes it; riakuto hydrates it together with
  what is around it (React can hydrate each `<Activity>` on its own).

## View transitions

```tsx
import { ViewTransition, startTransition } from 'riakuto'

<ViewTransition>
  <img src={photo.src} />
</ViewTransition>

startTransition(() => setPhoto(next)) // the picture cross-fades
```

`<ViewTransition>` animates what changes inside of it with the
[View Transitions](https://developer.mozilla.org/docs/Web/API/View_Transition_API) of the browser, as in React.
It renders its children and nothing else. The commit of a change that is not urgent (`startTransition`,
`useDeferredValue`, a `<Suspense>` boundary that gets its content, an `<Activity>` that is shown) is made inside
`document.startViewTransition`, and the elements in each `<ViewTransition>` have a `view-transition-name` while the
browser takes its pictures of the page before and after. An urgent update is never animated.

- **Enter and exit.** A `<ViewTransition>` that is added or removed, or is the outermost in what is, with no element
  around it: `<ViewTransition><div/></ViewTransition>` enters, the one in `<div><ViewTransition/></div>` does not.
- **Update.** One that stays is animated when the DOM changes inside of it, or when it is somewhere else or of
  another size after the commit, so the rows of a list that is sorted slide to their places. One that is left as it
  was is not animated, and neither is the rest of the page, which stays live below the animations.
- **Share.** `name="..."` gives the elements that name (two elements get `name` and `name_1`). When one with a name
  is removed and another one with that name is added by the same commit, the browser morphs one into the other.
- **Classes.** `default`, and `enter`, `exit`, `update` and `share` for each of those, set the
  `view-transition-class` to style the animation with (`::view-transition-old(.slide)`). `"none"` turns that
  animation off. Each takes an object in place of a string, to choose by the type of the transition:
  `addTransitionType('back')` inside `startTransition`, and `enter={{ default: 'slide-in', back: 'slide-back' }}`.
  The types are also passed to `startViewTransition`, for `:active-view-transition-type(back)` in CSS.
- **Events.** `onEnter`, `onExit`, `onUpdate` and `onShare` are called when the animation is about to start, with
  the types and with what the `ref` is given: `{ name, group, imagePair, old, new }`, where the last four have
  `animate()` for the pseudo-element. A function that the handler returns is called when the animations have finished.
- **One at a time.** A commit that would start a view transition waits until the one before has finished. An urgent
  update does not wait: the commit that is waiting is made with it, without its animation.
- Where the browser has no view transitions, the commits are made as always and no event is called. The server
  renders the children. The elements keep the `style` that they are given; an inline element is `inline-block`
  while it has its name, since an inline box cannot have one.

It is in a module of its own (about 2 kB), which an application that has no `<ViewTransition>` is without.

A development build warns about two with the same name that are mounted at the same time, as React does.

Differences from React: no `<ViewTransition>` attributes in a streamed page (they are for React's script, which
animates the content of a boundary that arrives), and the types of a transition go to the next view transition
that starts, on whichever root (React keeps them for the next one of the root that the transition updates).

## The head: metadata, stylesheets and preloading

```tsx
function Article({ post }) {
  return (
    <article>
      <title>{post.title}</title>
      <meta name="description" content={post.summary} />
      <link rel="canonical" href={post.url} />
      <link rel="stylesheet" href="/article.css" precedence="default" />
      <h1>{post.title}</h1>
    </article>
  )
}
```

As in React, a component renders what the document needs where it knows about it:

- **`<title>`, `<meta>` and `<link>` go into the `<head>`**, from anywhere in the tree. They are updated like any
  element and removed when they are unmounted, or while their content is hidden (by a `<Suspense>` boundary that
  shows its fallback, or by an `<Activity>`). A new `<title>` goes in front of the others, so the one that was
  rendered last is the title of the document. An element inside an `<svg>` or with an `itemProp` stays where it is.
- **A stylesheet with a `precedence`** (`<link rel="stylesheet" href precedence>`, or `<style href precedence>` for
  inline rules) **is in the document once**, however many components render it, and stays when they are unmounted.
  It goes after the last stylesheet of the same precedence, and a precedence that is new after all the others, so
  the order of the cascade does not depend on which component is rendered first. In a shadow tree, it stays in
  that tree. Without a `precedence`, a `<link>` or `<style>` is an element like any other, where it is rendered.
- **`<script async src>` is in the document once** as well, in the head.
- **Content is not shown without its styles.** A render that adds stylesheets is committed when they have loaded,
  or failed to, or after a minute, as in React. They load at the same time, and the screen stays as it was in the meantime. Only in an urgent
  update, a `<Suspense>` boundary around a stylesheet shows its fallback until then, as it does for data.
- **`prefetchDNS`, `preconnect`, `preload`, `preloadModule`, `preinit` and `preinitModule`**, exported by `riakuto`,
  say what will be needed before anything that needs it is rendered. They add a `<link>` to the head (or, for
  `preinit`, the stylesheet or the script itself), once for each address, and can be called in a render, in an
  event handler or in an effect.

```tsx
import { preconnect, preinit, preload } from 'riakuto'

function Checkout() {
  preconnect('https://pay.example')
  preload('/fonts/price.woff2', { as: 'font', type: 'font/woff2' })
  preinit('/checkout.css', { as: 'style', precedence: 'default' })
  return <PaymentForm />
}
```

**On the server**, all of it is written at the start of the `<head>`, or in front of everything else when the
render has no `<head>`: the encoding and the viewport, connections, fonts and images of a high priority,
stylesheets by precedence, scripts, other preloads, and then each title, meta and link, which is the order of
React. The markup is React's here too: the `<style href precedence>` of one precedence are written as one element
that has the `href` of each, and what `preload` and the others ask for has its attributes in React's order. A stream sends what the content of a boundary turns out to have for the head in front of that content,
when the head is sent already. A `<title>`, `<meta>` or `<link>` in the fallback of a boundary is not written.

**`hydrateRoot`** finds all of it wherever the server wrote it: a stylesheet or script is not added again, the
`<title>` of the document is taken over, and a `<meta>` or `<link>` with the same attributes is.

Where riakuto differs from React:

- **Nothing is waited for in `act`**, since a stylesheet does not load in a test environment such as jsdom. (Nor
  does React wait there.) Outside of `act`, such an environment has to dispatch `load` on the `<link>`.
- **The stylesheet is put into the document when it is rendered**, not in the commit, which is how it starts to
  load. React adds a `<link rel="preload" as="style">` at that point, and the stylesheet when it commits.
- **A stream needs no script here either**: what is sent late for the head is in the body, where a browser
  applies a stylesheet just as well. Such a stylesheet comes after those of the head in the cascade, whatever its
  precedence. (React sends a script that moves it into the head.)

## StrictMode and the development build

```tsx
createRoot(el).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
```

In a development build, `<StrictMode>` does what it does in React to everything inside of it:

- **What has to be pure is called twice**: components, the initializers of `useState`, `useReducer` and `useMemo`,
  reducers, and the updaters passed to a `setState`. The second call of a component continues with the hooks of
  the first, so state, refs and memoized values are the same in both.
- **What is mounted is taken down and put up again**, once, right after its effects have run: the cleanups of its
  layout effects and its refs, the cleanups of its passive effects, and then the effects and refs again. That is
  what happens to content that a `<Suspense>` boundary or an `<Activity>` hides and shows, so an effect that does not clean up after
  itself shows it at once. It also happens to content that a boundary shows again, and, as in React, not to what
  is hydrated.

One difference: React 19 only runs the effects again when the `<StrictMode>` is at the top of what is mounted (a
`<StrictMode>` inside of a component that is mounted along with it does nothing for effects). In riakuto it works
wherever it is.

### Warnings

A development build also warns, with `console.error` and in the words of React, each message once:

- **Keys.** An element without a `key` in an array (not among children that are written one by one in JSX), and
  two children with the same key. The message names the component that rendered them.
- **The order of hooks.** A component that calls other hooks than in its render before, more of them or fewer,
  with a table of the two renders up to where they differ. A hook is named as it is written: `useTransition` is
  one row, whatever it keeps inside.
- **An update during the render of another component** (a `setState` of a parent called while a child renders).
- **HTML that a parser would not build as it is written**, such as a `<div>` in a `<p>`, an `<a>` in an `<a>`, a
  `<tr>` that is not in a `<tbody>`, or text between the rows of a table: a browser moves or closes such elements
  when it reads the markup of the server, so hydration would not find what the client renders. The rules are
  those of React. It is checked where an element is created or hydrated, not by `renderToString`.
- **Markup of the server that is not what the client renders**, when it is hydrated: a text that differs, an
  element that the client builds or removes, and attributes that differ, with what the client has (`+`) and what
  the server sent (`-`). Not for an element with `suppressHydrationWarning`.
- **Children in an element that is `contentEditable`**, unless it has `suppressContentEditableWarning`.
- **Two `<ViewTransition>` with the same name** that are mounted at the same time.

An update to a component that is unmounted is ignored without a warning, as in React since version 18.

### Component stacks

In a development build, an error comes with the place in the tree where it was thrown, as the `componentStack` of
the second argument of `onError` (of an `<ErrorBoundary>`, which also passes it to a `fallback` function as its
third argument, and of `renderToReadableStream`), and of `componentDidCatch` in `riakuto/compat`:

```
    at Price
    at td
    at Row
    at Suspense
    at Cart
```

There is a line for each component, host element, Suspense boundary and `<Activity>`, from the inside out, starting with the
component that threw, or whose effect did. The lines are those of React, without the `(file:line:column)` that
React adds to them. A component is called by its `displayName` or else by its name, `memo` and `forwardRef` by what
they wrap, and a component without a name has no line. In a production build `componentStack` is an empty string.

### What a development build is

Nothing of this is in a production build: `npm run size:check` fails if a byte of the warnings or of the component
stacks is in a bundle. **A
development build is one where `process.env.NODE_ENV` is not
`'production'`**, which is the convention of React: Vite, webpack, esbuild and the others replace that expression when
they bundle, and a minifier then removes the code, so it costs no bytes in production. In Node, the variable is read
when riakuto is loaded. Where nothing replaces it and there is no `process` (a browser without a bundler), the build
is a production build.

## React Compiler

Code compiled by [React Compiler](https://react.dev/learn/react-compiler) runs on riakuto. The compiler is told
nothing about riakuto: with its default `target` (React 19), a compiled component imports its memo cache from
`react/compiler-runtime`, so alias that to `riakuto/compiler-runtime`, which is all that the compiler needs:

```ts
// vite.config.ts, with babel-plugin-react-compiler in the Babel options of @vitejs/plugin-react
export default {
  resolve: { alias: [{ find: /^react\/compiler-runtime$/, replacement: 'riakuto/compiler-runtime' }] },
}
```

(In an application aliased to [`riakuto/compat`](#using-libraries-written-for-react-riakutocompat), that is
`riakuto/compat/compiler-runtime`, which is the same.) The cache behaves as React's: a render writes into a copy of
what was committed, so what a render that is interrupted or suspends had memoized is not used by the next one, and
the second call of a component in a [`<StrictMode>`](#strictmode-and-the-development-build) continues with what the
first one memoized. Code compiled for React 17 or 18 (`target: '18'`) imports `react-compiler-runtime` instead, a
package that keeps its cache with `useMemo` on any React; it needs no alias of its own.

## TypeScript

riakuto ships its own types; do not install `@types/react` for an application written against `riakuto`. With
`"jsxImportSource": "riakuto"`, JSX is fully checked: elements, attributes, event handlers, `style`, refs and children.

The type names are React's (`ReactNode`, `FC`, `ComponentProps`, `Ref`, `CSSProperties`, `HTMLAttributes`,
`ChangeEvent`, `MouseEventHandler`, …), all exported from `riakuto`, so code written against `@types/react` usually
compiles after changing the import. What differs follows from the differences above:

- **Events are native.** `MouseEvent<T>` and the other event types are the browser's event with `currentTarget`
  narrowed to the element, so everything a DOM event has is there and `nativeEvent`, `persist()` and
  `isDefaultPrevented()` are not.
- **No class types** (`Component`, `ComponentClass`, lifecycles), since classes are only in `riakuto/compat`, which is
  typed by `@types/react`. `ComponentType<P>` is `FunctionComponent<P>`.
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

## Using libraries written for React: `riakuto/compat`

Alias the React packages to the compat entry points and existing libraries run on riakuto:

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

Keep `@types/react` (and `@types/react-dom`) for types when you use compat: the aliases only exist in the bundler, so
TypeScript still resolves `react` to `@types/react`, which is also what the declaration files of every React library
import. The compat entry points therefore do not try to describe themselves as React; the few places where compat
differs at runtime are listed under the known gaps below.

The compat layer adds about 2 kB on top of the core and provides:

- **Class components**, as a shim that lives only in compat: `Component`, `PureComponent`, `setState`, `forceUpdate`,
  `componentDidMount` / `DidUpdate` / `WillUnmount`, `shouldComponentUpdate`, `contextType`, `defaultProps`,
  `getDerivedStateFromProps`, `getSnapshotBeforeUpdate`, and error boundaries (`getDerivedStateFromError`, `componentDidCatch`). The legacy
  `componentWillMount`, `componentWillReceiveProps` and `componentWillUpdate` are called too, with or without the
  `UNSAFE_` prefix, under React's rules (not on a class that has `getDerivedStateFromProps` or
  `getSnapshotBeforeUpdate`). Class state
  lives in a reducer hook, so class updates take part in transitions like any other. An element keeps the class as
  its `type`, so statics and `child.type === SomeClass` checks work. In a [`<StrictMode>`](#strictmode-and-the-development-build),
  the constructor, `getDerivedStateFromProps`, `shouldComponentUpdate` and `render` are called twice, and a
  component is mounted, unmounted and mounted again, as in React.
- **Event extras** on the native event: `nativeEvent`, `persist()`, `isDefaultPrevented()`, `isPropagationStopped()`.
- **`onChange` for a native `change` event** on a text or file input whose edit no `input` event has reported, which
  is how tests change a control (`fireEvent.change`).
- **`onChange` for a `click` event that is not a mouse event** on a checkbox or radio button whose checked state has
  changed since it was last reported, which is how a custom control keeps a hidden input in step (Radix UI does).
- The remaining `react` / `react-dom` exports (`version`, `createFactory`, `unstable_batchedUpdates`, `useFormState`),
  and `preload`, `preinit` and the others from `react-dom`, which are [those of riakuto](#the-head-metadata-stylesheets-and-preloading).

Tested in CI against zustand, jotai, Redux Toolkit + react-redux, TanStack Query, SWR, react-router (including the
data router), react-hook-form, react-error-boundary, Radix UI, Emotion, Motion, MobX (mobx-react-lite and
mobx-react), and React Testing Library with user-event.

### Smaller client bundles

Prefer named imports like `import { useState } from 'react'` and the automatic JSX runtime. A default import
can keep the whole React namespace in the bundle.

Compat installs the class renderer when your app or a dependency uses the aliased `Component` or
`PureComponent`. Bundlers can then omit it from function-only apps. The compat counter is **10.0 KiB**
min+gzip, or **11.4 KiB** with the class renderer included.

If a class bypasses the alias, for example because a dependency bundles its own React, first try to
make it use the same alias as your app. To explicitly install the class renderer, import this module
once before rendering, including in your server entry point if applicable.

```ts
import 'riakuto/compat/external-classes'
```

This enables recognition of classes marked with `isReactComponent`. Classes that use another React
copy's updater may still fail to apply `setState` or `forceUpdate`. A class that gets neither makes a
development build throw an error that names the class and this module.

### Server rendering

The `react-dom/server` alias has `renderToString`, `renderToStaticMarkup`, `renderToReadableStream`,
`renderToPipeableStream` and `version`. They are the functions of `riakuto/server`, described under
[Server rendering](#server-rendering), so what the first two write is what React writes, and a stream that is read
(or piped) once everything is ready is too.

- **`renderToPipeableStream`** is the same stream for a response of Node: `pipe(res)` in `onShellReady`, or in
  `onAllReady` for a page without fallbacks, with `onShellError`, `onError` and `abort(reason)` as in React. It
  waits for a destination that is slow, and stops rendering when the destination is closed. It loads no module of
  Node, so one alias serves every runtime (React has a different build of `react-dom/server` for each).
- **A boundary that is not ready** is sent as riakuto sends it, in a `<template for>` and without a script; see
  [Streaming](#streaming) for the browsers that support it.
- **Options that are not there**: `progressiveChunkSize`, `onHeaders`, `onPostpone` and `formState` are ignored.
- **`resume` and `resumeToPipeableStream`** send what `prerender` of `react-dom/static` postponed, as
  [`resume`](#prerendering) of riakuto does; the second pipes it as `renderToPipeableStream` does.

The `react-dom/static` alias has `prerender`, `resumeAndPrerender` and `version`, which are those of
[riakuto](#prerendering), and `prerenderToNodeStream` and `resumeAndPrerenderToNodeStream`, whose prelude is a
`Readable` of Node. Those two take `stream` from Node itself when they are called, so they need Node 20.16 or later,
and the alias can still be bundled for any runtime.

### Testing

`act` (from `react`, or the `react-dom/test-utils` alias) works as in React. With a synchronous callback,
everything that was scheduled is rendered and the effects have run when `act` returns, so React Testing Library's
`render`, `rerender`, `fireEvent` and `renderHook` work unchanged. With an async callback, or when the result is
awaited, it also waits for rendering that is started later.

Known gaps in compat:

- Legacy context (`contextTypes`, `getChildContext`) and string refs will not be supported: React 19 removed them.
- CommonJS-only dependencies need a bundler that applies aliases to `require()` (Vite's dependency optimizer and
  webpack do). Vitest does not; see `test/ecosystem/shims` for how the test suite handles `use-sync-external-store`.
  Vitest also resolves packages as Node does, which selects the CommonJS build of a package that has both; the
  `browser-conditions` plugin in `vitest.config.ts` makes it resolve them as a bundler for the browser would.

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
through an import map (`react` and `react-dom` go to `riakuto/compat`).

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
