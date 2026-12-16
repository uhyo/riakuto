# Server rendering

`react-dom/server` and `react-dom/static` work through their aliases, and write the markup that React writes. What
differs is how a page that is not ready at once gets the rest of its content: riakuto sends HTML for it, where React
sends scripts.

- **`react-dom/server`** has `renderToString`, `renderToStaticMarkup`, `renderToReadableStream`,
  `renderToPipeableStream`, `resume`, `resumeToPipeableStream` and `version`. `renderToPipeableStream` loads no
  module of Node, so one alias serves every runtime (React has a different build of `react-dom/server` for each).
  The options `progressiveChunkSize` and `onPostpone` are ignored.
- **`react-dom/static`** has `prerender`, `resumeAndPrerender`, `prerenderToNodeStream`,
  `resumeAndPrerenderToNodeStream` and `version`. The last two take `stream` from Node itself when they are called,
  so they need Node 20.16 or later, and the alias can still be bundled for any runtime.
- **A form submitted before hydration is lost**, when its action is a function of the client. A
  `<form action={fn}>` is written with the address that React writes, which only throws, so that the browser does not
  send the form anywhere. React also sends a script that keeps such a submit and runs the action after hydrating;
  riakuto sends no script. A form whose action is a Server Action is written as in React, and the browser sends it to
  the server: see [Server Components](server-components.md#setting-up).

## Streaming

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

## Prerendering

React sends what was ready of a postponed boundary hidden in the prelude, and moves it into place with a script.
riakuto keeps it in `postponed`, and `resume` sends it in the boundary's template, so that the page needs no script.
What is rendered, and when, is the same.

- The prelude of a prerender that was aborted is a whole document, with its closing `</body></html>`: the templates
  of `resume` come after it, and a browser parses them into the `<body>`.
- **Across versions.** `postponed` is read only by the version of riakuto that wrote it.
- React 19.3's `resumeAndPrerender` throws when it is aborted a second time (its canary postpones again, as riakuto
  does).

## Hydration

- **A page can be hydrated while it is streaming.** A boundary whose content has not arrived keeps its fallback, and
  is hydrated when the parser has put the content in place. What has still not arrived when the document has loaded
  is rendered by the client: a stream that was aborted, or a browser without Declarative Partial Updates. A
  `<script type="module">` runs when the document has loaded; add `async` to hydrate earlier.
- **A new context value for a boundary that is not hydrated yet** has the client render that boundary. (React
  first tries to hydrate it with the old value.) New props are as in React: the boundary is hydrated with its old
  props first, or shows its fallback when its content still suspends.
- **Events from before an element was hydrated are not replayed.** (React replays some of them, such as a
  `mouseover`, for a boundary that it hydrates later.)
- **`useSyncExternalStore` without a `getServerSnapshot`** uses `getSnapshot` when hydrating. (React renders the
  boundary again on the client, which comes to the same.)
