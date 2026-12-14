# Server Components

React Server Components run on riakuto with React's own packages for them: the server and the client of
`react-server-dom-webpack` (Flight), and the frameworks built on them, such as
[`@vitejs/plugin-rsc`](https://github.com/vitejs/vite-plugin-react/tree/main/packages/plugin-rsc). Nothing has to be
turned on. What Flight's client needs of `react` and `react-dom` is part of riakuto, and costs an application that
does not use Server Components about 50 bytes; Flight's client itself is only in the bundles of the applications
that import it.

## Setting up

Alias the React packages as in [Getting started](README.md#getting-started), in every environment of the bundler,
and also the builds of `react-dom/server` and `react-dom/static` for a runtime, which a framework's server imports:

```ts
// vite.config.ts
import rsc from '@vitejs/plugin-rsc'

export default {
  plugins: [rsc()],
  resolve: {
    alias: [
      { find: /^react\/jsx-(dev-)?runtime$/, replacement: 'riakuto/compat/jsx-runtime' },
      { find: /^react-dom\/client$/, replacement: 'riakuto/compat/client' },
      { find: /^react-dom\/server(\.edge|\.node|\.browser)?$/, replacement: 'riakuto/compat/server' },
      { find: /^react-dom\/static(\.edge|\.node|\.browser)?$/, replacement: 'riakuto/compat/static' },
      { find: /^react-dom$/, replacement: 'riakuto/compat/dom' },
      { find: /^react$/, replacement: 'riakuto/compat' },
    ],
  },
  environments: {
    // The servers bundle their dependencies: the aliases apply to what they import, and the server of
    // Server Components gets the `react-server` entries of riakuto, which Node would not choose.
    rsc: { resolve: { noExternal: true } /* , build: … */ },
    ssr: { resolve: { noExternal: true } /* , build: … */ },
  },
}
```

- **The server of Server Components** resolves packages with the `react-server` condition, as
  `@vitejs/plugin-rsc` does. There, `riakuto/compat`, `riakuto/compat/jsx-runtime` and `riakuto/compat/dom` are what
  React has under that condition: the elements, `cache`, `cacheSignal`, `use`, `useId`, `useMemo`, `useCallback`,
  and `preload` and the rest of the resource functions. Flight's server renders the components with them, as it does
  with React's. `riakuto/compat/client`, `/server` and `/static` throw there, as React's do.
- **The server of the HTML** reads the payload with Flight's client and renders it with `react-dom/server`, then
  the browser hydrates it with `hydrateRoot`. Client components keep their state when the page gets a new payload.
- **Server Actions** work as in React. A client calls them through Flight. A `<form>` or a `<button>` whose action is
  a Server Action is written as React writes it, with the hidden inputs that let the browser send the form before
  the client has loaded; `decodeAction` and `decodeFormState` read what it sends. Give the `formState` that comes back
  to `renderToReadableStream` (or `renderToPipeableStream`) and to `hydrateRoot`, and `useActionState` starts with
  what the action returned.

riakuto's tests run `react-server-dom-webpack` on it. `@vitejs/plugin-rsc`, on which Waku and React Router build
their support, uses the same packages: an application of it works in its production and development builds, and renders
on its development server. Other setups that use `react-server-dom-*`, such as Parcel's, should work the same way.
Next.js has its own copy of React, which an alias does not replace.

## Differences

- **`$ACTION_KEY`**, the hidden input that tells `useActionState` that a `formState` is its own, is made from the
  place of the component in the tree, where React hashes it. A page that riakuto rendered is sent back to riakuto,
  so the two never meet.
- **A hint from Flight that arrives outside of a render**, such as a `preload` that a Server Component called after
  the HTML started to stream, goes into the page that is streaming when only one is. React knows which page it is
  for in every case, since it keeps track of the request (with `AsyncLocalStorage`). When a server streams several
  pages at the same time, riakuto leaves such a hint out of the HTML.
