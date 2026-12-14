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

```sh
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

## Trying a change to riakuto

The example uses riakuto from npm. To run it on the riakuto of this repository instead, pack it and install the
package in place of the one from npm (CI does this):

```sh
npm ci && npm pack --pack-destination examples   # at the root of the repository
cd examples/waku
npm install --no-save ../riakuto-*.tgz
```
