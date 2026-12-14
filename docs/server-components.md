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
  What a Server Component preloads after it has awaited goes into the page that reads the payload, as in React, also
  when the server streams several pages at once, where the runtime has `AsyncLocalStorage` (Node 20.16 or later, and
  the runtimes of the edge that have it as a global). Start to read the payload while the page renders, as
  `@vitejs/plugin-rsc`'s examples do: that is what ties it to the page.
- **Server Actions** work as in React. A client calls them through Flight. A `<form>` or a `<button>` whose action is
  a Server Action is written as React writes it, with the hidden inputs that let the browser send the form before
  the client has loaded; `decodeAction` and `decodeFormState` read what it sends. Give the `formState` that comes back
  to `renderToReadableStream` (or `renderToPipeableStream`) and to `hydrateRoot`, and `useActionState` starts with
  what the action returned.

riakuto's tests run `react-server-dom-webpack` on it. `@vitejs/plugin-rsc`, on which Waku and React Router build
their support, uses the same packages: an application of it works in its production and development builds, and renders
on its development server. Other setups that use `react-server-dom-*`, such as Parcel's, should work the same way.
Next.js has its own copy of React, which an alias does not replace.

## Examples

Small applications that you can run and change, each with a Server Component, a Client Component with state, a part
that streams in with `<Suspense>`, and Server Actions, also without JavaScript. CI builds each one and tries it in
Chromium.

- [`examples/vite-rsc`](../examples/vite-rsc): `@vitejs/plugin-rsc` itself. Its `vite.config.ts` is the setup above.
- [`examples/waku`](../examples/waku): [Waku](https://waku.gg/), with the same setup under `vite` in
  `waku.config.ts`.
- [`examples/react-router`](../examples/react-router): [React Router](https://reactrouter.com/)'s RSC Framework Mode.

## Differences

- **`$ACTION_KEY`**, the hidden input that tells `useActionState` that a `formState` is its own, is made from the
  place of the component in the tree, where React hashes it (and its Node build hashes it differently from the
  others). A page that riakuto rendered is sent back to riakuto, so the two never meet.
