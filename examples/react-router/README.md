# Server Components with React Router

[React Router](https://reactrouter.com/)'s RSC Framework Mode with riakuto in place of `react` and `react-dom`. The
route ([`app/routes/home.tsx`](app/routes/home.tsx)) has:

- a **Server Component** (`ServerComponent`), rendered only on the server;
- a **Client Component** with state ([`app/components/counter.tsx`](app/components/counter.tsx)), which keeps its
  count when the page updates;
- **streaming**: an async Server Component in `<Suspense>`, which arrives a second after the rest of the page;
- a **Server Action** ([`app/actions.ts`](app/actions.ts)) as the action of a `<form>`, after which React Router
  renders the route again, and one with `useActionState` ([`app/components/greeting.tsx`](app/components/greeting.tsx)).
  Both forms work without JavaScript too.

## Running it

riakuto comes from this repository, so build it first:

```sh
npm ci && npm run build   # at the root of the repository
cd examples/react-router
npm install
npm run dev                  # the development server, http://localhost:5173/
npm run build && npm start   # the production build, http://localhost:3000/
```

## What makes it run on riakuto

Only [`vite.config.ts`](vite.config.ts). It aliases React's packages to riakuto's, in every environment, and has the
two servers bundle their dependencies so that the aliases reach what those import:

```ts
export default defineConfig({
  plugins: [reactRouterRSC(), rsc(), react()],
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
})
```

`react`, `react-dom` and `react-server-dom-webpack` stay in [`package.json`](package.json), because React Router and
`@vitejs/plugin-rsc` ask for them, but the aliases keep React's own code out of the app.

## Using riakuto from npm

Server Components support is not in a release yet: riakuto 0.2.0 does not have it, and React Router also needs the
fix of [#111](https://github.com/uhyo/riakuto/issues/111). Once 0.3.0 is out, this example can use riakuto from npm:
replace `"riakuto": "file:../.."` in `package.json` with the version, such as `"riakuto": "^0.3.0"`.
