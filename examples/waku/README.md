# Server Components with Waku

[Waku](https://waku.gg/) with riakuto in place of `react` and `react-dom`. The page
([`src/pages/index.tsx`](src/pages/index.tsx)) has:

- a **Server Component**, rendered only on the server;
- a **Client Component** with state ([`src/components/counter.tsx`](src/components/counter.tsx)), which keeps its
  count when the page updates;
- **streaming**: an async Server Component in `<Suspense>`, which arrives a second after the rest of the page;
- a **Server Action** ([`src/actions.ts`](src/actions.ts)) as the action of a `<form>`, which asks Waku to render the
  page again with `requestRefresh()`, and one with `useActionState`
  ([`src/components/greeting.tsx`](src/components/greeting.tsx)). Both forms work without JavaScript too.

## Running it

riakuto comes from this repository, so build it first:

```sh
npm ci && npm run build   # at the root of the repository
cd examples/waku
npm install
npm run dev                  # the development server, http://localhost:3000/
npm run build && npm start   # the production build, http://localhost:8080/
```

## What makes it run on riakuto

Only [`waku.config.ts`](waku.config.ts). Under `vite`, it aliases React's packages to riakuto's, in every
environment, and has the two servers bundle their dependencies. Waku does that when it builds, but not on its
development server, where the aliases would otherwise miss what the dependencies import:

```ts
export default defineConfig({
  vite: {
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
  },
})
```

`react`, `react-dom` and `react-server-dom-webpack` stay in [`package.json`](package.json), because Waku asks for
them, but the aliases keep React's own code out of the app.

## Using riakuto from npm

Server Components support is not in a release yet: riakuto 0.2.0 does not have it, and Waku also needs the fix of
[#110](https://github.com/uhyo/riakuto/issues/110). Once 0.3.0 is out, this example can use riakuto from npm: replace
`"riakuto": "file:../.."` in `package.json` with the version, such as `"riakuto": "^0.3.0"`.
