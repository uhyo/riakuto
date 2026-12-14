# Server Components with `@vitejs/plugin-rsc`

[`@vitejs/plugin-rsc`](https://github.com/vitejs/vite-plugin-react/tree/main/packages/plugin-rsc) with riakuto in
place of `react` and `react-dom`. The page has:

- a **Server Component** ([`src/root.tsx`](src/root.tsx)), rendered only on the server;
- a **Client Component** with state ([`src/counter.tsx`](src/counter.tsx)), which keeps its count when the page updates;
- **streaming**: an async Server Component in `<Suspense>`, which arrives a second after the rest of the page;
- a **Server Action** ([`src/actions.ts`](src/actions.ts)) as the action of a `<form>`, and one with `useActionState`
  ([`src/greeting.tsx`](src/greeting.tsx)). Both forms work without JavaScript too.

## Running it

riakuto comes from this repository, so build it first:

```sh
npm ci && npm run build   # at the root of the repository
cd examples/vite-rsc
npm install
npm run dev               # the development server, http://localhost:5173/
npm run build && npm start   # the production build, http://localhost:4173/
```

## What makes it run on riakuto

Only [`vite.config.ts`](vite.config.ts). It aliases React's packages to riakuto's, in every environment, and has the
two servers bundle their dependencies so that the aliases reach what those import:

```ts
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
  rsc: { resolve: { noExternal: true } },
  ssr: { resolve: { noExternal: true } },
},
```

`react`, `react-dom` and `react-server-dom-webpack` stay in [`package.json`](package.json): `@vitejs/plugin-rsc` and
Flight (`react-server-dom-webpack`, which riakuto runs as it is) ask for them, but the aliases keep React's own code
out of the app.

The files in [`src/framework/`](src/framework) are the plumbing that `@vitejs/plugin-rsc` leaves to the app, as in its
own examples: the server of Server Components, the server of the HTML, and the browser's entry. They are written for
React and run on riakuto unchanged.

## Using riakuto from npm

Server Components support is not in a release yet: riakuto 0.2.0 does not have it. Once 0.3.0 is out, this example
can use riakuto from npm: replace `"riakuto": "file:../.."` in `package.json` with the version, such as `"riakuto": "^0.3.0"`, and remove
`optimizeDeps` from `vite.config.ts`, which only the link to the repository needs.
